// src/experiments/preditor/evaluate.ts
// Pre-registered hypotheses P1-P6 over the prequential step scores of each synthetic player (spec
// 2026-11-08-preditivo-boss-design §5). PURE: no clock, no I/O, no randomness.
//
// Two evaluation targets share the same arithmetic; only the model names (and a few switches) differ and are read
// from a per-target specification (TARGET_SPECS): 'resposta' (primary: response class given the known context)
// and 'simbolo' (secondary: the original symbol target).
//
// Aggregation rules (fixed before any data is seen):
// - Every comparison is paired at the player level first (e.g. n-gram top-1 minus baseline A top-1 of the SAME
//   player), then aggregated with the MEDIAN over players (= over replicates, within a style).
// - Comparisons against thresholds use a 1e-9 tolerance so that a value exactly at the threshold (e.g. 0.6 - 0.55)
//   is not decided by floating-point noise.
// - A hypothesis with nothing to evaluate is 'sem-dados', never an exception.
import { createMostFrequent, createRepeatLast } from '../../predictor/baselines';
import {
  createClassRepeatLast,
  createContextMostFrequent,
  createContextNgram,
  createGlobalMostFrequent,
  type ContextPredictorFactory,
} from '../../predictor/contextual';
import { RESPONSE_CLASSES } from '../../predictor/response';
import { createNgram, DEFAULT_NGRAM } from '../../predictor/ngram';
import { meanOf, type StepScore } from '../../predictor/prequential';
import { expectedCalibrationError } from '../../predictor/scoring';
import { ALPHABET } from '../../predictor/symbols';
import type { PredictorFactory } from '../../predictor/types';
import type { StyleId } from '../v0/styles';
import {
  P1_MARGIN,
  P1_MIN_STYLES,
  P1_STYLES,
  P2_GAIN,
  P2_MIN_STYLES,
  P3_MAX_DIFF,
  P3_STYLE,
  P4_FROM_STEP_RESPONSE,
  P4_MAX_ECE,
  P4_MIN_DECISIONS,
  P4_MIN_EVAL_STEPS,
  P5_RUN1_ACC_SLACK,
  type PreditorHypothesis,
} from './hypotheses';

export interface ModelSet {
  baselineA: PredictorFactory;
  baselineB: PredictorFactory;
  ngram: PredictorFactory;
  ngramDecay: PredictorFactory;
}

export function defaultModels(): ModelSet {
  return {
    baselineA: () => createMostFrequent(),
    baselineB: () => createRepeatLast(),
    ngram: () => createNgram(DEFAULT_NGRAM),
    ngramDecay: () => createNgram({ ...DEFAULT_NGRAM, decay: 0.9 }),
  };
}

export interface ResponseModelSet {
  baselineACtx: ContextPredictorFactory;
  baselineAGlobal: ContextPredictorFactory;
  baselineB: ContextPredictorFactory;
  ngramCtx: ContextPredictorFactory;
  ngramCtxDecay: ContextPredictorFactory;
}

export function defaultResponseModels(): ResponseModelSet {
  return {
    baselineACtx: () => createContextMostFrequent(),
    baselineAGlobal: () => createGlobalMostFrequent(),
    baselineB: () => createClassRepeatLast(),
    ngramCtx: () => createContextNgram(),
    ngramCtxDecay: () => createContextNgram({ decay: 0.9 }),
  };
}

/** Evaluation target: 'resposta' (primary: response class given the known context) or 'simbolo' (secondary). */
export type EvalTarget = 'resposta' | 'simbolo';

export interface PlayerResult {
  target: EvalTarget;
  styleId: StyleId;
  replicate: number;
  /** Number of decisions of this player in THIS target (response decisions for 'resposta'). */
  decisions: number;
  /** Step scores by model name (symbol: see ModelSet; response: see ResponseModelSet). */
  scores: Record<string, StepScore[]>;
  /** Response target only: empirical entropies (bits) of this player's response decisions. Descriptive. */
  entropy?: { h: number; hCond: number };
}

/** Per-target specification: which score list plays which role, plus the few target-dependent switches. */
interface TargetSpec {
  main: string;
  a: string;
  /** When true, P1 also requires the main model to beat `b` by the margin; otherwise `b` is only descriptive. */
  bRequired: boolean;
  b: string;
  decay: string;
  /** P4 only looks at steps with step >= this (and, when > 0, needs P4_MIN_EVAL_STEPS more decisions). */
  p4FromStep: number;
  chance: number;
}

