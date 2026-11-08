import { describe, expect, it } from 'vitest';
import { createMostFrequent, createRepeatLast } from './baselines';
import { ALPHABET } from './symbols';
import { top1, topK, type Distribution } from './types';

function sum(d: Distribution): number {
  return Object.values(d).reduce((a, b) => a + b, 0);
}

describe('baselines', () => {
  it('uniform with no observations', () => {
    for (const make of [createMostFrequent, createRepeatLast]) {
      const d = make().predict();
      expect(Object.keys(d).length).toBe(ALPHABET.length);
      for (const s of ALPHABET) expect(d[s]).toBeCloseTo(1 / ALPHABET.length, 12);
    }
  });

  it('most frequent: top1 after a,a,b is a', () => {
    const [a, b] = [ALPHABET[0]!, ALPHABET[1]!];
    const p = createMostFrequent();
    p.startRun();
    p.observe(a);
    p.observe(a);
    p.observe(b);
    expect(top1(p.predict()).symbol).toBe(a);
  });

  it('most frequent keeps counts across startRun', () => {
    const a = ALPHABET[3]!;
    const p = createMostFrequent();
    p.startRun();
    p.observe(a);
    p.startRun();
    expect(top1(p.predict()).symbol).toBe(a);
  });

  it('repeat last: top1 is last symbol, uniform after startRun', () => {
    const b = ALPHABET[5]!;
    const p = createRepeatLast();
    p.startRun();
    p.observe(b);
    expect(top1(p.predict()).symbol).toBe(b);
    p.startRun();
    const d = p.predict();
    for (const s of ALPHABET) expect(d[s]).toBeCloseTo(1 / ALPHABET.length, 12);
  });

  it('distributions sum to 1 and have no zeros after many observations', () => {
    for (const make of [createMostFrequent, createRepeatLast]) {
      const p = make();
      p.startRun();
      for (let i = 0; i < 500; i++) p.observe(ALPHABET[i % 7]!);
      const d = p.predict();
      expect(Math.abs(sum(d) - 1)).toBeLessThan(1e-9);
      for (const s of ALPHABET) expect(d[s]).toBeGreaterThan(0);
    }
  });

  it('topK breaks ties by alphabet order', () => {
    const d: Record<string, number> = {};
    for (const s of ALPHABET) d[s] = 1 / ALPHABET.length;
    expect(topK(d, 3)).toEqual([ALPHABET[0], ALPHABET[1], ALPHABET[2]]);
    d[ALPHABET[4]!] = 0.5;
    expect(topK(d, 2)).toEqual([ALPHABET[4], ALPHABET[0]]);
    expect(top1(d).symbol).toBe(ALPHABET[4]);
  });

  it('ignores symbols outside the alphabet', () => {
    const a = ALPHABET[0]!;
    for (const make of [createMostFrequent, createRepeatLast]) {
      const ref = make();
      const p = make();
      for (const x of [ref, p]) {
        x.startRun();
        x.observe(a);
        x.observe(a);
      }
      p.observe('zzz');
      const d = p.predict();
      expect(Math.abs(sum(d) - 1)).toBeLessThan(1e-9);
      for (const s of ALPHABET) expect(d[s]).toBeGreaterThan(0);
      expect(d).toEqual(ref.predict());
    }
  });
});
