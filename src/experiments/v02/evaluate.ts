// src/experiments/v02/evaluate.ts
// V0.2 hypotheses V1-V9 over the compact player records (spec §5, plan rulings R2-R6). PURE: no clock,
// no I/O; randomness only from the rng the caller passes (bootstrap draws, in a fixed order: V2, V6, V7).
import { ENTROPY_SKILLS, MIN_EFFECTIVE_EVIDENCE, type ProfileReading } from '../../profile/profileReading';
import type { SkillId } from '../../profile/types';
import { bootstrapDelta, cliffsDelta } from '../v0/stats';
import { STYLE_IDS, type StyleId } from '../v0/styles';
import { REPORT_SKILLS } from '../v0/windowValues';
import { confusion, crossFit, macroAccuracy, parityFolds, predict, trainModel, type Pred, type Sample } from './classify';
import type { NoiseLevel, V02Config } from './config';
import { convergenceRun } from './convergence';
import { featureVector, type FeatureOptions } from './features';
import {
  ACC_EARLY,
  ACC_MACRO,
  ACC_PAIR,
  EARLY_K,
  EARLY_KS,
  LIVE_OFFLINE,
  MAX_ABS_RHO,
  MAX_NOISE_DROP,
  MEDIAN_RUNS,
  MIN_DELTA,
  MIN_PLAYERS,
  MIN_VALUES,
  PARTIAL_RHO,
  V7_HIGHER,
  V7_LOWER,
  V9_PAIRS,
  type V02Result,
  type V02Verdict,
} from './hypotheses';
import type { PlayerRecord } from './playerRecord';
import { spearman, bootstrapPairedMacroDiff } from './stats2';

// ------------------------------------------------------------------ tables

export interface ExcludedRow {
  noise: NoiseLevel;
  styleId: StyleId;
  /** Records of this style and noise level. */
  players: number;
  /** Of them, with fewer than runsPerPlayer runs of evidence (left out of V1, V2, V4, V6, V9). */
  short: number;
}

export interface PairRow {
  a: StyleId;
  b: StyleId;
  players: number;
  /** Profile after runsPerPlayer runs, domain + status (the criterion). */
  accuracy: number | null;
  /** Descriptive: profile after EARLY_K runs. */
  accuracyK10: number | null;
  /** Descriptive: domain + status + ln(1 + exposure). */
  accuracyExposure: number | null;
}

export interface CorrelationRow {
  a: SkillId;
  b: SkillId;
  /** Run windows (normal players) with both dimensions defined. */
  n: number;
  rho: number | null;
  /** Descriptive: mean of the per-style rho (styles with >= MIN_VALUES pairs). */
  withinStyleMean: number | null;
  stylesUsed: number;
}

export interface ConvergenceRow {
  skill: SkillId;
  /** null: all styles together (the V4 criterion row). */
  styleId: StyleId | null;
  /** Normal players with a complete series and a defined final domain. */
  players: number;
  /** Median convergence run, never-converged counted as runsPerPlayer + 1. */
  median: number | null;
  never: number;
}

export interface EarlyPoint {
  k: number;
  players: number;
  accuracy: number | null;
}

export interface LiveRow {
  skill: SkillId;
  /** Run windows with the domain defined offline (raw 8-event rule). */
  offlineDefined: number;
  /** Of them, also defined live (sampleSize >= MIN_EFFECTIVE_EVIDENCE). */
  liveDefined: number;
}

export interface V02Tables {
  /** Classes of V1 (cfg.styles in STYLE_IDS order): rows/columns of `confusion`. */
  classes: StyleId[];
  /** V1 confusion matrix (rows truth, columns predicted); null when V1 is indefinida. */
  confusion: number[][] | null;
  excluded: ExcludedRow[];
  pairs: PairRow[];
  correlations: CorrelationRow[];
  convergence: ConvergenceRow[];
  earlyCurve: EarlyPoint[];
  live: LiveRow[];
}

// ------------------------------------------------------------------ helpers