const TARGET_SPECS: Record<EvalTarget, TargetSpec> = {
  simbolo: {
    main: 'ngram',
    a: 'baselineA',
    bRequired: false,
    b: 'baselineB',
    decay: 'ngramDecay',
    p4FromStep: 0,
    chance: 3 / ALPHABET.length,
  },
  resposta: {
    main: 'ngramCtx',
    a: 'baselineACtx',
    bRequired: true,
    b: 'baselineB',
    decay: 'ngramCtxDecay',
    p4FromStep: P4_FROM_STEP_RESPONSE,
    chance: 3 / RESPONSE_CLASSES.length,
  },
};

export type HypothesisVerdict = 'confirmada' | 'refutada' | 'descritiva' | 'sem-dados';

export interface HypothesisReport {
  id: PreditorHypothesis['id'];
  verdict: HypothesisVerdict;
  detail: string;
  numbers: Record<string, number>;
}

// ------------------------------------------------------------------ helpers

const EPS = 1e-9;

function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** First and third quartile (linear interpolation, type 7); null when empty. Descriptive dispersion only. */
export function quartiles(xs: readonly number[]): [number, number] | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const at = (p: number): number => {
    const pos = (s.length - 1) * p;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
  };
  return [at(0.25), at(0.75)];
}

const top1Acc = (steps: readonly StepScore[]): number => meanOf(steps, (s) => (s.top1Hit ? 1 : 0));
const top3Acc = (steps: readonly StepScore[]): number => meanOf(steps, (s) => (s.top3Hit ? 1 : 0));
const meanConf = (steps: readonly StepScore[]): number => meanOf(steps, (s) => s.confidence);

const fmt = (x: number): string => x.toFixed(3);
const fmtIqr = (q: [number, number] | null): string => (q === null ? 'IQR n/d' : `IQR ${fmt(q[0])} a ${fmt(q[1])}`);

const stepsOf = (r: PlayerResult, model: string): readonly StepScore[] => r.scores[model] ?? [];

/** Steps of the player's first run (runIdx of its first step) and the rest. */
function splitRun1(steps: readonly StepScore[]): { run1: StepScore[]; later: StepScore[] } {
  if (steps.length === 0) return { run1: [], later: [] };
  const first = steps[0]!.runIdx;
  return { run1: steps.filter((s) => s.runIdx === first), later: steps.filter((s) => s.runIdx !== first) };
}

/** Median over the players of `style` of a paired per-player value; players for which `value` is null are skipped. */
function styleMedian(
  results: readonly PlayerResult[],
  style: StyleId,
  value: (r: PlayerResult) => number | null,
): { median: number | null; players: number; iqr: [number, number] | null; values: number[] } {
  const xs: number[] = [];
  for (const r of results) {
    if (r.styleId !== style) continue;
    const v = value(r);
    if (v !== null) xs.push(v);
  }
  return { median: median(xs), players: xs.length, iqr: quartiles(xs), values: xs };
}

/** Median over all players of the P1 styles of a paired value (descriptive use only). */
function p1StylesMedian(results: readonly PlayerResult[], value: (r: PlayerResult) => number | null): number | null {
  const xs: number[] = [];
  for (const r of results) {
    if (!P1_STYLES.includes(r.styleId)) continue;
    const v = value(r);
    if (v !== null) xs.push(v);
  }
  return median(xs);
}

/** Main-model top-1 minus `other` top-1 of the same player; null if either has no steps. */
function diffVs(r: PlayerResult, spec: TargetSpec, other: string): number | null {
  const main = stepsOf(r, spec.main);
  const o = stepsOf(r, other);
  if (main.length === 0 || o.length === 0) return null;
  return top1Acc(main) - top1Acc(o);
}

// ------------------------------------------------------------------ P1

