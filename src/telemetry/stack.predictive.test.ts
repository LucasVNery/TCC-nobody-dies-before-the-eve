// Predictive boss (6a) wired through createTelemetryStack, the RunDirector and the log.
// The synthetic playthroughs come from the shared stack-level loop (the V0 runner is frozen and cannot pass
// `predictiveBoss`); see ./testing/playWithPredictiveBoss.
import { describe, it, expect } from 'vitest';
import { LivePredictor } from '../boss/predictive/livePredictor';
import { CONTEXTS } from '../predictor/response';
import { type StyleId } from '../experiments/v0/styles';
import { ProfileAccumulator } from '../profile/profileAccumulator';
import { computeWisdom } from '../enemy/wisdom';
import { bossWisdom } from '../boss/predictive/curves';
import { GAME_VERSION, sessionStartPayload, type LoggedEvent } from './schema';
import { createTelemetryStack, type TelemetryStack, type TelemetryStackOptions } from './stack';
import { DEMO_BOSS, PREDICTIVE_PLAY_STEP_MS, playWithPredictiveBoss } from './testing/playWithPredictiveBoss';

const STEP_MS = PREDICTIVE_PLAY_STEP_MS;
const BOSS = DEMO_BOSS;

type Extra = Pick<TelemetryStackOptions, 'predictiveBoss'>;

const play = (styleId: StyleId, extra: Extra, sessions = 3, runsPerSession = 2): LoggedEvent[] =>
  playWithPredictiveBoss(styleId, { predictiveBoss: extra.predictiveBoss, sessions, runsPerSession });

/** Drops boss.prediction and renumbers seq per session, so the rest of the log can be compared field by field. */
function withoutPredictions(events: readonly LoggedEvent[]): LoggedEvent[] {
  const seq = new Map<string, number>();
  return events
    .filter((e) => e.type !== 'boss.prediction')
    .map((e) => {
      const s = seq.get(e.session_id) ?? 0;
      seq.set(e.session_id, s + 1);
      return { ...e, seq: s };
    });
}

const predictions = (events: readonly LoggedEvent[]) => events.filter((e) => e.type === 'boss.prediction');

/** A bare stack (no agent): the player stands still at the start. */
function bareStack(extra: Partial<TelemetryStackOptions>): TelemetryStack {
  let seed = 7;
  const stack = createTelemetryStack({
    accumulator: new ProfileAccumulator(),
    playerId: 'p1',
    sessionId: 's1',
    firstRunIdx: 0,
    nextSeed: () => seed++,
    entitySize: 20,
    ...extra,
  });
  stack.startSession(sessionStartPayload('2026-01-01T00:00:00.000Z', false), null);
  return stack;
}

/** Kills the current enemy and steps once (with the boss after one encounter, this opens the boss room). */
function killEnemy(stack: TelemetryStack): void {
  stack.encounter.assaltante.takeDamage(1e9);
  stack.step(STEP_MS);
}

function stepFor(stack: TelemetryStack, ms: number): void {
  for (let t = 0; t < ms; t += STEP_MS) stack.step(STEP_MS);
}

