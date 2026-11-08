// src/experiments/preditor/evaluate.ts
// Pre-registered hypotheses P1-P6 over the prequential step scores of each synthetic player (spec
// 2026-11-08-preditivo-boss-design §5). PURE: no clock, no I/O, no randomness.
//
// Aggregation rules (fixed before any data is seen):
// - Every comparison is paired at the player level first (e.g. n-gram top-1 minus baseline A top-1 of the SAME
//   player), then aggregated with the MEDIAN over players (= over replicates, within a style).
// - Comparisons against thresholds use a 1e-9 tolerance so that a value exactly at the threshold (e.g. 0.6 - 0.55)
//   is not decided by floating-point noise.
// - A hypothesis with nothing to evaluate is 'sem-dados', never an exception.
import { createMostFrequent, createRepeatLast } from '../../predictor/baselines';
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
  P4_MAX_ECE,
  P4_MIN_DECISIONS,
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

export interface PlayerResult {
  styleId: StyleId;
  replicate: number;
  decisions: number;
  scores: Record<keyof ModelSet, StepScore[]>;
}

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

const top1Acc = (steps: readonly StepScore[]): number => meanOf(steps, (s) => (s.top1Hit ? 1 : 0));
const top3Acc = (steps: readonly StepScore[]): number => meanOf(steps, (s) => (s.top3Hit ? 1 : 0));
const meanConf = (steps: readonly StepScore[]): number => meanOf(steps, (s) => s.confidence);

const fmt = (x: number): string => x.toFixed(3);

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
): { median: number | null; players: number } {
  const xs: number[] = [];
  for (const r of results) {
    if (r.styleId !== style) continue;
    const v = value(r);
    if (v !== null) xs.push(v);
  }
  return { median: median(xs), players: xs.length };
}

/** n-gram top-1 minus model top-1 of the same player; null if either has no steps. */
function diffVs(r: PlayerResult, other: keyof ModelSet): number | null {
  if (r.scores.ngram.length === 0 || r.scores[other].length === 0) return null;
  return top1Acc(r.scores.ngram) - top1Acc(r.scores[other]);
}

// ------------------------------------------------------------------ P1

function p1(results: readonly PlayerResult[]): HypothesisReport {
  const numbers: Record<string, number> = {};
  const parts: string[] = [];
  let evaluable = 0;
  let passing = 0;
  for (const style of P1_STYLES) {
    const a = styleMedian(results, style, (r) => diffVs(r, 'baselineA'));
    // descriptive only: the spec's P1 mentions both baselines, the pre-registered criterion uses A
    const b = styleMedian(results, style, (r) => diffVs(r, 'baselineB'));
    if (b.median !== null) numbers[`diffB.${style}`] = b.median;
    if (a.median === null) {
      parts.push(`${style}: sem jogadores`);
      continue;
    }
    evaluable++;
    const ok = a.median >= P1_MARGIN - EPS;
    if (ok) passing++;
    numbers[`diff.${style}`] = a.median;
    numbers[`players.${style}`] = a.players;
    parts.push(`${style}: ${fmt(a.median)} (${a.players} jog.)${ok ? ' passa' : ''}`);
  }
  numbers.stylesEvaluable = evaluable;
  numbers.stylesPassing = passing;
  const head = `top-1 N-grama − linha A, mediana das réplicas; ${passing} de ${evaluable} estilos ≥ ${P1_MARGIN} (mín. ${P1_MIN_STYLES})`;
  const detail = `${head}. ${parts.join('; ')}`;
  if (evaluable < P1_MIN_STYLES) return { id: 'P1', verdict: 'sem-dados', detail, numbers };
  return { id: 'P1', verdict: passing >= P1_MIN_STYLES ? 'confirmada' : 'refutada', detail, numbers };
}

// ------------------------------------------------------------------ P2

/** Last third minus first third of the n-gram top-1 (thirds of floor(n/3) steps each); null if n < 3. */
function thirdsGain(r: PlayerResult): number | null {
  const steps = r.scores.ngram;
  const k = Math.floor(steps.length / 3);
  if (k === 0) return null;
  return top1Acc(steps.slice(steps.length - k)) - top1Acc(steps.slice(0, k));
}