/** Absorbs decimal noise in threshold comparisons (e.g. 0.85 - 0.70 = 0.15000000000000002). */
const EPS = 1e-12;
const atLeast = (x: number, t: number): boolean => x >= t - EPS;
const atMost = (x: number, t: number): boolean => x <= t + EPS;

const STATUS: FeatureOptions = { status: true, exposure: false };
const DOMAIN_ONLY: FeatureOptions = { status: false, exposure: false };
const WITH_EXPOSURE: FeatureOptions = { status: true, exposure: true };

const byStyle = (a: StyleId, b: StyleId): number => STYLE_IDS.indexOf(a) - STYLE_IDS.indexOf(b);

/** pt-BR number for the detail texts (3 decimals, comma); '—' for null. */
function f3(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—';
  const s = n.toFixed(3);
  return (/^-0\.0+$/.test(s) ? s.slice(1) : s).replace('.', ',');
}
const ci = (lo: number | null | undefined, hi: number | null | undefined): string => `IC [${f3(lo ?? null)}; ${f3(hi ?? null)}]`;

function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Same conservative percentile rule as the V0 stats (floor for lo, ceil for hi). */
function percentile95(values: readonly number[]): { lo: number | null; hi: number | null } {
  if (values.length === 0) return { lo: null, hi: null };
  const sorted = [...values].sort((p, q) => p - q);
  const last = sorted.length - 1;
  return { lo: sorted[Math.floor(0.025 * last)], hi: sorted[Math.min(last, Math.ceil(0.975 * last))] };
}

function readingOf(readings: readonly ProfileReading[], skill: SkillId): ProfileReading | undefined {
  return readings.find((r) => r.skill === skill);
}

interface Classified {
  samples: Sample[];
  preds: { truth: StyleId; predicted: StyleId; replicate: number }[];
  /** null when the data are insufficient (`problem` says why). */
  accuracy: number | null;
  problem: string | null;
}

/** Profile after k runs of every record of `classes` that has k readings (shorter ones are left out, never padded). */
function samplesAt(recs: readonly PlayerRecord[], k: number, opts: FeatureOptions, classes: readonly StyleId[]): Sample[] {
  const out: Sample[] = [];
  for (const r of recs) {
    if (!classes.includes(r.styleId) || k < 1 || r.readings.length < k) continue;
    out.push({ styleId: r.styleId, replicate: r.replicate, features: featureVector(r.readings[k - 1], opts) });
  }
  return out;
}

/**
 * Why a cross-fit over `samples` would not be a real measurement: a class with fewer than MIN_PLAYERS
 * players, or with replicates of a single parity (one fold would train without it: Task 2 finding m1).
 */
function insufficiency(samples: readonly Sample[], classes: readonly StyleId[]): string | null {
  const reasons: string[] = [];
  for (const c of classes) {
    const own = samples.filter((s) => s.styleId === c);
    const even = own.filter((s) => s.replicate % 2 === 0).length;
    if (own.length < MIN_PLAYERS) reasons.push(`${c}: ${own.length} jogador(es) (< ${MIN_PLAYERS})`);
    else if (even === 0 || even === own.length) reasons.push(`${c}: réplicas de uma só paridade (treino vazio numa dobra)`);
  }
  if (classes.length < 2) reasons.push('menos de 2 estilos');
  return reasons.length > 0 ? reasons.join('; ') : null;
}

function classifyAt(recs: readonly PlayerRecord[], k: number, opts: FeatureOptions, classes: readonly StyleId[]): Classified {
  const samples = samplesAt(recs, k, opts, classes);
  const problem = insufficiency(samples, classes);
  if (problem !== null) return { samples, preds: [], accuracy: null, problem };
  const preds = crossFit(samples, classes);
  return { samples, preds, accuracy: macroAccuracy(preds, classes), problem: null };
}

const result = (id: string, verdict: V02Verdict, value: number | null, detail: string, lo?: number | null, hi?: number | null): V02Result =>
  lo === undefined && hi === undefined ? { id, verdict, value, detail } : { id, verdict, value, lo: lo ?? null, hi: hi ?? null, detail };

