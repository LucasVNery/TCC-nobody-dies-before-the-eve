// src/experiments/v02/stats2.ts
// V0.2 statistics: Spearman's rho (V3) and a paired bootstrap of a macro-accuracy difference (V2, V6).
// No randomness of its own: callers pass an rng returning values in [0, 1).
import type { Interval } from '../v0/stats';
import type { StyleId } from '../v0/styles';
import { macroAccuracy, type Pred } from './classify';

/** Ranks 1..n, ties get the average of the ranks they span. */
function averageRanks(xs: readonly number[]): number[] {
  const idx = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const ranks = new Array<number>(xs.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && xs[idx[j + 1]] === xs[idx[i]]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[idx[k]] = r;
    i = j + 1;
  }
  return ranks;
}

/**
 * Spearman's rho = Pearson correlation of the average ranks. Pairs with a non-finite member are dropped.
 * null when the lengths differ, fewer than 3 pairs remain, or either side has zero variance.
 */
export function spearman(x0: readonly number[], y0: readonly number[]): number | null {
  if (x0.length !== y0.length) return null;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < x0.length; i++) {
    if (Number.isFinite(x0[i]) && Number.isFinite(y0[i])) {
      x.push(x0[i]);
      y.push(y0[i]);
    }
  }
  const n = x.length;
  if (n < 3) return null;
  const rx = averageRanks(x);
  const ry = averageRanks(y);
  const mean = (n + 1) / 2;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = rx[i] - mean;
    const dy = ry[i] - mean;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

/** Same conservative percentile rule as the V0 stats (floor for lo, ceil for hi, no interpolation). */
function percentileInterval(values: readonly number[], level: number): { lo: number | null; hi: number | null } {
  if (values.length === 0) return { lo: null, hi: null };
  const sorted = [...values].sort((p, q) => p - q);
  const alpha = (1 - level) / 2;
  const last = sorted.length - 1;
  return {
    lo: sorted[Math.max(0, Math.min(last, Math.floor(alpha * last)))],
    hi: sorted[Math.max(0, Math.min(last, Math.ceil((1 - alpha) * last)))],
  };
}

/**
 * macro(a) - macro(b) with a 95% percentile bootstrap interval. a[i] and b[i] must be the same player
 * (two classifiers on the same sample), so each resample draws player indices once and uses them in
 * both lists. All null when the lengths differ or the estimate is undefined; resamples whose difference
 * is undefined are skipped; with B = 0 the bounds are null.
 */
export function bootstrapPairedMacroDiff(
  a: readonly Pred[],
  b: readonly Pred[],
  classes: readonly StyleId[],
  rng: () => number,
  B = 2000,
): Interval {
  const none: Interval = { estimate: null, lo: null, hi: null };
  if (a.length !== b.length || a.length === 0) return none;
  const diff = (pa: readonly Pred[], pb: readonly Pred[]): number | null => {
    const ma = macroAccuracy(pa, classes);
    const mb = macroAccuracy(pb, classes);
    return ma === null || mb === null ? null : ma - mb;
  };
  const estimate = diff(a, b);
  if (estimate === null) return none;
  const n = a.length;
  const stats: number[] = [];
  const ra: Pred[] = new Array(n);
  const rb: Pred[] = new Array(n);
  for (let k = 0; k < B; k++) {
    for (let i = 0; i < n; i++) {
      const j = Math.min(n - 1, Math.floor(rng() * n));
      ra[i] = a[j];
      rb[i] = b[j];
    }
    const d = diff(ra, rb);
    if (d !== null) stats.push(d);
  }
  return { estimate, ...percentileInterval(stats, 0.95) };
}
