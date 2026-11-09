import { describe, expect, it } from 'vitest';
import {
  createClassRepeatLast,
  createContextMostFrequent,
  createContextNgram,
  createGlobalMostFrequent,
  type ContextPredictor,
} from './contextual';
import { RESPONSE_CLASSES } from './response';
import { top1, topK } from './types';

const sum = (d: Readonly<Record<string, number>>) => Object.values(d).reduce((a, b) => a + b, 0);
const valid = (d: Readonly<Record<string, number>>) => {
  expect(Math.abs(sum(d) - 1)).toBeLessThan(1e-9);
  expect(Object.keys(d).sort()).toEqual([...RESPONSE_CLASSES].sort());
  for (const p of Object.values(d)) expect(p).toBeGreaterThan(0);
};
const top = (d: Readonly<Record<string, number>>) => top1(d, RESPONSE_CLASSES).symbol;

const makers: [string, () => ContextPredictor][] = [
  ['A_ctx', () => createContextMostFrequent()],
  ['A', () => createGlobalMostFrequent()],
  ['B', () => createClassRepeatLast()],
  ['ngram', () => createContextNgram()],
];

describe('context predictors: valid distributions', () => {
  for (const [name, make] of makers) {
    it(`${name} sums to 1, all > 0, first step and unseen context`, () => {
      const p = make();
      p.startRun();
      valid(p.predict('near|neutral'));
      p.observe('near|neutral', 'light');
      p.observe('near|neutral', 'heavy');
      valid(p.predict('near|neutral'));
      valid(p.predict('far|recovering'));
    });
  }
});

describe('createContextMostFrequent', () => {
  it('predicts per context, falls back to global', () => {
    const p = createContextMostFrequent();
    for (let i = 0; i < 3; i++) p.observe('near|neutral', 'light');
    p.observe('far|neutral', 'dodge');
    expect(top(p.predict('near|neutral'))).toBe('light');
    expect(top(p.predict('far|neutral'))).toBe('dodge');
    expect(top(p.predict('mid|recovering'))).toBe('light');
  });
});

describe('createGlobalMostFrequent', () => {
  it('ignores context', () => {
    const p = createGlobalMostFrequent();
    p.observe('a', 'heavy');
    p.observe('b', 'heavy');
    p.observe('c', 'light');
    expect(top(p.predict('zzz'))).toBe('heavy');
  });
});

describe('createClassRepeatLast', () => {
  it('uniform after startRun, repeats last class', () => {
    const p = createClassRepeatLast();
    p.observe('x', 'block');
    expect(top(p.predict('x'))).toBe('block');
    p.startRun();
    const d = p.predict('x');
    expect(Math.max(...Object.values(d))).toBeCloseTo(1 / RESPONSE_CLASSES.length, 12);
    p.observe('x', 'block');
    expect(top(p.predict('y'))).toBe('block');
  });
});

describe('createContextNgram', () => {
  it('learns an alternating sequence in one context', () => {
    const p = createContextNgram();
    p.startRun();
    const seq = ['light', 'heavy'] as const;
    for (let i = 0; i < 20; i++) p.observe('near|neutral', seq[i % 2]!);
    expect(top(p.predict('near|neutral'))).toBe('light');
    p.observe('near|neutral', 'light');
    expect(top(p.predict('near|neutral'))).toBe('heavy');
  });

  it('history does not cross startRun but counts persist', () => {
    const train = () => {
      const p = createContextNgram({ maxOrder: 2 });
      for (let i = 0; i < 6; i++) { p.observe('c', 'light'); p.observe('c', 'heavy'); }
      return p;
    };
    const a = train();
    a.observe('c', 'light');
    a.startRun();
    const afterReset = a.predict('c');
    // Counts persisted: differs from an untrained predictor.
    expect(afterReset['light']).not.toBeCloseTo(createContextNgram({ maxOrder: 2 }).predict('c')['light']!, 6);
    // History cleared: at run start only order-0 contributes, so it equals the order-0 model on the same counts.
    const b = train();
    b.observe('c', 'light');
    const o0 = createContextNgram({ maxOrder: 0 });
    for (let i = 0; i < 6; i++) { o0.observe('c', 'light'); o0.observe('c', 'heavy'); }
    o0.observe('c', 'light');
    expect(afterReset).toEqual(o0.predict('c'));
  });

  it('decay 0.5 weights recent more than decay 1', () => {
    const build = (decay: number) => {
      const p = createContextNgram({ maxOrder: 0, decay });
      for (let i = 0; i < 5; i++) p.observe('c', 'light');
      for (let i = 0; i < 2; i++) p.observe('c', 'heavy');
      return p.predict('c');
    };
    expect(top(build(1))).toBe('light');
    expect(top(build(0.5))).toBe('heavy');
  });

  it('unseen context falls back to the global most frequent class (valid distribution)', () => {
    const p = createContextNgram();
    p.startRun();
    for (let i = 0; i < 5; i++) p.observe('near|neutral', 'heavy');
    p.observe('near|neutral', 'light');
    p.observe('far|neutral', 'light');
    const d = p.predict('mid|recovering');
    expect(top(d)).toBe('heavy');
    valid(d);
  });

  it('seen context with unseen class history still gets mass from the global level', () => {
    const p = createContextNgram({ maxOrder: 2 });
    p.startRun();
    for (let i = 0; i < 10; i++) p.observe('Y', 'dodge');
    p.startRun();
    p.observe('X', 'light');
    p.startRun();
    p.observe('X', 'block'); // history [block]: no k=1 table for X
    const d = p.predict('X');
    // Without a global level dodge would get at most (1/2)*(1/9); with it, far more than uniform.
    expect(d['dodge']!).toBeGreaterThan(1 / RESPONSE_CLASSES.length);
    valid(d);
  });

  it('ignores symbols outside RESPONSE_CLASSES', () => {
    const p = createContextNgram();
    const before = p.predict('c');
    p.observe('c', 'bogus' as never);
    expect(p.predict('c')).toEqual(before);
  });
});

describe('top1/topK order', () => {
  it('ties break by the passed order', () => {
    const d = { a: 0.5, b: 0.5 };
    expect(top1(d, ['b', 'a']).symbol).toBe('b');
    expect(topK(d, 1, ['b', 'a'])).toEqual(['b']);
    expect(topK(d, 2, ['a', 'b'])).toEqual(['a', 'b']);
  });
});
