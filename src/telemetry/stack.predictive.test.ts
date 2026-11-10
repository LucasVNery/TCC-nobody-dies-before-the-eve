// Predictive boss (6a) wired through createTelemetryStack, the RunDirector and the log.
// The V0 agent runner is frozen and cannot pass `predictiveBoss`, so the synthetic playthrough below mirrors its
// session loop at the stack level (same agents, perception, humanizer and seed derivation, imported read-only).
import { describe, it, expect } from 'vitest';
import { createPrng } from '../core/prng';
import { BOSS_CONFIG_DEMO } from '../boss/bossConfig';
import { LivePredictor } from '../boss/predictive/livePredictor';
import { CONTEXTS } from '../predictor/response';
import { DEFAULT_EXPERIMENT, applyIntent, gameSeed, mixSeed } from '../experiments/v0/agentRunner';
import { DEFAULT_HUMANIZER, Humanizer } from '../experiments/v0/humanizer';
import { PerceptionBuffer, observe } from '../experiments/v0/perception';
import { AgentPolicy, PERCEPTION_LAG_MS } from '../experiments/v0/policy';
import { AGENT_STYLES, STYLE_IDS, type StyleId } from '../experiments/v0/styles';
import { ProfileAccumulator } from '../profile/profileAccumulator';
import { computeWisdom } from '../enemy/wisdom';
import { findAbandonedRun } from './abandonedRun';
import { nextRunIdx, rebuildProfileWithStats } from './replay';
import { GAME_VERSION, sessionStartPayload, type LoggedEvent } from './schema';
import { createTelemetryStack, type TelemetryStack, type TelemetryStackOptions } from './stack';

const SEED = 4242;
const STEP_MS = DEFAULT_EXPERIMENT.stepMs;
const BOSS = { config: BOSS_CONFIG_DEMO, afterEncounters: 1 };

type Extra = Pick<TelemetryStackOptions, 'predictiveBoss'>;

/**
 * One agent's sessions through the real stack with the boss room on (the V0 runner's loop: profile rebuilt from the
 * accumulated log at each session start, run numbering continued, abandoned run closed, agent streams per session).
 */
function play(styleId: StyleId, extra: Extra, sessions = 3, runsPerSession = 2, runCapMs = 120_000): LoggedEvent[] {
  const agentIndex = STYLE_IDS.indexOf(styleId);
  const playerId = `agent-${styleId}`;
  const history: LoggedEvent[] = [];
  for (let n = 0; n < sessions; n++) {
    const { accumulator } = rebuildProfileWithStats(history, playerId);
    const firstRunIdx = nextRunIdx(history, playerId);
    const abandoned = findAbandonedRun(history, playerId);
    let runIdx = firstRunIdx;
    let runEnded = false;
    const stack = createTelemetryStack({
      accumulator,
      playerId,
      sessionId: `${styleId}-s${n}`,
      firstRunIdx,
      nextSeed: () => gameSeed(SEED, agentIndex, runIdx++),
      entitySize: 20,
      onRunEnd: () => {
        runEnded = true;
      },
      boss: BOSS,
      history,
      ...extra,
    });
    stack.startSession(sessionStartPayload(new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(), true), abandoned);
    runEnded = false;
    const humanizer = new Humanizer(DEFAULT_HUMANIZER, createPrng(mixSeed(SEED, agentIndex, 3, n)).next);
    const policy = new AgentPolicy(AGENT_STYLES[styleId], humanizer, createPrng(mixSeed(SEED, agentIndex, 2, n)).next);
    const buffer = new PerceptionBuffer();
    const { encounter, recorder } = stack;
    let runs = 0;
    let runStartMs = recorder.nowMs;
    while (runs < runsPerSession) {
      if (!encounter.hitStop.active) {
        const t = recorder.nowMs;
        const now = observe(encounter, t, stack.director.runIdx);
        buffer.push(now);
        applyIntent(encounter, policy.decide({ now, seen: buffer.at(t, PERCEPTION_LAG_MS), nowMs: t }));
      }
      stack.step(STEP_MS);
      if (runEnded) {
        runEnded = false;
        runs++;
        runStartMs = recorder.nowMs;
      } else if (recorder.nowMs - runStartMs >= runCapMs) {
        break;
      }
    }
    for (const e of recorder.drain()) history.push(e);
  }
  return history;
}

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
    for (const id of ['agressivo', 'bloqueador'] as const) {
      const base = play(id, {});
      const layered = play(id, { predictiveBoss: { wisdom: 0 } });
      const preds = predictions(layered);
      // Several boss fights were played; the layer queried in them and never acted at W=0
      // (measured: agressivo 3 fights / 17 queries, bloqueador 5 / 116, max p1 ~0.69 < tau(0) = 0.9).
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

  it("wisdom 'profile' (the default) reads computeWisdom of the live profile once at entry and freezes it", () => {
    const stack = bareStack({ boss: BOSS, predictiveBoss: {} });
    killEnemy(stack);
    const atEntry = computeWisdom(stack.accumulator);
    stepFor(stack, 3000);
    const preds = predictions(stack.recorder.drain());
    expect(preds.length).toBeGreaterThan(1);
    for (const p of preds) expect(p.w).toBe(atEntry);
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