describe('predictive boss wiring (6a)', () => {
  it('golden log: W fixed 0 with tau never reached leaves the log identical to the base boss, minus boss.prediction', () => {
    for (const id of ['agressivo', 'variado'] as const) {
      const base = play(id, {});
      const layered = play(id, { predictiveBoss: { wisdom: 0 } });
      const preds = predictions(layered);
      // Several boss fights were played; the layer queried in them and never acted at W=0
      // (measured: agressivo 17 queries, variado 94, max p1 0.73 / 0.81 < tau(0) = 0.9; evasivo and bloqueador do pass it in
      // the telegraph context, so they are not used here).
      expect(layered.filter((e) => e.type === 'profile.snapshot' && e.at === 'boss.entry').length, id).toBeGreaterThan(1);
      expect(preds.length, id).toBeGreaterThan(10);
      for (const p of preds) {
        expect(p.acted, id).toBe(false);
        expect(p.w, id).toBe(0);
        expect(p.p1 as number, id).toBeLessThan(p.tau as number);
      }
      expect(predictions(base), id).toHaveLength(0);
      expect(withoutPredictions(layered), id).toEqual(base);
    }
  });

  it('control: at W fixed 1 the layer acts and the log does differ from the base boss', () => {
    const base = play('bloqueador', {});
    const layered = play('bloqueador', { predictiveBoss: { wisdom: 1 } });
    expect(predictions(layered).some((p) => p.acted === true)).toBe(true);
    expect(withoutPredictions(layered)).not.toEqual(base);
  });

  it.each([
    [Number.NaN, 0],
    [-3, 0],
    [7, 1],
    [0.4, 0.4],
  ])('fixed W %s is logged as w = %s', (fixed, expected) => {
    const stack = bareStack({ boss: BOSS, predictiveBoss: { wisdom: fixed } });
    killEnemy(stack);
    expect(stack.director.inBossRoom).toBe(true);
    expect(stack.encounter.predictiveBoss).not.toBeNull();
    stepFor(stack, 1000);
    const preds = predictions(stack.recorder.drain());
    expect(preds.length).toBeGreaterThan(0);
    for (const p of preds) {
      expect(p.w).toBe(expected);
      expect(Number.isFinite(p.tau as number)).toBe(true);
    }
  });

  it("wisdom 'profile' (the default) reads bossWisdom of the live profile once at entry and freezes it", () => {
    const stack = bareStack({ boss: BOSS, predictiveBoss: {} });
    killEnemy(stack);
    const atEntry = bossWisdom(computeWisdom(stack.accumulator));
    expect(atEntry).toBeGreaterThanOrEqual(0.65);
    stepFor(stack, 3000);
    const preds = predictions(stack.recorder.drain());
    expect(preds.length).toBeGreaterThan(1);
    for (const p of preds) expect(p.w).toBe(atEntry);
  });

  it("an empty profile with wisdom 'profile' logs the 0.65 floor; fixed 0 and 0.4 stay exact", () => {
    for (const [opt, expected] of [[{}, 0.65], [{ wisdom: 0 }, 0], [{ wisdom: 0.4 }, 0.4]] as const) {
      const stack = bareStack({ boss: BOSS, predictiveBoss: opt });
      killEnemy(stack);
      stepFor(stack, 1000);
      const preds = predictions(stack.recorder.drain());
      expect(preds.length).toBeGreaterThan(0);
      for (const p of preds) expect(p.w).toBe(expected);
    }
  });

  it('the layer does not exist without boss', () => {
    const stack = bareStack({ predictiveBoss: { wisdom: 1 } });
    expect(stack.predictor).toBeNull();
    for (let i = 0; i < 3; i++) {
      killEnemy(stack);
      expect(stack.encounter.predictiveBoss).toBeNull();
      stepFor(stack, 500);
    }
    expect(predictions(stack.recorder.drain())).toHaveLength(0);
  });

  it('without predictiveBoss the boss room logs no boss.prediction', () => {
    const stack = bareStack({ boss: BOSS });
    expect(stack.predictor).toBeNull();
    killEnemy(stack);
    expect(stack.director.inBossRoom).toBe(true);
    expect(stack.encounter.predictiveBoss).toBeNull();
    stepFor(stack, 2000);
    expect(predictions(stack.recorder.drain())).toHaveLength(0);
  });

  it('the layer is cleared when the boss room ends (victory) and re-created at the next entry', () => {
    const stack = bareStack({ boss: BOSS, predictiveBoss: { wisdom: 1 } });
    killEnemy(stack);
    expect(stack.encounter.predictiveBoss).not.toBeNull();
    killEnemy(stack); // the boss dies: victory, a new run starts
    expect(stack.director.inBossRoom).toBe(false);
    expect(stack.encounter.predictiveBoss).toBeNull();
    stack.recorder.drain();
    stepFor(stack, 1000);
    expect(predictions(stack.recorder.drain())).toHaveLength(0); // no queries outside the boss room
    killEnemy(stack);
    expect(stack.encounter.predictiveBoss).not.toBeNull();
  });

  it('the layer is cleared when the player dies in the boss room', () => {
    const stack = bareStack({ boss: BOSS, predictiveBoss: { wisdom: 1 } });
    killEnemy(stack);
    expect(stack.encounter.predictiveBoss).not.toBeNull();
    stack.encounter.player.takeDamage(1e9);
    stack.step(STEP_MS);
    expect(stack.director.inBossRoom).toBe(false);
    expect(stack.encounter.predictiveBoss).toBeNull();
  });

  it('history of another game version does not train the model; the current version does', () => {
    const played = play('agressivo', {}, 2, 2);
    const other = played.map((e) => (e.type === 'session.start' ? { ...e, game_version: '0.0.1-other' } : e));
    const empty = new LivePredictor({ playerId: 'agent-agressivo', gameVersion: GAME_VERSION });
    const make = (history: readonly LoggedEvent[]) =>
      createTelemetryStack({
        accumulator: new ProfileAccumulator(),
        playerId: 'agent-agressivo',
        sessionId: 'next',
        firstRunIdx: 0,
        nextSeed: () => 1,
        entitySize: 20,
        boss: BOSS,
        predictiveBoss: {},
        history,
      });
    const stale = make(other).predictor!;
    const fresh = make(played).predictor!;
    let differs = false;
    for (const ctx of CONTEXTS) {
      expect(stale.predict(ctx)).toEqual(empty.predict(ctx));
      if (JSON.stringify(fresh.predict(ctx)) !== JSON.stringify(empty.predict(ctx))) differs = true;
    }
    expect(differs).toBe(true);
  });
});
