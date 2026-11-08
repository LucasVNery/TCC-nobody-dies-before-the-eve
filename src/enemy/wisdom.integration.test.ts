// src/enemy/wisdom.integration.test.ts
import { describe, it, expect } from 'vitest';
import { createTelemetryStack, type TelemetryStack, type TelemetryStackOptions } from '../telemetry/stack';
import { runBot } from '../telemetry/testing/scriptedBot';
import { sessionStartPayload } from '../telemetry/schema';
import { ProfileAccumulator } from '../profile/profileAccumulator';
import { Encounter } from '../combat/encounter';
import { ASSALTANTE_RULES, choosePatternRule, type Blackboard, type Rule } from '../ai/rules/assaltanteRules';
import { ELITE_PATTERN_WEIGHTS } from '../combat/eliteDefs';
import { createPrng, type Prng } from '../core/prng';
import { ARENA_BOUNDS, ASSALTANTE_CHASE_SPEED, LUNGE, PLAYER_MAX_HP } from '../combat/movementDefs';
import { NEUTRAL_TUNING, PRESSURE_CONFIG, tuningFor } from './pressure';
import type { EnemyState } from '../combat/types';

const STEP = 1000 / 60;
const INFO = sessionStartPayload('2026-11-08T00:00:00.000Z', true);

function build(enemies?: TelemetryStackOptions['enemies'], accumulator = new ProfileAccumulator()) {
  let seed = 4242;
  const runEnds = { count: 0 };
  const stack = createTelemetryStack({
    accumulator,
    playerId: 'p',
    sessionId: 's',
    firstRunIdx: 0,
    nextSeed: () => seed++,
    entitySize: 20,
    onRunEnd: () => { runEnds.count += 1; },
    ...(enemies ? { enemies } : {}),
  });
  return { stack, runEnds };
}

/**
 * Plays the scripted bot until 3 runs have ended (fixed tick budget, same for every stack). `json`: the game log minus
 * the `encounter.enemy_wisdom` metadata (logged only when wisdom is on) and minus `seq`, which that event shifts.
 * `rawJson`: the whole drained log as is (seq included), for strict identity of the default path.
 */
function threeRuns(enemies?: TelemetryStackOptions['enemies']): { json: string; rawJson: string; runs: number; wisdomEvents: number } {
  const { stack, runEnds } = build(enemies);
  stack.startSession(INFO, null);
  let guard = 0;
  while (runEnds.count < 3 && guard++ < 100) runBot(stack, 600);
  const log = stack.recorder.drain();
  const game = log.filter((e) => e.type !== 'encounter.enemy_wisdom').map(({ seq: _seq, ...rest }) => rest);
  return { json: JSON.stringify(game), rawJson: JSON.stringify(log), runs: runEnds.count, wisdomEvents: log.length - game.length };
}

/** Player stands still where it starts; kept alive. Counts enemy.attack_start over `ms`. */
function attacksWhileStandingStill(stack: TelemetryStack, ms: number): number {
  let attacks = 0;
  stack.encounter.bus.on('enemy.attack_start', () => { attacks += 1; });
  stack.startSession(INFO, null);
  for (let t = 0; t < ms; t += STEP) {
    stack.encounter.player.hp = PLAYER_MAX_HP;
    stack.step(STEP);
  }
  return attacks;
}

const INSET = 40;
const CORNERS = [
  { x: ARENA_BOUNDS.x + INSET, y: ARENA_BOUNDS.y + INSET },
  { x: ARENA_BOUNDS.x + ARENA_BOUNDS.width - INSET, y: ARENA_BOUNDS.y + INSET },
  { x: ARENA_BOUNDS.x + INSET, y: ARENA_BOUNDS.y + ARENA_BOUNDS.height - INSET },
  { x: ARENA_BOUNDS.x + ARENA_BOUNDS.width - INSET, y: ARENA_BOUNDS.y + ARENA_BOUNDS.height - INSET },
];