function p1(results: readonly PlayerResult[], spec: TargetSpec): HypothesisReport {
  const numbers: Record<string, number> = {};
  const parts: string[] = [];
  let evaluable = 0;
  let passing = 0;
  for (const style of P1_STYLES) {
    const a = styleMedian(results, style, (r) => diffVs(r, spec, spec.a));
    // symbol target: descriptive only (the pre-registered criterion uses A); response target: also required
    const b = styleMedian(results, style, (r) => diffVs(r, spec, spec.b));
    if (b.median !== null) numbers[`diffB.${style}`] = b.median;
    if (b.iqr !== null) {
      numbers[`diffB.${style}.q1`] = b.iqr[0];
      numbers[`diffB.${style}.q3`] = b.iqr[1];
    }
    if (a.median === null) {
      parts.push(`${style}: sem jogadores`);
      continue;
    }
    evaluable++;
    const okB = !spec.bRequired || (b.median !== null && b.median >= P1_MARGIN - EPS);
    const ok = a.median >= P1_MARGIN - EPS && okB;
    if (ok) passing++;
    numbers[`diff.${style}`] = a.median;
    numbers[`players.${style}`] = a.players;
    const above = a.values.filter((v) => v >= P1_MARGIN - EPS).length;
    numbers[`above.${style}`] = above;
    if (a.iqr !== null) {
      numbers[`diff.${style}.q1`] = a.iqr[0];
      numbers[`diff.${style}.q3`] = a.iqr[1];
    }
    const bTxt = spec.bRequired ? `; contra B ${b.median === null ? 'n/d' : fmt(b.median)} (${fmtIqr(b.iqr)})` : '';
    parts.push(`${style}: ${fmt(a.median)} (${fmtIqr(a.iqr)}; ${above}/${a.players} réplicas ≥ ${P1_MARGIN})${bTxt}${ok ? ' passa' : ''}`);
  }
  numbers.stylesEvaluable = evaluable;
  numbers.stylesPassing = passing;
  if (spec.bRequired) {
    // descriptive only: pooled over the P1 styles
    const g = p1StylesMedian(results, (r) => diffVs(r, spec, 'baselineAGlobal'));
    if (g !== null) numbers.diffAGlobal = g;
  }
  const what = spec.bRequired ? 'top-1 do N-grama de contexto − A_ctx e − B (ambas ≥ margem)' : 'top-1 N-grama − linha A';
  const head = `${what}, mediana das réplicas; ${passing} de ${evaluable} estilos ≥ ${P1_MARGIN} (mín. ${P1_MIN_STYLES})`;
  const detail = `${head}. ${parts.join('; ')}`;
  if (evaluable < P1_MIN_STYLES) return { id: 'P1', verdict: 'sem-dados', detail, numbers };
  return { id: 'P1', verdict: passing >= P1_MIN_STYLES ? 'confirmada' : 'refutada', detail, numbers };
}

// ------------------------------------------------------------------ P2

/** Last third minus first third of the main model top-1 (thirds of floor(n/3) steps each); null if n < 3. */
function thirdsGain(r: PlayerResult, spec: TargetSpec): number | null {
  const steps = stepsOf(r, spec.main);
  const k = Math.floor(steps.length / 3);
  if (k === 0) return null;
  return top1Acc(steps.slice(steps.length - k)) - top1Acc(steps.slice(0, k));
}

function p2(results: readonly PlayerResult[], spec: TargetSpec): HypothesisReport {
  const numbers: Record<string, number> = {};
  const parts: string[] = [];
  let evaluable = 0;
  let passing = 0;
  let excluded = 0;
  for (const r of results) if (P1_STYLES.includes(r.styleId) && stepsOf(r, spec.main).length < 3) excluded++;
  for (const style of P1_STYLES) {
    const g = styleMedian(results, style, (r) => thirdsGain(r, spec));
    // descriptive only (spec: no decay >= decay on a stationary player): median of top-1 main − main with decay
    const d = styleMedian(results, style, (r) => diffVs(r, spec, spec.decay));
    if (d.median !== null) numbers[`noDecayMinusDecay.${style}`] = d.median;
    if (g.median === null) {
      parts.push(`${style}: sem jogadores com ≥ 3 decisões`);
      continue;
    }
    evaluable++;
    const ok = g.median >= P2_GAIN - EPS;
    if (ok) passing++;
    numbers[`gain.${style}`] = g.median;
    numbers[`players.${style}`] = g.players;
    if (g.iqr !== null) {
      numbers[`gain.${style}.q1`] = g.iqr[0];
      numbers[`gain.${style}.q3`] = g.iqr[1];
    }
    parts.push(`${style}: ${fmt(g.median)} (${fmtIqr(g.iqr)}; ${g.players} jog.)${ok ? ' passa' : ''}`);
  }
  numbers.stylesEvaluable = evaluable;
  numbers.stylesPassing = passing;
  numbers.excludedShort = excluded;
  const head =
    `top-1 do último terço − primeiro terço, mediana dos jogadores; ${passing} de ${evaluable} estilos ≥ ${P2_GAIN} ` +
    `(mín. ${P2_MIN_STYLES}); ${excluded} jogador(es) com < 3 decisões excluídos`;
  const detail = `${head}. ${parts.join('; ')}`;
  if (evaluable < P2_MIN_STYLES) return { id: 'P2', verdict: 'sem-dados', detail, numbers };
  return { id: 'P2', verdict: passing >= P2_MIN_STYLES ? 'confirmada' : 'refutada', detail, numbers };
}

