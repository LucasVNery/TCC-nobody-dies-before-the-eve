import { describe, it, expect, vi } from 'vitest';
import { PredictiveBrain } from './predictiveBrain';
import { PREDICTIVE } from './curves';
import type { BossAdvice } from './advice';
import type { BossPredictionPayload } from '../../core/events';
import { LivePredictor } from './livePredictor';
import type { ResponseClass } from '../../predictor/response';
import type { Prng } from '../../core/prng';

const free = { bossFree: true, distance: 50, playerBlocking: false, stamina: 150 };
const busy = { bossFree: false, distance: 50, playerBlocking: false, stamina: 150 };
const seqPrng = (vals: number[]): Prng => {
  let i = 0;
  const next = () => vals[Math.min(i++, vals.length - 1)];
  return { next, nextInt: (n) => Math.floor(next() * n) };
};

function stub(top1: ResponseClass, p1: number) {
  const calls: string[] = [];
  return {
    calls,
    predictor: {
      predict: (ctx: string) => {
        calls.push(ctx);
        return { top1, p1, entropy: 1 };
      },
    } as unknown as LivePredictor,
  };
}

function make(opts: { predictor: LivePredictor; w: number; prng?: Prng }) {
  const advice: Array<BossAdvice | null> = [];
  const events: BossPredictionPayload[] = [];
  const brain = new PredictiveBrain({
    predictor: opts.predictor,
    w: opts.w,
    prng: opts.prng ?? seqPrng([0.99]),
    setAdvice: (a) => advice.push(a),
    emit: (p) => events.push(p),
  });
  return { brain, advice, events };
}

describe('PredictiveBrain', () => {
  it('queries at simulated 0, 400 and 800 ms, none in between, with the band x telegraph context', () => {
    const s = stub('dodge', 0.1);
    const { brain, events } = make({ predictor: s.predictor, w: 0.5 });
    for (let t = 0; t < 1000; t += 100) brain.step(100, free);
    expect(events.length).toBe(3);
    expect(s.calls).toEqual(['near|telegraph|ok', 'near|telegraph|ok', 'near|telegraph|ok']); // distance 50 -> near
  });

  it('queries with the stamina band: 10 -> empty, 100 -> ok', () => {
    for (const [stamina, band] of [[10, 'empty'], [100, 'ok']] as const) {
      const s = stub('dodge', 0.1);
      const { brain } = make({ predictor: s.predictor, w: 0.5 });
      brain.step(100, { ...free, stamina });
      expect(s.calls).toEqual([`near|telegraph|${band}`]);
    }
  });

  it('system: a predictor that expects a dodge only when stamina is empty yields the chain counter only then', () => {
    const predictor = {
      predict: (ctx: string) =>
        ctx.endsWith('|empty') ? { top1: 'dodge' as const, p1: 0.99, entropy: 1 } : { top1: 'throw' as const, p1: 0.99, entropy: 1 },
    } as unknown as LivePredictor;
    const low = make({ predictor, w: 1 });
    low.brain.step(100, { ...free, stamina: 10 });
    const high = make({ predictor, w: 1 });
    high.brain.step(100, { ...free, stamina: 100 });
    expect(low.advice[0]?.counters).toContain('chain');
    expect(high.advice[0]?.counters ?? []).not.toContain('chain');
  });

  it('never queries while the boss is not free', () => {
    const s = stub('dodge', 0.1);
    const { brain, events } = make({ predictor: s.predictor, w: 0.5 });
    for (let t = 0; t < 2000; t += 100) brain.step(100, busy);
    expect(events.length).toBe(0);
    brain.step(100, free); // time elapsed meanwhile: queries at once
    expect(events.length).toBe(1);
  });

  it('empty model: acted=false at W=0 and W=1, no advice ever, no throw', () => {
    for (const w of [0, 1]) {
      const { brain, advice, events } = make({ predictor: new LivePredictor({ playerId: 'p', gameVersion: 'v' }), w });
      for (let t = 0; t < 2000; t += 50) brain.step(50, free);
      expect(events.length).toBeGreaterThan(0);
      expect(events.every((e) => !e.acted && e.move.length === 0 && e.used_class === null)).toBe(true);
      expect(advice.every((a) => a === null)).toBe(true);
    }
  });

  it('acts above tau: advice from lead/weightMult/holdMaxMs/counters, payload finite', () => {
    const s = stub('block', 0.95);
    const { brain, advice, events } = make({ predictor: s.predictor, w: 1 });
    brain.step(100, free);
    expect(events[0]).toMatchObject({ top1: 'block', acted: true, w: 1, used_class: 'block', deliberate_error: false });
    expect(events[0].move).toEqual(['hold', 'tilt']);
    for (const k of ['p1', 'entropy', 'w', 'tau'] as const) expect(Number.isFinite(events[0][k])).toBe(true);
    expect(advice[0]).toEqual({ counters: ['hold', 'tilt'], usedClass: 'block', lead: 1, weightMult: 3, holdMaxMs: 800 });
  });

  it('advice expires after predictionValidMs', () => {
    let p = 0.95;
    const predictor = { predict: () => ({ top1: 'block' as const, p1: p, entropy: 1 }) } as unknown as LivePredictor;
    const { brain, advice } = make({ predictor, w: 1 });
    brain.step(100, free); // acts at 0
    p = 0.1; // later queries stay quiet
    for (let t = 100; t < PREDICTIVE.predictionValidMs; t += 100) brain.step(100, free);
    expect(advice.filter((a) => a === null).length).toBe(0);
    brain.step(100, free); // now = 1200
    expect(advice[advice.length - 1]).toBeNull();
  });

  it('advice clears as soon as the boss is no longer free (attack pattern began), chain included', () => {
    for (const cls of ['block', 'dodge'] as const) {
      const s = stub(cls, 0.95); // dodge -> chain + tilt, block -> hold + tilt
      const a = make({ predictor: s.predictor, w: 1 });
      a.brain.step(100, free);
      expect(a.advice[a.advice.length - 1]).not.toBeNull();
      a.brain.step(100, busy);
      expect(a.advice[a.advice.length - 1]).toBeNull();
    }
  });

  it('uses only its own PRNG (consumed only when it acts)', () => {
    const prng = { next: vi.fn(() => 0.99), nextInt: vi.fn(() => 0) };
    const quiet = make({ predictor: stub('dodge', 0.1).predictor, w: 1, prng });
    quiet.brain.step(100, free);
    expect(prng.next).not.toHaveBeenCalled();
    const loud = make({ predictor: stub('dodge', 0.95).predictor, w: 1, prng });
    loud.brain.step(100, free);
    expect(prng.next).toHaveBeenCalled();
  });

  it('a deliberate error reports the class it used', () => {
    const s = stub('dodge', 0.95);
    const { brain, events } = make({ predictor: s.predictor, w: 0, prng: seqPrng([0, 0]) });
    brain.step(100, free);
    expect(events[0].deliberate_error).toBe(true);
    expect(events[0].used_class).not.toBe('dodge');
  });
});