function p2(results: readonly PlayerResult[]): HypothesisReport {
  const numbers: Record<string, number> = {};
  const parts: string[] = [];
  let evaluable = 0;
  let passing = 0;
  let excluded = 0;
  for (const r of results) if (P1_STYLES.includes(r.styleId) && r.scores.ngram.length < 3) excluded++;
  for (const style of P1_STYLES) {
    const g = styleMedian(results, style, thirdsGain);
    // descriptive only (spec: no decay >= decay on a stationary player): median of top-1 n-gram − n-gram with decay
    const d = styleMedian(results, style, (r) => diffVs(r, 'ngramDecay'));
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
    parts.push(`${style}: ${fmt(g.median)} (${g.players} jog.)${ok ? ' passa' : ''}`);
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

function p3(results: readonly PlayerResult[]): HypothesisReport {
  const a = styleMedian(results, P3_STYLE, (r) => diffVs(r, 'baselineA'));
  if (a.median === null) {
    return { id: 'P3', verdict: 'sem-dados', detail: `nenhum jogador ${P3_STYLE} com passos`, numbers: {} };
  }
  const numbers = { diff: a.median, players: a.players };
  const base = `${P3_STYLE}: top-1 N-grama − linha A, mediana das réplicas = ${fmt(a.median)} (${a.players} jog.; limite ${P3_MAX_DIFF})`;
  if (a.median <= P3_MAX_DIFF + EPS) {
    return { id: 'P3', verdict: 'confirmada', detail: `${base}; controle negativo passa`, numbers };
  }
  return {
    id: 'P3',
    verdict: 'refutada',
    detail: `${base}; controle negativo FALHOU: causa mais provável: estrutura do jogo no símbolo (o símbolo já carrega a regularidade do jogo, não do jogador); descartar também vazamento (o preditor vê o futuro) e erro de medida`,
    numbers,
  };
}

// ------------------------------------------------------------------ P4

// Choice: one ECE per eligible player (10 equal-width bins over ALL of that player's n-gram steps, every run
// pooled), then the median over all eligible players (every style pooled). Eligibility uses `decisions`.
function p4(results: readonly PlayerResult[]): HypothesisReport {
  const eces: number[] = [];
  for (const r of results) {
    if (r.decisions < P4_MIN_DECISIONS || r.scores.ngram.length === 0) continue;
    eces.push(expectedCalibrationError(r.scores.ngram.map((s) => ({ confidence: s.confidence, correct: s.top1Hit }))));
  }
  const m = median(eces);
  if (m === null) {
    return { id: 'P4', verdict: 'sem-dados', detail: `nenhum jogador com ≥ ${P4_MIN_DECISIONS} decisões`, numbers: {} };
  }
  const numbers = { ece: m, players: eces.length };
  const detail = `ECE do N-grama (10 faixas, por jogador), mediana de ${eces.length} jogador(es) com ≥ ${P4_MIN_DECISIONS} decisões = ${fmt(m)} (limite ${P4_MAX_ECE})`;
  return { id: 'P4', verdict: m <= P4_MAX_ECE + EPS ? 'confirmada' : 'refutada', detail, numbers };
}

// ------------------------------------------------------------------ P5

// Choice: every style pooled. Per player (only players with steps both in run 1 and after it): confidence
// difference (run 1 − later) and run-1 accuracy difference (n-gram − A). Each difference is aggregated with the
// median over players; confidence must be lower (median diff < 0) and accuracy diff >= -P5_RUN1_ACC_SLACK.
function p5(results: readonly PlayerResult[]): HypothesisReport {
  const confDiffs: number[] = [];
  const accDiffs: number[] = [];
  const conf1: number[] = [];
  const confL: number[] = [];
  for (const r of results) {
    const { run1, later } = splitRun1(r.scores.ngram);
    if (run1.length === 0 || later.length === 0) continue;
    const runIdx = run1[0]!.runIdx;
    const aRun1 = r.scores.baselineA.filter((s) => s.runIdx === runIdx);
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
  };
  const lower = cd < -EPS;
  const notWorse = ad >= -P5_RUN1_ACC_SLACK - EPS;
  const detail =
    `${confDiffs.length} jog.; confiança run 1 − depois (mediana) = ${fmt(cd)} (${lower ? 'menor' : 'NÃO menor'}); ` +
    `top-1 N-grama − linha A na run 1 (mediana) = ${fmt(ad)} (folga ${P5_RUN1_ACC_SLACK}, ${notWorse ? 'ok' : 'pior'})`;
  return { id: 'P5', verdict: lower && notWorse ? 'confirmada' : 'refutada', detail, numbers };
}

// ------------------------------------------------------------------ P6

function p6(results: readonly PlayerResult[]): HypothesisReport {
  const xs: number[] = [];
  for (const r of results) {
    const { run1 } = splitRun1(r.scores.ngram);
    if (run1.length > 0) xs.push(top3Acc(run1));
  }
  const m = median(xs);
  const chance = 3 / ALPHABET.length;
  if (m === null) return { id: 'P6', verdict: 'sem-dados', detail: 'nenhum jogador com passos', numbers: {} };
  return {
    id: 'P6',
    verdict: 'descritiva',
    detail: `top-3 do N-grama na run 1, mediana de ${xs.length} jogador(es) = ${fmt(m)}; acaso = ${fmt(chance)}`,
    numbers: { top3Run1: m, chance, players: xs.length },
  };
}

// ------------------------------------------------------------------ entry

export function evaluateHypotheses(results: readonly PlayerResult[]): HypothesisReport[] {
  return [p1(results), p2(results), p3(results), p4(results), p5(results), p6(results)];
}
