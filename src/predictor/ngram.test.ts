import { describe, expect, it } from 'vitest';
import { createNgram, DEFAULT_NGRAM, ngramConfidence } from './ngram';
import { ALPHABET } from './symbols';
import { top1, type Distribution } from './types';

const A3 = ['a', 'b', 'c'] as const;
const sum = (d: Distribution): number => Object.values(d).reduce((x, y) => x + y, 0);
function feed(p: ReturnType<typeof createNgram>, seq: string[]): void {
  for (const s of seq) p.observe(s);
}

describe('createNgram', () => {
  it('defaults', () => {
    expect(DEFAULT_NGRAM).toEqual({ maxOrder: 3, decay: 1 });
  });

  it('uniform with no observations', () => {
    const d = createNgram().predict();
    expect(Object.keys(d).length).toBe(ALPHABET.length);
    for (const s of ALPHABET) expect(d[s]).toBeCloseTo(1 / ALPHABET.length, 12);
  });

  it('order 0 uses escape method C', () => {
    const p = createNgram({ maxOrder: 0 }, A3);
    feed(p, ['a', 'a', 'b']);
    const d = p.predict();
    expect(d.a).toBeCloseTo(2 / 5 + (2 / 5) / 3, 12);
    expect(d.b).toBeCloseTo(1 / 5 + (2 / 5) / 3, 12);
    expect(d.c).toBeCloseTo((2 / 5) / 3, 12);
    expect(sum(d)).toBeCloseTo(1, 9);
  });

  it('order 2 learns an alternating sequence', () => {
    const seq = ['a', 'b', 'a', 'b', 'a', 'b', 'a'];
    const hi = createNgram({ maxOrder: 2 }, A3);
    const lo = createNgram({ maxOrder: 0 }, A3);
    feed(hi, seq);
    feed(lo, seq);
    const t = top1(hi.predict());
    expect(t.symbol).toBe('b');
    expect(t.p).toBeGreaterThan(lo.predict().b!);
  });

  it('startRun clears context but keeps counts', () => {
    const p = createNgram({ maxOrder: 2 }, A3);
    feed(p, ['a', 'b', 'a', 'b', 'a']);
    p.startRun();
    const ref = createNgram({ maxOrder: 0 }, A3);
    feed(ref, ['a', 'b', 'a', 'b', 'a']);
    const d = p.predict();
    const r = ref.predict();
    for (const s of A3) expect(d[s]).toBeCloseTo(r[s]!, 12);
  });

  it('never-seen symbol keeps p > 0 and sum 1', () => {
    const p = createNgram({}, A3);
    feed(p, ['a', 'a', 'b', 'a']);
    const d = p.predict();
    expect(d.c).toBeGreaterThan(0);
    expect(sum(d)).toBeCloseTo(1, 9);
  });

  it('ignores symbols outside the alphabet', () => {
    const p = createNgram({}, A3);
    feed(p, ['a', 'zzz', 'b']);
    const d = p.predict();
    expect(sum(d)).toBeCloseTo(1, 9);
    expect(Object.keys(d).sort()).toEqual(['a', 'b', 'c']);
    for (const s of A3) expect(d[s]).toBeGreaterThan(0);
    const q = createNgram({}, A3);
    feed(q, ['a', 'b']);
    for (const s of A3) expect(d[s]).toBeCloseTo(q.predict()[s]!, 12);
  });

  it('decay makes recent symbols weigh more', () => {
    const seq = [...Array(10).fill('a'), 'b', 'b', 'b'] as string[];
    const dec = createNgram({ maxOrder: 0, decay: 0.5 }, A3);
    const nod = createNgram({ maxOrder: 0, decay: 1 }, A3);
    feed(dec, seq);
    feed(nod, seq);
    expect(dec.predict().b!).toBeGreaterThan(nod.predict().b!);
    expect(sum(dec.predict())).toBeCloseTo(1, 9);
  });

  it('is deterministic', () => {
    const seq = ['a', 'b', 'c', 'a', 'b', 'a', 'c'];
    const x = createNgram({}, A3);
    const y = createNgram({}, A3);
    feed(x, seq);
    feed(y, seq);
    expect(x.predict()).toEqual(y.predict());
  });
});

describe('ngramConfidence', () => {
  it('is the probability of top1', () => {
    expect(ngramConfidence({ a: 0.2, b: 0.5, c: 0.3 })).toBe(0.5);
  });
});
