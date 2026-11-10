// src/predictor/scoring.ts
// Proper scoring rules and calibration metrics for predictors. Pure.

import type { Distribution } from './types';

/** Probability floor used by logLoss when the actual symbol is absent or has p <= 0 (keeps the loss finite, ~27.6 nats). */
const P_FLOOR = 1e-12;

/** Natural-log loss, -ln p(actual). Missing/zero probability is floored at 1e-12. */
export function logLoss(d: Distribution, actual: string): number {
  const p = d[actual] ?? 0;
  return -Math.log(Math.max(p, P_FLOOR));
}

/** Multi-class Brier score: sum over symbols of (p - 1[s = actual])^2. An absent actual counts as p = 0. */
export function brier(d: Distribution, actual: string): number {
  let sum = 0;
  let sawActual = false;
  for (const s of Object.keys(d)) {
    const target = s === actual ? 1 : 0;
    if (s === actual) sawActual = true;
    const diff = d[s]! - target;
    sum += diff * diff;
  }
  if (!sawActual) sum += 1;
  return sum;
}

export interface ReliabilityBin {
  lo: number;
  hi: number;
  n: number;
  meanConfidence: number;
  accuracy: number;
}

type Point = { confidence: number; correct: boolean };

/** Equal-width bins over [0,1]; confidence 1.0 goes in the last bin. Empty bins have n = 0. */
export function reliabilityBins(points: readonly Point[], bins = 10): ReliabilityBin[] {
  const acc = Array.from({ length: bins }, () => ({ n: 0, conf: 0, hits: 0 }));
  for (const pt of points) {
    const c = Math.min(1, Math.max(0, pt.confidence));
    const i = Math.min(bins - 1, Math.floor(c * bins));
    const a = acc[i]!;
    a.n += 1;
    a.conf += c;
    if (pt.correct) a.hits += 1;
  }
  return acc.map((a, i) => ({
    lo: i / bins,
    hi: (i + 1) / bins,
    n: a.n,
    meanConfidence: a.n > 0 ? a.conf / a.n : 0,
    accuracy: a.n > 0 ? a.hits / a.n : 0,
  }));
}

/** Expected calibration error: sample-weighted mean of |accuracy - meanConfidence| per bin. 0 for empty input. */
export function expectedCalibrationError(points: readonly Point[], bins = 10): number {
  if (points.length === 0) return 0;
  let total = 0;
  for (const b of reliabilityBins(points, bins)) {
    if (b.n > 0) total += b.n * Math.abs(b.accuracy - b.meanConfidence);
  }
  return total / points.length;
}

export interface BrierDecomposition {
  /** Mean (confidence - hit)^2 over the points: Brier score of the binary event "top-1 is right". */
  brier: number;
  /** Murphy reliability (calibration term, lower is better): sum_k n_k (meanConf_k - acc_k)^2 / N. */
  reliability: number;
  /** Murphy resolution (higher is better): sum_k n_k (acc_k - baseRate)^2 / N. */
  resolution: number;
  /** Uncertainty of the event: baseRate (1 - baseRate). */
  uncertainty: number;
}

/**
 * Murphy decomposition of the binary Brier score of the top-1 forecast: brier ~ reliability - resolution + uncertainty
 * (exact when the confidences inside a bin are equal; the bin-averaged form is used otherwise). Descriptive only.
 * Empty input gives zeros.
 */
export function brierDecomposition(points: readonly Point[], bins = 10): BrierDecomposition {
  const n = points.length;
  if (n === 0) return { brier: 0, reliability: 0, resolution: 0, uncertainty: 0 };
  let sq = 0;
  let hits = 0;
  for (const p of points) {
    const o = p.correct ? 1 : 0;
    sq += (Math.min(1, Math.max(0, p.confidence)) - o) ** 2;
    hits += o;
  }
  const base = hits / n;
  let rel = 0;
  let res = 0;
  for (const b of reliabilityBins(points, bins)) {
    if (b.n === 0) continue;
    rel += b.n * (b.meanConfidence - b.accuracy) ** 2;
    res += b.n * (b.accuracy - base) ** 2;
  }
  return { brier: sq / n, reliability: rel / n, resolution: res / n, uncertainty: base * (1 - base) };
}