// ------------------------------------------------------------------ P3

function p3(results: readonly PlayerResult[], spec: TargetSpec): HypothesisReport {
  const a = styleMedian(results, P3_STYLE, (r) => diffVs(r, spec, spec.a));
  if (a.median === null) {
    return { id: 'P3', verdict: 'sem-dados', detail: `nenhum jogador ${P3_STYLE} com passos`, numbers: {} };
  }
  const numbers: Record<string, number> = { diff: a.median, players: a.players };
  if (a.iqr !== null) {
    numbers.q1 = a.iqr[0];
    numbers.q3 = a.iqr[1];
  }
  const control = spec.bRequired ? 'A_ctx' : 'linha A';
  const base = `${P3_STYLE}: top-1 N-grama − ${control}, mediana das réplicas = ${fmt(a.median)} (${fmtIqr(a.iqr)}; ${a.players} jog.; limite ${P3_MAX_DIFF})`;
  if (a.median <= P3_MAX_DIFF + EPS) {
    return { id: 'P3', verdict: 'confirmada', detail: `${base}; controle negativo passa`, numbers };
  }
  const cause = spec.bRequired
    ? 'causa mais provável: o contexto já carrega a regularidade do jogo, não do jogador'
    : 'causa mais provável: estrutura do jogo no símbolo (o símbolo já carrega a regularidade do jogo, não do jogador)';
  return {
    id: 'P3',
    verdict: 'refutada',
    detail: `${base}; controle negativo FALHOU: ${cause}; descartar também vazamento (o preditor vê o futuro) e erro de medida`,
    numbers,
  };
}

// ------------------------------------------------------------------ P4

// Choice: one ECE per eligible player (10 equal-width bins over that player's main-model steps, every run pooled),
// then the median over all eligible players (every style pooled). Eligibility uses `decisions`. For a target with a
// step cutoff (p4FromStep > 0) only steps with step >= cutoff enter the ECE and a player needs
// P4_MIN_DECISIONS + P4_MIN_EVAL_STEPS decisions.
function p4(results: readonly PlayerResult[], spec: TargetSpec): HypothesisReport {
  const cutoff = spec.p4FromStep > 0;
  const minDecisions = P4_MIN_DECISIONS + (cutoff ? P4_MIN_EVAL_STEPS : 0);
  const cutTxt = cutoff ? `, só passos a partir do ${spec.p4FromStep}` : '';
  const eces: number[] = [];
  for (const r of results) {
    const steps = stepsOf(r, spec.main).filter((s) => s.step >= spec.p4FromStep);
    if (r.decisions < minDecisions || steps.length === 0) continue;
    eces.push(expectedCalibrationError(steps.map((s) => ({ confidence: s.confidence, correct: s.top1Hit }))));
  }
  const m = median(eces);
  if (m === null) {
    return { id: 'P4', verdict: 'sem-dados', detail: `nenhum jogador com ≥ ${minDecisions} decisões${cutTxt}`, numbers: {} };
  }
  const q = quartiles(eces)!;
  const numbers = { ece: m, players: eces.length, q1: q[0], q3: q[1] };
  const detail = `ECE do N-grama (10 faixas, por jogador${cutTxt}), mediana de ${eces.length} jogador(es) com ≥ ${minDecisions} decisões = ${fmt(m)} (${fmtIqr(q)}; limite ${P4_MAX_ECE})`;
  return { id: 'P4', verdict: m <= P4_MAX_ECE + EPS ? 'confirmada' : 'refutada', detail, numbers };
}

