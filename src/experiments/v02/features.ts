// src/experiments/v02/features.ts
// Classifier input vector from one profile reading (ruling R6).
import type { ProfileReading } from '../../profile/profileReading';

export interface FeatureOptions {
  /** Append the status flags a (absent) and u (insufficient) after each domain. */
  status: boolean;
  /** Append ln(1 + exposure) at the end of each dimension block (descriptive variant). */
  exposure: boolean;
}

/**
 * One block per reading, in the readings' order (readProfile: PROFILE_SKILLS):
 * [d] or [d, a, u], then ln(1 + exposure) when asked. d is the domain, 0 when null (an undefined
 * dimension never enters as a value; with `status` its reason is carried by a/u instead).
 */
export function featureVector(readings: readonly ProfileReading[], opts: FeatureOptions): number[] {
  const out: number[] = [];
  for (const r of readings) {
    out.push(r.domain ?? 0);
    if (opts.status) out.push(r.status === 'absent' ? 1 : 0, r.status === 'insufficient' ? 1 : 0);
    if (opts.exposure) out.push(Math.log1p(Math.max(0, r.exposure)));
  }
  return out;
}
