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

describe('createContextNgram: parity with an independent PPM-C oracle and with createNgram', () => {
  // Independent, naive re-statement of the blend: uniform -> global -> ctx k=0..min(3,len) with escape C, no decay.
  function oracle(seq: Array<{ ctx: string; cls: string }>, upto: number, ctx: string): Record<string, number> {
    const hist: string[] = [];
    const tables = new Map<string, Map<string, number>>();
    const add = (key: string, c: string) => {
      const t = tables.get(key) ?? new Map<string, number>();
      t.set(c, (t.get(c) ?? 0) + 1);
      tables.set(key, t);
    };
    for (let i = 0; i < upto; i++) {
      const { ctx: c, cls } = seq[i]!;
      add('g', cls);
      for (let k = 0; k <= Math.min(3, hist.length); k++) add(`${k}|${c}|${hist.slice(hist.length - k).join('/')}`, cls);
      hist.push(cls);
    }
    let dist: Record<string, number> = {};
    for (const s of RESPONSE_CLASSES) dist[s] = 1 / RESPONSE_CLASSES.length;
    const keys = ['g'];
    for (let k = 0; k <= Math.min(3, hist.length); k++) keys.push(`${k}|${ctx}|${hist.slice(hist.length - k).join('/')}`);
    for (const key of keys) {
      const t = tables.get(key);
      if (!t) continue;
      const n = [...t.values()].reduce((a, b) => a + b, 0);
      const u = t.size;
      const next: Record<string, number> = {};
      for (const s of RESPONSE_CLASSES) next[s] = (t.get(s) ?? 0) / (n + u) + (u / (n + u)) * dist[s]!;
      dist = next;
    }
    return dist;
  }

  it('matches the oracle at every step of a pseudo-random multi-context sequence (one run)', () => {
    let x = 12345;
    const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
    const ctxs = ['near|neutral', 'mid|telegraph', 'far|recovering'];
    const seq = Array.from({ length: 60 }, () => ({
      ctx: ctxs[Math.floor(rnd() * 3)]!,
      cls: RESPONSE_CLASSES[Math.floor(rnd() * 4)]!,
    }));
    const p = createContextNgram({ maxOrder: 3, decay: 1 });
    for (let i = 0; i < seq.length; i++) {
      const d = p.predict(seq[i]!.ctx);
      const o = oracle(seq, i, seq[i]!.ctx);
      for (const s of RESPONSE_CLASSES) expect(d[s]).toBeCloseTo(o[s]!, 12);
      p.observe(seq[i]!.ctx, seq[i]!.cls as never);
    }
  });

  it('agrees with the symbol n-gram on the top-1 of a periodic sequence in one context', async () => {
    const { createNgram } = await import('./ngram');
    const cyc = [RESPONSE_CLASSES[0]!, RESPONSE_CLASSES[1]!, RESPONSE_CLASSES[2]!];
    const a = createNgram({ maxOrder: 3, decay: 1 }, RESPONSE_CLASSES);
    const b = createContextNgram({ maxOrder: 3, decay: 1 });
    for (let i = 0; i < 40; i++) {
      const cls = cyc[i % 3]!;
      if (i > 6) expect(top1(a.predict(), RESPONSE_CLASSES).symbol).toBe(top1(b.predict('near|neutral'), RESPONSE_CLASSES).symbol);
      a.observe(cls);
      b.observe('near|neutral', cls as never);
    }
  });
});