// ------------------------------------------------------------------ P5

// Choice: every style pooled. Per player (only players with steps both in run 1 and after it): confidence
// difference (run 1 − later) and run-1 accuracy difference (main − A). Each difference is aggregated with the
// median over players; confidence must be lower (median diff < 0) and accuracy diff >= -P5_RUN1_ACC_SLACK.
function p5(results: readonly PlayerResult[], spec: TargetSpec): HypothesisReport {
  const confDiffs: number[] = [];
  const accDiffs: number[] = [];
  const conf1: number[] = [];
  const confL: number[] = [];
  for (const r of results) {
    const { run1, later } = splitRun1(stepsOf(r, spec.main));
    if (run1.length === 0 || later.length === 0) continue;
    const runIdx = run1[0]!.runIdx;
    const aRun1 = stepsOf(r, spec.a).filter((s) => s.runIdx === runIdx);
    if (aRun1.length === 0) continue;
    conf1.push(meanConf(run1));
    confL.push(meanConf(later));
    confDiffs.push(meanConf(run1) - meanConf(later));
    accDiffs.push(top1Acc(run1) - top1Acc(aRun1));
  }
  const cd = median(confDiffs);
  const ad = median(accDiffs);
  if (cd === null || ad === null) {
    return { id: 'P5', verdict: 'sem-dados', detail: 'nenhum jogador com passos na run 1 e depois dela', numbers: {} };
  }
  const numbers = {
    confRun1: median(conf1)!,
    confLater: median(confL)!,
    confDiff: cd,
    accDiffRun1: ad,
    players: confDiffs.length,
    confDiffQ1: quartiles(confDiffs)![0],
    confDiffQ3: quartiles(confDiffs)![1],
    accDiffQ1: quartiles(accDiffs)![0],
    accDiffQ3: quartiles(accDiffs)![1],
  };
  const lower = cd < -EPS;
  const notWorse = ad >= -P5_RUN1_ACC_SLACK - EPS;
  const aName = spec.bRequired ? 'A_ctx' : 'linha A';
  const detail =
    `${confDiffs.length} jog.; confiança run 1 − depois (mediana) = ${fmt(cd)} (${fmtIqr(quartiles(confDiffs))}; ${lower ? 'menor' : 'NÃO menor'}); ` +
    `top-1 N-grama − ${aName} na run 1 (mediana) = ${fmt(ad)} (${fmtIqr(quartiles(accDiffs))}; folga ${P5_RUN1_ACC_SLACK}, ${notWorse ? 'ok' : 'pior'})`;
  return { id: 'P5', verdict: lower && notWorse ? 'confirmada' : 'refutada', detail, numbers };
}

// ------------------------------------------------------------------ P6

function p6(results: readonly PlayerResult[], spec: TargetSpec): HypothesisReport {
  const xs: number[] = [];
  for (const r of results) {
    const { run1 } = splitRun1(stepsOf(r, spec.main));
    if (run1.length > 0) xs.push(top3Acc(run1));
  }
  const m = median(xs);
  const chance = spec.chance;
  if (m === null) return { id: 'P6', verdict: 'sem-dados', detail: 'nenhum jogador com passos', numbers: {} };
  return {
    id: 'P6',
    verdict: 'descritiva',
    detail: `top-3 do N-grama na run 1, mediana de ${xs.length} jogador(es) = ${fmt(m)} (${fmtIqr(quartiles(xs))}); acaso = ${fmt(chance)}`,
    numbers: { top3Run1: m, chance, players: xs.length, q1: quartiles(xs)![0], q3: quartiles(xs)![1] },
  };
}

// ------------------------------------------------------------------ entry

/** P1-P6 over the players of `target` (results of the other target are ignored). */
export function evaluateHypotheses(results: readonly PlayerResult[], target: EvalTarget): HypothesisReport[] {
  const spec = TARGET_SPECS[target];
  const rs = results.filter((r) => r.target === target);
  return [p1(rs, spec), p2(rs, spec), p3(rs, spec), p4(rs, spec), p5(rs, spec), p6(rs, spec)];
}
