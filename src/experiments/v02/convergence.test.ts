import { describe, it, expect } from 'vitest';
import type { ProfileReading } from '../../profile/profileReading';
import { convergenceRun } from './convergence';

function series(domains: readonly (number | null)[], confidences: readonly number[]): ProfileReading[] {
  return domains.map((domain, i) => ({
    skill: 'punish',
    clock: 'trait',
    domain,
    confidence: confidences[i],
    exposure: i + 1,
    status: domain === null ? 'insufficient' : 'defined',
  }));
}

const HIGH = (n: number): number[] => Array.from({ length: n }, () => 0.9);

describe('convergenceRun', () => {
  it('domain within 0.10 of the final from reading 4 on, confidence >= 0.60 from reading 3 -> 4', () => {
    const d = [0.1, 0.2, 0.3, 0.45, 0.5, 0.52, 0.48, 0.5, 0.5];
    const c = [0.2, 0.4, 0.6, 0.6, 0.7, 0.8, 0.8, 0.9, 0.9];
    expect(convergenceRun(series(d, c))).toBe(4);
  });

  it('confidence gates: in band from reading 1 but confidence reaches 0.60 only at 3 -> 3', () => {
    const d = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    const c = [0.2, 0.5, 0.6, 0.7, 0.8, 0.9, 0.9];
    expect(convergenceRun(series(d, c))).toBe(3);
  });

  it('leaves the band at reading 8 and comes back at 9 -> 9', () => {
    // in band 4..7 (4 readings, not enough), out at 8, in band 9..13
    const d = [0.0, 0.1, 0.2, 0.5, 0.5, 0.5, 0.5, 0.9, 0.5, 0.5, 0.5, 0.5, 0.5];
    expect(convergenceRun(series(d, HIGH(d.length)))).toBe(9);
  });

  it('never in band for 5 readings in a row -> null', () => {
    const d = [0.5, 0.9, 0.5, 0.9, 0.5, 0.9, 0.5, 0.9, 0.5];
    expect(convergenceRun(series(d, HIGH(d.length)))).toBeNull();
  });

  it('final domain null -> null', () => {
    const d = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, null];
    expect(convergenceRun(series(d, HIGH(d.length)))).toBeNull();
  });

  it('at most 4 readings -> null; empty series -> null', () => {
    expect(convergenceRun(series([0.5, 0.5, 0.5, 0.5], HIGH(4)))).toBeNull();
    expect(convergenceRun([])).toBeNull();
  });

  it('a null domain inside the series breaks the streak', () => {
    const d = [0.5, 0.5, null, 0.5, 0.5, 0.5, 0.5, 0.5];
    expect(convergenceRun(series(d, HIGH(d.length)))).toBe(4);
  });

  it('honours custom tolerance, hold and minConfidence', () => {
    const d = [0.3, 0.45, 0.5, 0.5];
    expect(convergenceRun(series(d, HIGH(4)), 0.05, 3, 0.5)).toBe(2);
    expect(convergenceRun(series(d, HIGH(4)), 0.25, 4, 0.95)).toBeNull();
  });
});
