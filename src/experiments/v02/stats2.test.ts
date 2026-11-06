import { describe, it, expect } from 'vitest';
import { createPrng } from '../../core/prng';
import type { StyleId } from '../v0/styles';
import type { Pred } from './classify';
import { bootstrapPairedMacroDiff, spearman } from './stats2';

describe('spearman', () => {
  it('perfect monotone agreement is 1, reversed is -1', () => {
    expect(spearman([1, 2, 3, 4], [1, 2, 3, 4])).toBeCloseTo(1, 12);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1, 12);
  });

  it('ties use average ranks (hand-computed: x ranks 1, 2.5, 2.5, 4 vs 1..4 -> 3/sqrt(10))', () => {
    expect(spearman([1, 2, 2, 3], [10, 20, 30, 40])).toBeCloseTo(3 / Math.sqrt(10), 12);
  });

  it('is rank based (monotone transform does not change it)', () => {
    expect(spearman([1, 2, 3, 4, 5], [1, 4, 9, 16, 25])).toBeCloseTo(1, 12);
  });

  it('zero variance -> null; n < 3 -> null; mismatched lengths -> null', () => {
    expect(spearman([1, 1, 1, 1], [1, 2, 3, 4])).toBeNull();
    expect(spearman([1, 2], [2, 1])).toBeNull();
    expect(spearman([1, 2, 3], [1, 2])).toBeNull();
  });
});

const CLASSES: readonly StyleId[] = ['agressivo', 'evasivo'];

function preds(pairs: readonly [StyleId, StyleId][]): Pred[] {
  return pairs.map(([truth, predicted]) => ({ truth, predicted }));
}

describe('bootstrapPairedMacroDiff', () => {
  const a = preds([
    ['agressivo', 'agressivo'],
    ['agressivo', 'evasivo'],
    ['evasivo', 'evasivo'],
    ['evasivo', 'evasivo'],
    ['agressivo', 'agressivo'],
    ['evasivo', 'agressivo'],
  ]);

  it('identical lists -> estimate 0 and an interval containing 0', () => {
    const r = bootstrapPairedMacroDiff(a, a, CLASSES, createPrng(4242).next, 200);
    expect(r.estimate).toBe(0);
    expect(r.lo).not.toBeNull();
    expect(r.lo!).toBeLessThanOrEqual(0);
    expect(r.hi!).toBeGreaterThanOrEqual(0);
  });

  it('estimate is macro(a) - macro(b)', () => {
    const b = preds(a.map((p) => [p.truth, p.truth])); // b perfect
    const r = bootstrapPairedMacroDiff(a, b, CLASSES, createPrng(4242).next, 200);
    // a: agressivo recall 2/3, evasivo 2/3 -> 2/3; b -> 1
    expect(r.estimate).toBeCloseTo(2 / 3 - 1, 12);
    expect(r.hi!).toBeLessThanOrEqual(0);
  });

  it('deterministic for the same rng seed', () => {
    const b = preds(a.map((p) => [p.truth, p.truth]));
    const r1 = bootstrapPairedMacroDiff(a, b, CLASSES, createPrng(4242).next, 300);
    const r2 = bootstrapPairedMacroDiff(a, b, CLASSES, createPrng(4242).next, 300);
    expect(r1).toEqual(r2);
  });

  it('empty or mismatched lists -> all null, no exception', () => {
    expect(bootstrapPairedMacroDiff([], [], CLASSES, createPrng(4242).next, 50)).toEqual({ estimate: null, lo: null, hi: null });
    expect(bootstrapPairedMacroDiff(a, a.slice(1), CLASSES, createPrng(4242).next, 50)).toEqual({ estimate: null, lo: null, hi: null });
  });

  it('B = 0 keeps the estimate with null bounds', () => {
    expect(bootstrapPairedMacroDiff(a, a, CLASSES, createPrng(4242).next, 0)).toEqual({ estimate: 0, lo: null, hi: null });
  });
});
