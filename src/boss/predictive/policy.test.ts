import { describe, expect, it } from 'vitest';
import { createPrng, type Prng } from '../../core/prng';
import { RESPONSE_CLASSES } from '../../predictor/response';
import { COUNTERS_BY_CLASS, decide } from './policy';
import { tau } from './curves';

const stub = (values: number[]): Prng => {
  let i = 0;
  return { next: () => values[i++ % values.length] } as Prng;
};

describe('decide', () => {
  it('does not act below tau and leaves the PRNG untouched', () => {
    const prng = createPrng(7);
    const ref = createPrng(7);
    const d = decide({ top1: 'dodge', p1: tau(0.5) - 0.01, w: 0.5, prng });
    expect(d).toEqual({ acted: false, deliberateError: false, usedClass: null, counters: [] });
    expect(prng.next()).toBe(ref.next());
  });
  it('p1 NaN does not act and does not consume PRNG', () => {
    const prng = createPrng(3);
    const ref = createPrng(3);
    expect(decide({ top1: 'dodge', p1: NaN, w: 1, prng }).acted).toBe(false);
    expect(prng.next()).toBe(ref.next());
  });
  it('w=1 uses top1 without error', () => {
    const d = decide({ top1: 'dodge', p1: 0.4, w: 1, prng: createPrng(1) });
    expect(d.acted).toBe(true);
    expect(d.usedClass).toBe('dodge');
    expect(d.deliberateError).toBe(false);
    expect(d.counters).toEqual(['chain', 'tilt']);
  });
  it('w=0 with forced PRNG makes a deliberate error', () => {
    const d = decide({ top1: 'dodge', p1: 0.95, w: 0, prng: stub([0.1, 0.0]) });
    expect(d.acted).toBe(true);
    expect(d.deliberateError).toBe(true);
    expect(d.usedClass).not.toBe('dodge');
    expect(d.usedClass).toBe(RESPONSE_CLASSES.filter((c) => c !== 'dodge')[0]);
    expect(d.counters).toEqual(COUNTERS_BY_CLASS[d.usedClass!]);
  });
  it('w=0 with draw >= epsilon keeps top1', () => {
    const d = decide({ top1: 'block', p1: 0.95, w: 0, prng: stub([0.9]) });
    expect(d.usedClass).toBe('block');
    expect(d.deliberateError).toBe(false);
  });
  it('NaN w behaves as 0', () => {
    const d = decide({ top1: 'dodge', p1: 0.8, w: NaN, prng: stub([0.9]) });
    expect(d.acted).toBe(false);
  });
  it('error rate at w=0 is about 0.5', () => {
    const prng = createPrng(99);
    let errs = 0;
    for (let i = 0; i < 4000; i++) {
      if (decide({ top1: 'heavy', p1: 0.95, w: 0, prng }).deliberateError) errs++;
    }
    expect(errs / 4000).toBeGreaterThan(0.45);
    expect(errs / 4000).toBeLessThan(0.55);
  });
  it('counter table matches spec', () => {
    expect(COUNTERS_BY_CLASS.retreat).toEqual(['shadow', 'tilt']);
    expect(COUNTERS_BY_CLASS.parry).toEqual(['hold', 'tilt']);
    expect(COUNTERS_BY_CLASS.utility).toEqual(['tilt']);
  });
});