/**
 * Player always > 550 px away (beyond any lunge, so the enemy only chases): whenever the enemy gets closer the player
 * is moved to the arena corner farthest from it. Returns the highest chase speed observed (px/s) on chase-only ticks.
 */
function maxObservedChaseSpeed(stack: TelemetryStack, ms: number): number {
  const enc = stack.encounter;
  stack.startSession(INFO, null);
  let max = 0;
  for (let t = 0; t < ms; t += STEP) {
    const e = enc.assaltante.position;
    const p = enc.player.position;
    if (Math.hypot(e.x - p.x, e.y - p.y) < 550) {
      const far = CORNERS.reduce((a, c) => (Math.hypot(c.x - e.x, c.y - e.y) > Math.hypot(a.x - e.x, a.y - e.y) ? c : a));
      enc.resetPlayer(far);
    }
    const before = enc.assaltante.position;
    const stateBefore: EnemyState = enc.assaltante.state;
    stack.step(STEP);
    const after = enc.assaltante.position;
    if (stateBefore === 'chasing' && enc.assaltante.state === 'chasing') {
      max = Math.max(max, Math.hypot(after.x - before.x, after.y - before.y) / (STEP / 1000));
    }
  }
  return max;
}

/** The 0.0.7 choosePatternRule, copied verbatim as the reference for the PRNG-consumption check. */
function legacyChoose(bb: Blackboard, prng: Prng): Rule {
  const eligible = ASSALTANTE_RULES.filter((r) => r.pattern !== undefined && r.precond(bb));
  if (eligible.length === 0) return ASSALTANTE_RULES.find((r) => r.id === 'assaltante.chase')!;
  const total = eligible.reduce((sum, r) => sum + ELITE_PATTERN_WEIGHTS[r.pattern!], 0);
  let roll = prng.next() * total;
  for (const r of eligible) {
    roll -= ELITE_PATTERN_WEIGHTS[r.pattern!];
    if (roll < 0) return r;
  }
  return eligible[eligible.length - 1];
}

function newEncounter(): Encounter {
  return new Encounter(
    { x: 800, y: 600, width: 20, height: 20 },
    { x: 100, y: 100, width: 20, height: 20 },
  );
}