// ------------------------------------------------------------------ V6 pairing

export interface NoisyPred {
  styleId: StyleId;
  replicate: number;
  /** Prediction of the model trained on the even normal replicates. */
  a: StyleId;
  /** Prediction of the model trained on the odd normal replicates. */
  b: StyleId;
}

export interface PlayerPair {
  styleId: StyleId;
  replicate: number;
  v1: Pred;
  a: Pred;
  b: Pred;
}

/**
 * Pairs the V1 prediction of normal player (styleId, replicate) with the two predictions of the
 * double-noise player with the same (styleId, replicate): the unit of the V6 bootstrap (finding m4).
 * Players present on one side only are dropped. Output in STYLE_IDS order, then replicate.
 */
export function pairByPlayer(
  v1: readonly { truth: StyleId; predicted: StyleId; replicate: number }[],
  noisy: readonly NoisyPred[],
): PlayerPair[] {
  const key = (s: StyleId, r: number): string => `${s}#${r}`;
  const normal = new Map(v1.map((p) => [key(p.truth, p.replicate), p]));
  const out: PlayerPair[] = [];
  for (const n of noisy) {
    const p = normal.get(key(n.styleId, n.replicate));
    if (!p) continue;
    out.push({
      styleId: n.styleId,
      replicate: n.replicate,
      v1: { truth: p.truth, predicted: p.predicted },
      a: { truth: n.styleId, predicted: n.a },
      b: { truth: n.styleId, predicted: n.b },
    });
  }
  return out.sort((x, y) => byStyle(x.styleId, y.styleId) || x.replicate - y.replicate);
}

// ------------------------------------------------------------------ record checks

export interface RecordChecks {
  /** Broken records (non-finite values, inconsistent lengths): the CLI exits with 1. */
  failures: string[];
  /** Players with fewer than runsPerPlayer runs of evidence: excluded and counted, not a failure. */
  short: string[];
}

/**
 * Integrity of the compact records (the V0.1 pipeline checks need the full log, which is not kept):
 * readings.length = min(runsOfEvidence, runsPerPlayer), runsOfEvidence <= runsPerPlayer, every number finite.
 */
export function checkRecords(records: readonly PlayerRecord[], cfg: V02Config): RecordChecks {
  const failures: string[] = [];
  const short: string[] = [];
  const K = cfg.runsPerPlayer;
  for (const r of records) {
    const label = `${r.styleId} #${r.replicate} (${r.noise})`;
    if (r.runsOfEvidence > K) failures.push(`${label}: ${r.runsOfEvidence} runs com evidência para ${K} runs jogadas`);
    else if (r.readings.length !== Math.min(r.runsOfEvidence, K)) {
      failures.push(`${label}: ${r.readings.length} leituras para ${r.runsOfEvidence} runs com evidência`);
    }
    const badReading = r.readings.some((rs) =>
      rs.some((x) => (x.domain !== null && !Number.isFinite(x.domain)) || !Number.isFinite(x.confidence) || !Number.isFinite(x.exposure)),
    );
    const badWindow = r.runWindows.some(
      (w) => (w.domain !== null && !Number.isFinite(w.domain)) || !Number.isFinite(w.confidence) || !Number.isFinite(w.sampleSize),
    );
    if (badReading || badWindow) failures.push(`${label}: valor não finito (NaN/Infinity) nas ${badReading ? 'leituras' : 'janelas por run'}`);
    if (r.runsOfEvidence < K) short.push(`${label}: ${r.runsOfEvidence} de ${K} runs com evidência`);
  }
  return { failures, short };
}

// ------------------------------------------------------------------ evaluate

/**
 * V1-V9 in order. Records are first sorted by (noise, STYLE_IDS order, replicate), so the result does
 * not depend on the input order. Never throws on scarce or constant data: the hypothesis is 'indefinida'
 * with the reason in `detail`.
 */
