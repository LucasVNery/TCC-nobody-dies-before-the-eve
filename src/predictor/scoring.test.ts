import { describe, it, expect } from 'vitest';
import { logLoss, brier, reliabilityBins, expectedCalibrationError } from './scoring';

const uniform4 = { a: 0.25, b: 0.25, c: 0.25, d: 0.25 };

describe('logLoss', () => {
  it('is ln 2 for p = 0.5', () => {
    expect(logLoss({ a: 0.5, b: 0.5 }, 'a')).toBeCloseTo(Math.LN2, 12);
  });
  it('is finite when actual is absent from the distribution', () => {
    const v = logLoss({ a: 1 }, 'zzz');
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThan(20);
  });
  it('is finite when actual has p = 0', () => {
    expect(Number.isFinite(logLoss({ a: 1, b: 0 }, 'b'))).toBe(true);
  });
});

describe('brier', () => {
  it('is 0 for a perfect prediction', () => {
    expect(brier({ a: 1, b: 0 }, 'a')).toBe(0);
  });
  it('is 0.75 for uniform over 4 symbols', () => {
    expect(brier(uniform4, 'a')).toBeCloseTo(0.75, 12);
  });
  it('counts an absent actual symbol as p = 0 (contribution 1)', () => {
    expect(brier({ a: 1 }, 'z')).toBeCloseTo(2, 12);
  });
});

describe('calibration', () => {
  const pts = (conf: number, nCorrect: number, n: number) =>
    Array.from({ length: n }, (_, i) => ({ confidence: conf, correct: i < nCorrect }));

  it('ECE is 0 for perfectly calibrated points', () => {
    expect(expectedCalibrationError(pts(0.8, 8, 10))).toBeCloseTo(0, 12);
  });
  it('ECE is 0.4 for confidence 0.9 with 50% correct', () => {
    expect(expectedCalibrationError(pts(0.9, 5, 10))).toBeCloseTo(0.4, 12);
  });
  it('empty input gives ECE 0 and does not throw in reliabilityBins', () => {
    expect(expectedCalibrationError([])).toBe(0);
    const bins = reliabilityBins([]);
    expect(bins).toHaveLength(10);
    expect(bins.every((b) => b.n === 0)).toBe(true);
  });
  it('confidence 1.0 lands in the last bin', () => {
    const bins = reliabilityBins([{ confidence: 1, correct: true }]);
    expect(bins[9]!.n).toBe(1);
    expect(bins[9]!.accuracy).toBe(1);
    expect(bins[9]!.meanConfidence).toBe(1);
  });
  it('bins have equal edges over [0,1]', () => {
    const bins = reliabilityBins([], 4);
    expect(bins.map((b) => [b.lo, b.hi])).toEqual([[0, 0.25], [0.25, 0.5], [0.5, 0.75], [0.75, 1]]);
  });
});