describe('enemy tuning integration (opt-in)', () => {
  it('(a) without enemies, and with wisdom fixed 0, the 3-run log is bit-identical (apart from the wisdom event)', () => {
    const plain = threeRuns();
    const fixed0 = threeRuns({ wisdom: { fixed: 0 } });
    const plainAgain = threeRuns();
    expect(plain.runs).toBeGreaterThanOrEqual(3);
    expect(plain.wisdomEvents).toBe(0);
    expect(fixed0.wisdomEvents).toBeGreaterThan(0);
    expect(fixed0.json).toBe(plain.json);
    expect(plainAgain.json).toBe(plain.json);
    // Strict identity of the default path: two runs without `enemies` give the same raw log, seq included.
    expect(plainAgain.rawJson).toBe(plain.rawJson);
  }, 60_000);

  it('(b) wisdom fixed 1: more attacks in 60 s against a player standing still nearby', () => {
    const at0 = attacksWhileStandingStill(build({ wisdom: { fixed: 0 } }).stack, 60_000);
    const at1 = attacksWhileStandingStill(build({ wisdom: { fixed: 1 } }).stack, 60_000);
    expect(at0).toBeGreaterThan(0);
    expect(at1).toBeGreaterThan(at0);
  });

  it('(c) wisdom fixed 1: a kited enemy chases faster, never above 1.25 × 150', () => {
    const v0 = maxObservedChaseSpeed(build({ wisdom: { fixed: 0 } }).stack, 30_000);
    const v1 = maxObservedChaseSpeed(build({ wisdom: { fixed: 1 } }).stack, 30_000);
    expect(v0).toBeCloseTo(ASSALTANTE_CHASE_SPEED, 6);
    expect(v1).toBeGreaterThan(v0 + 1);
    expect(v1).toBeLessThanOrEqual(PRESSURE_CONFIG.chaseMaxMult * ASSALTANTE_CHASE_SPEED + 1e-6);
  });

  it('(d) choosePatternRule without a weight multiplier draws exactly as before (200 draws)', () => {
    const states: EnemyState[] = ['idle', 'chasing'];
    const distances = [10, 50, 60, 80, 140, 150, 200, 260, 300, 520, 600];
    const a = createPrng(4242);
    const b = createPrng(4242);
    const c = createPrng(4242);
    for (let i = 0; i < 200; i++) {
      const bb: Blackboard = {
        distanceToPlayer: distances[i % distances.length],
        state: states[i % 2],
        lungeReady: i % 3 !== 0,
        chargeReady: i % 4 !== 0,
        patternReady: i % 7 !== 0,
      };
      const ref = legacyChoose(bb, a).id;
      expect(choosePatternRule(bb, b).id).toBe(ref);
      expect(choosePatternRule(bb, c, 1).id).toBe(ref);
    }
    const nextRef = a.next();
    expect(b.next()).toBe(nextRef);
    expect(c.next()).toBe(nextRef);
  });

  it('(d2) a lunge weight multiplier > 1 picks the lunge more often', () => {
    const bb: Blackboard = { distanceToPlayer: 55, state: 'chasing', lungeReady: true, chargeReady: true, patternReady: true };
    const near: Blackboard = { ...bb, distanceToPlayer: 200 };
    const count = (mult: number, board: Blackboard) => {
      const prng = createPrng(7);
      let n = 0;
      for (let i = 0; i < 2000; i++) if (choosePatternRule(board, prng, mult).pattern === 'lunge') n++;
      return n;
    };
    // Only the lunge is eligible at 200 px: always lunge whatever the multiplier.
    expect(count(1.6, near)).toBe(2000);
    // In melee the lunge is not eligible (below LUNGE.minDistance): the multiplier changes nothing.
    expect(count(1.6, bb)).toBe(count(1, bb));
    const mixed: Blackboard = { ...bb, distanceToPlayer: LUNGE.minDistance };
    expect(count(1.6, mixed)).toBeGreaterThanOrEqual(count(1, mixed));
  });

  it('(e) in boss mode setTuning does not change the chase speed', () => {
    const enc = newEncounter();
    enc.assaltante.configureBoss({ maxHp: 300, advanceMult: 1.2, bodyScale: 1.7 });
    const before = enc.assaltante.currentChaseSpeed;
    enc.assaltante.setTuning(tuningFor(1, 1));
    enc.assaltante.setWisdom(1);
    enc.assaltante.setKitingLevel(1);
    expect(enc.assaltante.currentChaseSpeed).toBe(before);
    expect(enc.assaltante.tuning).toEqual(NEUTRAL_TUNING);
  });

  it('(f) the telegraph runs at the same pace with wisdom 0 and wisdom 1', () => {
    const trace = (w: number, kind: 'combo' | 'slam') => {
      const enc = newEncounter();
      enc.assaltante.setWisdom(w);
      enc.assaltante.setKitingLevel(w);
      const target = { x: enc.assaltante.position.x + 30, y: enc.assaltante.position.y };
      enc.assaltante.beginPattern(kind, target);
      const out: (number | null)[] = [];
      for (let i = 0; i < 90; i++) {
        out.push(enc.assaltante.telegraph?.progress ?? null);
        enc.assaltante.step(STEP, target);
      }
      return out;
    };
    for (const kind of ['combo', 'slam'] as const) expect(trace(1, kind)).toEqual(trace(0, kind));
  });

  it('lunge cooldown under pressure never drops below the 3 s floor and shared constants stay intact', () => {
    /** Gaps (ms) between lunge starts with the player kept 200 px away (only the short lunge is eligible). */
    const lungeGaps = (scale: number): number[] => {
      const enc = newEncounter();
      enc.assaltante.setTuning({ ...NEUTRAL_TUNING, patternPauseMs: PRESSURE_CONFIG.pauseMinMs, lungeCooldownScale: scale });
      const starts: number[] = [];
      let now = 0;
      enc.bus.on('enemy.attack_start', (e) => { if (e.kind === 'lunge') starts.push(now); });
      for (; now < 40_000; now += STEP) {
        const a = enc.assaltante.position;
        const p = enc.player.position;
        const d = Math.hypot(p.x - a.x, p.y - a.y);
        if (enc.assaltante.state !== 'lunging' && Math.abs(d - 200) > 1) {
          const toCentre = a.x < ARENA_BOUNDS.width / 2 ? 1 : -1;
          enc.resetPlayer({ x: a.x + 200 * toCentre, y: a.y });
        }
        enc.player.hp = PLAYER_MAX_HP;
        enc.step(STEP);
      }
      return starts.slice(1).map((t, i) => t - starts[i]);
    };
    const floored = lungeGaps(0.1);
    expect(floored.length).toBeGreaterThan(3);
    expect(Math.min(...floored)).toBeGreaterThanOrEqual(PRESSURE_CONFIG.lungeCooldownFloorMs - STEP);
    expect(Math.min(...floored)).toBeLessThan(LUNGE.cooldownMs * 0.6);
    const neutral = lungeGaps(1);
    expect(Math.min(...neutral)).toBeGreaterThanOrEqual(LUNGE.cooldownMs - STEP);
    expect(LUNGE.cooldownMs).toBe(6000);
    expect(NEUTRAL_TUNING.patternPauseMs).toBe(700);
  });

  it('wisdom from the profile rises above 0 within a session once encounters have closed', () => {
    const { stack } = build({ wisdom: { source: 'profile' } });
    stack.startSession(INFO, null);
    expect(stack.encounter.assaltante.wisdom).toBe(0);
    let seen = 0;
    for (let i = 0; i < 40 && seen === 0; i++) {
      runBot(stack, 600);
      seen = stack.encounter.assaltante.wisdom;
    }
    expect(seen).toBeGreaterThan(0);
  }, 60_000);

  it('the wisdom callback runs once per non-boss encounter start', () => {
    let calls = 0;
    let seed = 4242;
    const stack = createTelemetryStack({
      accumulator: new ProfileAccumulator(),
      playerId: 'p',
      sessionId: 's',
      firstRunIdx: 0,
      nextSeed: () => seed++,
      entitySize: 20,
      boss: { afterEncounters: 2 },
      enemies: { wisdom: { fixed: 0.5 } },
    });
    let starts = 0;
    let inBoss = false;
    stack.encounter.bus.on('encounter.start', () => { if (!stack.director.inBossRoom) starts += 1; else inBoss = true; });
    const original = stack.encounter.assaltante.setWisdom.bind(stack.encounter.assaltante);
    stack.encounter.assaltante.setWisdom = (w: number) => { calls += 1; original(w); };
    stack.startSession(INFO, null);
    const kill = () => {
      stack.encounter.assaltante.takeDamage(1e9);
      stack.step(STEP);
    };
    kill();
    expect(stack.encounter.assaltante.tuning).toEqual(tuningFor(0.5, 0));
    kill();
    expect(inBoss).toBe(true);
    expect(stack.encounter.assaltante.tuning).toEqual(NEUTRAL_TUNING); // the boss ignores W
    kill(); // boss dies: victory, a new run starts
    expect(stack.director.inBossRoom).toBe(false);
    expect(stack.encounter.assaltante.tuning).toEqual(tuningFor(0.5, 0));
    expect(starts).toBe(3);
    expect(calls).toBe(starts);
  });
});
