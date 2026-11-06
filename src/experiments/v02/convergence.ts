// src/experiments/v02/convergence.ts
// V4: the run from which one dimension's cumulative profile has settled.
import type { ProfileReading } from '../../profile/profileReading';

/** Absorbs decimal noise in |domain - final| <= tolerance (e.g. 0.6 - 0.5 = 0.09999999999999998). */
const EPS = 1e-12;

/**
 * `series[k-1]` is one dimension's reading after k runs of evidence. The final value is the last reading's
 * domain (null -> null). Returns the 1-based k of the first reading that starts `hold` consecutive readings
 * with a domain within `tolerance` of the final AND confidence >= `minConfidence`; null when no such streak
 * exists (including series shorter than `hold`). A null domain breaks a streak.
 */
export function convergenceRun(
  series: readonly ProfileReading[],
  tolerance = 0.1,
  hold = 5,
  minConfidence = 0.6,
): number | null {
  if (series.length === 0 || hold < 1) return null;
  const final = series[series.length - 1].domain;
  if (final === null) return null;
  let streak = 0;
  for (let i = 0; i < series.length; i++) {
    const r = series[i];
    const ok = r.domain !== null && Math.abs(r.domain - final) <= tolerance + EPS && r.confidence >= minConfidence;
    streak = ok ? streak + 1 : 0;
    if (streak === hold) return i - hold + 2;
  }
  return null;
}