export function evaluateV02(
  records: readonly PlayerRecord[],
  cfg: V02Config,
  rng: () => number,
): { results: V02Result[]; tables: V02Tables } {
  const K = cfg.runsPerPlayer;
  const classes = [...new Set(cfg.styles)].sort(byStyle);
  const sorted = [...records].sort((a, b) => byStyle(a.styleId, b.styleId) || a.replicate - b.replicate);
  const normal = sorted.filter((r) => r.noise === 'normal' && classes.includes(r.styleId));
  const double = sorted.filter((r) => r.noise === 'double' && classes.includes(r.styleId));

  const excluded: ExcludedRow[] = [];
  for (const noise of ['normal', 'double'] as const) {
    for (const styleId of classes) {
      const own = (noise === 'normal' ? normal : double).filter((r) => r.styleId === styleId);
      excluded.push({ noise, styleId, players: own.length, short: own.filter((r) => r.readings.length < K).length });
    }
  }
  const shortNormal = excluded.filter((e) => e.noise === 'normal').reduce((a, e) => a + e.short, 0);
  const exclusionText =
    shortNormal > 0 ? `; ${shortNormal} jogador(es) excluído(s) por ter menos de ${K} runs com evidência` : '';

  const results: V02Result[] = [];

  // V1 ------------------------------------------------------------------
  const v1 = classifyAt(normal, K, STATUS, classes);
  let confusionMatrix: number[][] | null = null;
  if (v1.problem !== null || v1.accuracy === null) {
    results.push(result('V1', 'indefinida', null, `dados insuficientes: ${v1.problem ?? 'sem previsões'}${exclusionText}`));
  } else {
    confusionMatrix = confusion(v1.preds, classes);
    const confused: string[] = [];
    classes.forEach((t, i) =>
      classes.forEach((p, j) => {
        if (i !== j && confusionMatrix![i][j] > 0) confused.push(`${t}→${p} (${confusionMatrix![i][j]})`);
      }),
    );
    results.push(
      result(
        'V1',
        atLeast(v1.accuracy, ACC_MACRO) ? 'confirmada' : 'refutada',
        v1.accuracy,
        `acurácia macro ${f3(v1.accuracy)} (acaso ${f3(1 / classes.length)}), ${v1.samples.length} jogadores, perfil após ${K} runs` +
          `; confusões: ${confused.length > 0 ? confused.join(', ') : 'nenhuma'}${exclusionText}`,
      ),
    );
  }

  // V2 ------------------------------------------------------------------
  if (v1.problem !== null || v1.accuracy === null) {
    results.push(result('V2', 'indefinida', null, 'V1 indefinida (dados insuficientes)'));
  } else {
    const noStatus = classifyAt(normal, K, DOMAIN_ONLY, classes);
    const aligned =
      noStatus.preds.length === v1.preds.length &&
      noStatus.preds.every((p, i) => p.truth === v1.preds[i].truth && p.replicate === v1.preds[i].replicate);
    if (!aligned) {
      results.push(result('V2', 'indefinida', null, 'previsões com e sem status não estão pareadas por jogador'));
    } else {
      const boot = bootstrapPairedMacroDiff(v1.preds, noStatus.preds, classes, rng);
      const helps = boot.lo !== null && boot.lo > 0;
      const verdict: V02Verdict = boot.hi === null ? 'indefinida' : atLeast(boot.hi, 0) ? 'confirmada' : 'refutada';
      results.push(
        result(
          'V2',
          verdict,
          boot.estimate,
          `com status ${f3(v1.accuracy)} − sem status ${f3(noStatus.accuracy)} = ${f3(boot.estimate)}; ${ci(boot.lo, boot.hi)}` +
            (helps ? '; lo > 0: o status ajuda a recuperar o estilo' : ''),
          boot.lo,
          boot.hi,
        ),
      );
    }
  }

  // V3 ------------------------------------------------------------------
  const runRows: { styleId: StyleId; values: Map<SkillId, number | null> }[] = [];
  for (const r of normal) {
    const byRun = new Map<number, Map<SkillId, number | null>>();
    for (const w of r.runWindows) {
      let m = byRun.get(w.runIdx);
      if (!m) {
        m = new Map();
        byRun.set(w.runIdx, m);
      }
      m.set(w.skill, w.domain);
    }
    for (const runIdx of [...byRun.keys()].sort((a, b) => a - b)) runRows.push({ styleId: r.styleId, values: byRun.get(runIdx)! });
  }
  const pairOf = (rows: typeof runRows, a: SkillId, b: SkillId): { x: number[]; y: number[] } => {
    const x: number[] = [];
    const y: number[] = [];
    for (const row of rows) {
      const va = row.values.get(a);
      const vb = row.values.get(b);
      if (va === null || va === undefined || vb === null || vb === undefined) continue;
      x.push(va);
      y.push(vb);
    }
    return { x, y };
  };
  const correlations: CorrelationRow[] = [];
  for (let i = 0; i < REPORT_SKILLS.length; i++) {
    for (let j = i + 1; j < REPORT_SKILLS.length; j++) {
      const a = REPORT_SKILLS[i];
      const b = REPORT_SKILLS[j];
      const { x, y } = pairOf(runRows, a, b);
      const rho = x.length >= MIN_VALUES ? spearman(x, y) : null;
      const within: number[] = [];
      for (const s of classes) {
        const p = pairOf(
          runRows.filter((row) => row.styleId === s),
          a,
          b,
        );
        const r = p.x.length >= MIN_VALUES ? spearman(p.x, p.y) : null;
        if (r !== null) within.push(r);
      }
      correlations.push({
        a,
        b,
        n: x.length,
        rho,
        withinStyleMean: within.length > 0 ? within.reduce((s, v) => s + v, 0) / within.length : null,
        stylesUsed: within.length,
      });
    }
  }
  {
    const evaluated = correlations.filter((c) => c.rho !== null);
    const name = (c: CorrelationRow): string => `${c.a}×${c.b}`;
    const notEvaluated = correlations.filter((c) => c.rho === null).map((c) => `${name(c)} (n ${c.n})`);
    const tail = notEvaluated.length > 0 ? `; não avaliados (< ${MIN_VALUES} pares ou variância 0): ${notEvaluated.join(', ')}` : '';
    if (evaluated.length === 0) {
      results.push(result('V3', 'indefinida', null, `nenhum par de dimensões avaliável${tail}`));
    } else {
      const maxAbs = Math.max(...evaluated.map((c) => Math.abs(c.rho!)));
      const failing = evaluated.filter((c) => atLeast(Math.abs(c.rho!), MAX_ABS_RHO));
      const partial = evaluated.filter((c) => atLeast(Math.abs(c.rho!), PARTIAL_RHO) && !failing.includes(c));
      results.push(
        result(
          'V3',
          failing.length > 0 ? 'refutada' : 'confirmada',
          maxAbs,
          `máximo |ρ| ${f3(maxAbs)} em ${evaluated.length} pares avaliados` +
            `; |ρ| ≥ ${f3(MAX_ABS_RHO)}: ${failing.length > 0 ? failing.map((c) => `${name(c)} ρ ${f3(c.rho)}`).join(', ') : 'nenhum'}` +
            `; redundância parcial (≥ ${f3(PARTIAL_RHO)}): ${partial.length > 0 ? partial.map((c) => `${name(c)} ρ ${f3(c.rho)}`).join(', ') : 'nenhuma'}` +
            tail,
        ),
      );
    }
  }

  // V4 ------------------------------------------------------------------
  const full = normal.filter((r) => r.readings.length >= K);
  const convergence: ConvergenceRow[] = [];
  const convOf = (recs: readonly PlayerRecord[], skill: SkillId): { values: number[]; never: number } => {
    const values: number[] = [];
    let never = 0;
    for (const r of recs) {
      const series = r.readings.slice(0, K).map((rs) => readingOf(rs, skill));
      if (series.some((x) => x === undefined)) continue;
      const s = series as ProfileReading[];
      if (s.length === 0 || s[s.length - 1].domain === null) continue;
      const run = convergenceRun(s);
      if (run === null) never++;
      values.push(run ?? K + 1);
    }
    return { values, never };
  };
  {
    const passed: string[] = [];
    const failed: string[] = [];
    const skipped: string[] = [];
    const medians: number[] = [];
    for (const skill of REPORT_SKILLS) {
      const all = convOf(full, skill);
      const m = median(all.values);
      convergence.push({ skill, styleId: null, players: all.values.length, median: m, never: all.never });
      for (const s of classes) {
        const own = convOf(
          full.filter((r) => r.styleId === s),
          skill,
        );
        convergence.push({ skill, styleId: s, players: own.values.length, median: median(own.values), never: own.never });
      }
      if (all.values.length < MIN_VALUES || m === null) {
        skipped.push(`${skill} (${all.values.length} < ${MIN_VALUES} jogadores com domínio final definido)`);
        continue;
      }
      medians.push(m);
      // never-converged counts as K + 1: a median above K means most never converged, which never passes
      const text = `${skill} mediana ${short(m)} (${all.never} de ${all.values.length} nunca convergiram)`;
      if (atMost(m, MEDIAN_RUNS) && m <= K) passed.push(text);
      else failed.push(text);
    }
    const tail = skipped.length > 0 ? `; não avaliadas: ${skipped.join(', ')}` : '';
    if (medians.length === 0) {
      results.push(result('V4', 'indefinida', null, `nenhuma dimensão avaliável${tail}`));
    } else {
      results.push(
        result(
          'V4',
          failed.length > 0 ? 'refutada' : 'confirmada',
          Math.max(...medians),
          `${failed.length > 0 ? `não convergem (mediana > ${MEDIAN_RUNS} ou maioria sem convergência): ${failed.join(', ')}; ` : ''}` +
            `dentro do critério: ${passed.length > 0 ? passed.join(', ') : 'nenhuma'}${tail}`,
        ),
      );
    }
  }

  // V5 ------------------------------------------------------------------
  const earlyCurve: EarlyPoint[] = [];
  let early: Classified | null = null;
  for (const k of EARLY_KS) {
    if (k > K) continue;
    const c = classifyAt(normal, k, STATUS, classes);
    earlyCurve.push({ k, players: c.samples.length, accuracy: c.accuracy });
    if (k === EARLY_K) early = c;
  }
  {
    const curve = earlyCurve.map((p) => `k ${p.k}: ${f3(p.accuracy)}`).join(', ');
    if (early === null) {
      results.push(result('V5', 'indefinida', null, `k = ${EARLY_K} indisponível (${K} runs por jogador); curva: ${curve}`));
    } else if (early.problem !== null || early.accuracy === null) {
      results.push(result('V5', 'indefinida', null, `dados insuficientes em k = ${EARLY_K}: ${early.problem ?? 'sem previsões'}; curva: ${curve}`));
    } else {
      results.push(
        result('V5', atLeast(early.accuracy, ACC_EARLY) ? 'confirmada' : 'refutada', early.accuracy, `acurácia em k = ${EARLY_K}: ${f3(early.accuracy)}; curva: ${curve}`),
      );
    }
  }

  // V6 ------------------------------------------------------------------
  {
    const noisySamples = samplesAt(double, K, STATUS, classes);
    const noisyProblem = double.length === 0 ? 'sem jogadores com ruído dobrado' : insufficiency(noisySamples, classes);
    if (v1.problem !== null || v1.accuracy === null) {
      results.push(result('V6', 'indefinida', null, 'V1 indefinida (dados insuficientes)'));
    } else if (noisyProblem !== null) {
      results.push(result('V6', 'indefinida', null, `dados insuficientes: ${noisyProblem}`));
    } else {
      // trained ONLY on normal players (one model per parity), tested on every double-noise player
      const [even, odd] = parityFolds(v1.samples).map((f) => trainModel(f.train, classes));
      const noisy: NoisyPred[] = noisySamples.map((s) => ({
        styleId: s.styleId,
        replicate: s.replicate,
        a: predict(even, s.features),
        b: predict(odd, s.features),
      }));
      const accA = macroAccuracy(noisy.map((n) => ({ truth: n.styleId, predicted: n.a })), classes);
      const accB = macroAccuracy(noisy.map((n) => ({ truth: n.styleId, predicted: n.b })), classes);
      if (accA === null || accB === null) {
        results.push(result('V6', 'indefinida', null, 'sem previsões nos jogadores com ruído dobrado'));
      } else {
        const v6 = (accA + accB) / 2;
        const drop = v1.accuracy - v6;
        const pairs = pairByPlayer(v1.preds, noisy);
        const stats: number[] = [];
        const n = pairs.length;
        if (n > 0) {
          const pv1: Pred[] = new Array(n);
          const pa: Pred[] = new Array(n);
          const pb: Pred[] = new Array(n);
          for (let k = 0; k < 2000; k++) {
            for (let i = 0; i < n; i++) {
              const j = Math.min(n - 1, Math.floor(rng() * n));
              pv1[i] = pairs[j].v1;
              pa[i] = pairs[j].a;
              pb[i] = pairs[j].b;
            }
            const m1 = macroAccuracy(pv1, classes);
            const ma = macroAccuracy(pa, classes);
            const mb = macroAccuracy(pb, classes);
            if (m1 !== null && ma !== null && mb !== null) stats.push(m1 - (ma + mb) / 2);
          }
        }
        const { lo, hi } = percentile95(stats);
        results.push(
          result(
            'V6',
            atMost(drop, MAX_NOISE_DROP) ? 'confirmada' : 'refutada',
            drop,
            `V1 ${f3(v1.accuracy)} − ruído 2× ${f3(v6)} (modelo par ${f3(accA)}, ímpar ${f3(accB)}) = queda ${f3(drop)}` +
              `; ${noisySamples.length} jogadores com ruído dobrado; ${ci(lo, hi)} pareado por (estilo, réplica) em ${n} jogadores`,
            lo,
            hi,
          ),
        );
      }
    }
  }

  // V7 ------------------------------------------------------------------
  {
    const punish = (s: StyleId): { exposure: number[]; rate: number[] } => {
      const exposure: number[] = [];
      const rate: number[] = [];
      for (const r of normal) {
        if (r.styleId !== s) continue;
        for (const w of r.runWindows) {
          if (w.skill !== 'punish') continue;
          exposure.push(w.sampleSize);
          if (w.domain !== null) rate.push(w.domain);
        }
      }
      return { exposure, rate };
    };
    const hi = punish(V7_HIGHER);
    const lo = punish(V7_LOWER);
    if (!classes.includes(V7_HIGHER) || !classes.includes(V7_LOWER)) {
      results.push(result('V7', 'indefinida', null, `${V7_HIGHER} e ${V7_LOWER} precisam estar na execução`));
    } else if (hi.exposure.length < MIN_VALUES || lo.exposure.length < MIN_VALUES) {
      results.push(
        result('V7', 'indefinida', null, `dados insuficientes: ${hi.exposure.length} e ${lo.exposure.length} janelas por run (< ${MIN_VALUES})`),
      );
    } else {
      const boot = bootstrapDelta(hi.exposure, lo.exposure, rng);
      const rate = cliffsDelta(hi.rate, lo.rate);
      const ok = boot.estimate !== null && atLeast(boot.estimate, MIN_DELTA) && boot.lo !== null && boot.lo > 0;
      results.push(
        result(
          'V7',
          boot.estimate === null ? 'indefinida' : ok ? 'confirmada' : 'refutada',
          boot.estimate,
          `delta de Cliff da exposição (${V7_HIGHER} vs ${V7_LOWER}) ${f3(boot.estimate)}; ${ci(boot.lo, boot.hi)}` +
            `; ${hi.exposure.length} e ${lo.exposure.length} janelas por run; taxa (descritiva): delta ${f3(rate)}`,
          boot.lo,
          boot.hi,
        ),
      );
    }
  }

  // V8 ------------------------------------------------------------------
  const live: LiveRow[] = ENTROPY_SKILLS.map((skill) => {
    let offlineDefined = 0;
    let liveDefined = 0;
    for (const r of normal) {
      for (const w of r.runWindows) {
        if (w.skill !== skill || w.domain === null) continue;
        offlineDefined++;
        if (w.sampleSize >= MIN_EFFECTIVE_EVIDENCE) liveDefined++;
      }
    }
    return { skill, offlineDefined, liveDefined };
  });
  {
    const n = live.reduce((a, l) => a + l.offlineDefined, 0);
    const agree = live.reduce((a, l) => a + l.liveDefined, 0);
    const per = live.map((l) => `${l.skill} ${l.liveDefined}/${l.offlineDefined}`).join(', ');
    if (n < MIN_VALUES) {
      results.push(result('V8', 'indefinida', null, `dados insuficientes: ${n} janelas definidas offline (< ${MIN_VALUES}); ${per}`));
    } else {
      const frac = agree / n;
      results.push(
        result(
          'V8',
          atLeast(frac, LIVE_OFFLINE) ? 'confirmada' : 'refutada',
          frac,
          `${agree} de ${n} janelas definidas offline também definidas ao vivo (amostra ≥ ${MIN_EFFECTIVE_EVIDENCE}); ${n - agree} discordância(s); ${per}`,
        ),
      );
    }
  }

  // V9 ------------------------------------------------------------------
  const pairs: PairRow[] = V9_PAIRS.map(([a, b]) => {
    const cls = [a, b].sort(byStyle);
    const main = classifyAt(normal, K, STATUS, cls);
    const k10 = EARLY_K <= K ? classifyAt(normal, EARLY_K, STATUS, cls).accuracy : null;
    const exposure = classifyAt(normal, K, WITH_EXPOSURE, cls).accuracy;
    return { a, b, players: main.samples.length, accuracy: main.accuracy, accuracyK10: k10, accuracyExposure: exposure };
  });
  {
    const name = (p: PairRow): string => `${p.a}×${p.b}`;
    const failing = pairs.filter((p) => p.accuracy !== null && !atLeast(p.accuracy, ACC_PAIR));
    const undefinedPairs = pairs.filter((p) => p.accuracy === null);
    const evaluated = pairs.filter((p) => p.accuracy !== null).map((p) => p.accuracy!);
    const list = pairs.map((p) => `${name(p)} ${f3(p.accuracy)}`).join(', ');
    const descr =
      `; descritivo: k = ${EARLY_K} ${pairs.map((p) => `${name(p)} ${f3(p.accuracyK10)}`).join(', ')}` +
      `; com exposição ${pairs.map((p) => `${name(p)} ${f3(p.accuracyExposure)}`).join(', ')}`;
    let verdict: V02Verdict;
    let head: string;
    if (failing.length > 0) {
      verdict = 'refutada';
      head = `par(es) abaixo de ${f3(ACC_PAIR)}: ${failing.map(name).join(', ')}; o fechamento não é declarado`;
    } else if (undefinedPairs.length > 0) {
      verdict = 'indefinida';
      head = `dados insuficientes em ${undefinedPairs.map(name).join(', ')}; o fechamento não pode ser declarado`;
    } else {
      verdict = 'confirmada';
      head = `os três pares ≥ ${f3(ACC_PAIR)}`;
    }
    results.push(result('V9', verdict, evaluated.length > 0 ? Math.min(...evaluated) : null, `${head}; acurácia por par: ${list}${descr}`));
  }

  return {
    results,
    tables: { classes, confusion: confusionMatrix, excluded, pairs, correlations, convergence, earlyCurve, live },
  };
}

/** Short decimal for medians (6 or 6,5). */
function short(n: number): string {
  return String(n).replace('.', ',');
}
