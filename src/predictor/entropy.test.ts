import { describe, expect, it } from 'vitest';
import { brierDecomposition } from './scoring';
import { responseEntropies } from './entropy';

describe('responseEntropies', () => {
  it('is zero for empty and for a constant class', () => {
    expect(responseEntropies([])).toEqual({ h: 0, hCond: 0 });
    const r = responseEntropies([{ cls: 'a', ctx: 'x' }, { cls: 'a', ctx: 'y' }]);
    expect(r.h).toBe(0);
    expect(r.hCond).toBe(0);
  });
  it('a fair coin is 1 bit; the context that determines the class makes H(R|C) = 0', () => {
    const r = responseEntropies([
      { cls: 'a', ctx: 'x' }, { cls: 'b', ctx: 'y' }, { cls: 'a', ctx: 'x' }, { cls: 'b', ctx: 'y' },
    ]);
    expect(r.h).toBeCloseTo(1, 12);
    expect(r.hCond).toBeCloseTo(0, 12);
  });
  it('an uninformative context leaves H(R|C) = H(R)', () => {
    const r = responseEntropies([
      { cls: 'a', ctx: 'x' }, { cls: 'b', ctx: 'x' }, { cls: 'a', ctx: 'y' }, { cls: 'b', ctx: 'y' },
    ]);
    expect(r.hCond).toBeCloseTo(r.h, 12);
  });
});

describe('brierDecomposition', () => {
  it('empty input gives zeros', () => {
    expect(brierDecomposition([])).toEqual({ brier: 0, reliability: 0, resolution: 0, uncertainty: 0 });
  });
  it('a perfectly calibrated constant forecast has reliability 0 and resolution 0', () => {
    const pts = [true, false, true, false].map((correct) => ({ confidence: 0.5, correct }));
    const d = brierDecomposition(pts);
    expect(d.reliability).toBeCloseTo(0, 12);
    expect(d.resolution).toBeCloseTo(0, 12);
    expect(d.uncertainty).toBeCloseTo(0.25, 12);
    expect(d.brier).toBeCloseTo(0.25, 12);
  });
  it('brier = reliability - resolution + uncertainty when confidences are constant inside bins', () => {
    const pts = [
      { confidence: 0.9, correct: true }, { confidence: 0.9, correct: true }, { confidence: 0.9, correct: false },
      { confidence: 0.2, correct: false }, { confidence: 0.2, correct: false }, { confidence: 0.2, correct: true },
    ];
    const d = brierDecomposition(pts);
    expect(d.brier).toBeCloseTo(d.reliability - d.resolution + d.uncertainty, 12);
  });
});
