import { describe, expect, it } from 'vitest';
import { evaluatePlayer, evaluateResponses, meanOf } from './prequential';
import type { ContextPredictor } from './contextual';
import { RESPONSE_CLASSES, type ResponseDecision } from './response';
import { createNgram } from './ngram';
import { ALPHABET, type Decision } from './symbols';
import type { Predictor } from './types';

const A = ALPHABET[0]!;
const B = ALPHABET[1]!;

const dec = (runIdx: number, i: number, symbol: string): Decision => ({ runIdx, encIdx: 0, tMs: i * 100, symbol });
const uniform = () => Object.fromEntries(ALPHABET.map((s) => [s, 1 / ALPHABET.length]));

describe('evaluatePlayer', () => {
  it('calls predict before observe, never leaks the current symbol', () => {
    const log: string[] = [];
    const make = (): Predictor => ({
      startRun: () => log.push('start'),
      predict: () => { log.push('predict'); return uniform(); },
      observe: (s) => log.push(`observe:${s}`),
    });
    const ds = [dec(0, 0, A), dec(0, 1, B), dec(1, 2, A)];
    evaluatePlayer(ds, make);
    expect(log).toEqual([
      'predict', `observe:${A}`,
      'predict', `observe:${B}`,
      'start', 'predict', `observe:${A}`,
    ]);
  });

  it('learns a periodic sequence: late hits, better second half', () => {
    const ds = Array.from({ length: 40 }, (_, i) => dec(0, i, i % 2 === 0 ? A : B));
    const steps = evaluatePlayer(ds, () => createNgram());
    expect(steps.slice(-6).every((s) => s.top1Hit)).toBe(true);
    const acc = (xs: typeof steps) => meanOf(xs, (s) => (s.top1Hit ? 1 : 0));
    expect(acc(steps.slice(20))).toBeGreaterThan(acc(steps.slice(0, 20)));
  });

  it('startRun exactly once per new run (not before the first)', () => {
    let starts = 0;
    const make = (): Predictor => ({ startRun: () => { starts++; }, predict: uniform, observe: () => {} });
    evaluatePlayer([dec(0, 0, A), dec(0, 1, A), dec(1, 2, A), dec(1, 3, A), dec(2, 4, A)], make);
    expect(starts).toBe(2);
  });

  it('handles 0 and 1 decisions', () => {
    expect(evaluatePlayer([], () => createNgram())).toEqual([]);
    const one = evaluatePlayer([dec(0, 0, A)], () => createNgram());
    expect(one).toHaveLength(1);
    expect(one[0]!.logLoss).toBeCloseTo(Math.log(ALPHABET.length), 9);
  });

  it('step is global, runStep resets per run', () => {
    const steps = evaluatePlayer([dec(0, 0, A), dec(0, 1, B), dec(1, 2, A), dec(1, 3, B), dec(1, 4, A)], () => createNgram());
    expect(steps.map((s) => s.step)).toEqual([0, 1, 2, 3, 4]);
    expect(steps.map((s) => s.runStep)).toEqual([0, 1, 0, 1, 2]);
    expect(steps.map((s) => s.runIdx)).toEqual([0, 0, 1, 1, 1]);
  });
});

describe('meanOf', () => {
  it('returns 0 for empty', () => {
    expect(meanOf([], (s) => s.brier)).toBe(0);
  });
});

describe('evaluateResponses', () => {
  const rd = (runIdx: number, i: number, cls: ResponseDecision['cls']): ResponseDecision => ({
    runIdx, encIdx: 0, tMs: i * 100, cls, ctx: `c${i}`,
  });
  const uni = () => Object.fromEntries(RESPONSE_CLASSES.map((s) => [s, 1 / RESPONSE_CLASSES.length]));

  it('predict before observe, startRun on run change, runStep restarts', () => {
    const log: string[] = [];
    const make = (): ContextPredictor => ({
      startRun: () => log.push('start'),
      predict: (c) => { log.push(`predict:${c}`); return uni(); },
      observe: (c, k) => log.push(`observe:${c}:${k}`),
    });
    const out = evaluateResponses([rd(0, 0, 'light'), rd(0, 1, 'dodge'), rd(1, 2, 'block')], make);
    expect(log).toEqual([
      'predict:c0', 'observe:c0:light',
      'predict:c1', 'observe:c1:dodge',
      'start', 'predict:c2', 'observe:c2:block',
    ]);
    expect(out.map((s) => s.runStep)).toEqual([0, 1, 0]);
    expect(out.map((s) => s.step)).toEqual([0, 1, 2]);
    // uniform: ties break by RESPONSE_CLASSES order, so 'light' (first) is top1
    expect(out[0]!.top1Hit).toBe(true);
    expect(out[1]!.top1Hit).toBe(false);
  });

  it('empty list gives []', () => {
    expect(evaluateResponses([], () => ({ startRun() {}, predict: () => uni(), observe() {} }))).toEqual([]);
  });
});
