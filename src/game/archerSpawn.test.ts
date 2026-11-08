// src/game/archerSpawn.test.ts
// Task 8 (spec 2026-11-08 §6 / §8b-6): RunDirector mixes archer encounters into runs with its own PRNG
// (runSeed ^ 0xa4c4e2), drawn once per non-boss encounter from the second one of each run on.
import { describe, it, expect } from 'vitest';
import { createTelemetryStack, type TelemetryStackOptions } from '../telemetry/stack';
import { sessionStartPayload, type LoggedEvent } from '../telemetry/schema';
import { ProfileAccumulator } from '../profile/profileAccumulator';
import { runBot } from '../telemetry/testing/scriptedBot';
import type { EnemyVariant } from '../combat/archerDefs';

const STEP = 1000 / 60;
const INFO = sessionStartPayload('2026-11-08T00:00:00.000Z', true);

interface BuildOpts {
  enemies?: TelemetryStackOptions['enemies'];
  boss?: TelemetryStackOptions['boss'];
  /** Seed of every run when set (the same run replayed); otherwise 4242, 4243, ... */
  fixedSeed?: number;
}

function build(o: BuildOpts = {}) {
  let seed = 4242;
  const runEnds = { count: 0 };
  const stack = createTelemetryStack({
    accumulator: new ProfileAccumulator(),
    playerId: 'p',
    sessionId: 's',
    firstRunIdx: 0,
    nextSeed: () => (o.fixedSeed !== undefined ? o.fixedSeed : seed++),
    entitySize: 20,
    onRunEnd: () => { runEnds.count += 1; },
    ...(o.enemies ? { enemies: o.enemies } : {}),
    ...(o.boss ? { boss: o.boss } : {}),
  });
  return { stack, runEnds };
}

type Stack = ReturnType<typeof build>['stack'];

function kill(stack: Stack): void {
  stack.encounter.assaltante.takeDamage(1e9);
  stack.step(STEP);
}

function killPlayer(stack: Stack): void {
  stack.encounter.player.hp = 0;
  stack.step(STEP);
}

const variant = (stack: Stack): EnemyVariant => stack.encounter.assaltante.variant;
const wisdomEvents = (log: readonly LoggedEvent[]) => log.filter((e) => e.type === 'encounter.enemy_wisdom');

/** Variant of each encounter of one run: the first one plus `kills` more. */
function typeSequence(stack: Stack, kills: number): EnemyVariant[] {
  const seq = [variant(stack)];
  for (let i = 0; i < kills; i++) {
    kill(stack);
    seq.push(variant(stack));
  }
  return seq;
}

/** Bot plays until 3 runs ended (fixed budget); the whole drained log as JSON. */
function threeRunsLog(enemies?: TelemetryStackOptions['enemies']): { raw: string; runs: number } {
  const { stack, runEnds } = build({ enemies });
  stack.startSession(INFO, null);
  let guard = 0;
  while (runEnds.count < 3 && guard++ < 100) runBot(stack, 600);
  return { raw: JSON.stringify(stack.recorder.drain()), runs: runEnds.count };
}

describe('archer spawn mix (RunDirector)', () => {
  it('chance 1: the first encounter is the Assaltante, the next ones the Archer, the boss the Assaltante', () => {
    const { stack } = build({ enemies: { wisdom: { fixed: 0.5 }, archer: { chance: 1 } }, boss: { afterEncounters: 3 } });
    stack.startSession(INFO, null);
    expect(variant(stack)).toBe('assaltante');
    kill(stack);
    expect(variant(stack)).toBe('arqueiro');
    kill(stack);
    expect(variant(stack)).toBe('arqueiro');
    kill(stack);
    expect(stack.director.inBossRoom).toBe(true);
    expect(variant(stack)).toBe('assaltante');
    kill(stack); // boss down: a new run, whose first encounter is the Assaltante again
    expect(stack.director.inBossRoom).toBe(false);
    expect(stack.director.runIdx).toBe(1);
    expect(variant(stack)).toBe('assaltante');
    kill(stack);
    expect(variant(stack)).toBe('arqueiro');
  });

  it('chance 0 never spawns the Archer', () => {
    const { stack } = build({ enemies: { wisdom: { fixed: 0.5 }, archer: { chance: 0 } } });
    stack.startSession(INFO, null);
    expect(typeSequence(stack, 40).every((v) => v === 'assaltante')).toBe(true);
  });

  it('chance 0 leaves the log identical to the stack without the option (with and without wisdom)', () => {
    const plain = threeRunsLog();
    const zero = threeRunsLog({ archer: { chance: 0 } });
    expect(plain.runs).toBeGreaterThanOrEqual(3);
    expect(zero.raw).toBe(plain.raw);
    const wise = threeRunsLog({ wisdom: { fixed: 0.3 } });
    const wiseZero = threeRunsLog({ wisdom: { fixed: 0.3 }, archer: { chance: 0 } });
    expect(wiseZero.raw).toBe(wise.raw);
  }, 120_000);

  it('the same seed gives the same type sequence', () => {
    const enemies = { wisdom: { fixed: 0.5 }, archer: { chance: 0.5 } };
    const a = build({ enemies });
    const b = build({ enemies });
    a.stack.startSession(INFO, null);
    b.stack.startSession(INFO, null);
    const seqA = typeSequence(a.stack, 30);
    expect(seqA).toEqual(typeSequence(b.stack, 30));
    expect(seqA.includes('arqueiro')).toBe(true);
    expect(seqA.slice(1).includes('assaltante')).toBe(true);
  });

  it('the sequence depends only on the run seed: a run replayed with the same seed draws the same types', () => {
    const { stack } = build({ enemies: { archer: { chance: 0.5 } }, fixedSeed: 777 });
    stack.startSession(INFO, null);
    const run0 = typeSequence(stack, 12);
    killPlayer(stack);
    expect(stack.director.runIdx).toBe(1);
    const run1 = typeSequence(stack, 12);
    expect(run1).toEqual(run0);
    const other = build({ enemies: { archer: { chance: 0.5 } }, fixedSeed: 778 });
    other.stack.startSession(INFO, null);
    expect(typeSequence(other.stack, 12)).not.toEqual(run0);
  });

  it('does not consume the shared game PRNG: run seeds and spawn positions match between chance 0 and chance 1', () => {
    const trace = (chance: number) => {
      const { stack } = build({ enemies: { archer: { chance } }, boss: { afterEncounters: 4 } });
      stack.startSession(INFO, null);
      const positions = [{ ...stack.encounter.assaltante.position }];
      for (let i = 0; i < 14; i++) {
        kill(stack);
        positions.push({ ...stack.encounter.assaltante.position });
      }
      const seeds = stack.recorder.drain().filter((e) => e.type === 'run.start').map((e) => e.seed);
      return { positions, seeds };
    };
    const zero = trace(0);
    const one = trace(1);
    expect(one.seeds.length).toBeGreaterThan(1);
    expect(one.seeds).toEqual(zero.seeds);
    expect(one.positions).toEqual(zero.positions);
  });

  it('over 1000 draws with chance 0.35 the archer fraction lands in [0.30, 0.40]', () => {
    const { stack } = build({ enemies: { archer: { chance: 0.35 } } });
    stack.startSession(INFO, null);
    const seq = typeSequence(stack, 1000);
    expect(stack.director.runIdx).toBe(0); // one run: 1000 draws after its first encounter
    const archers = seq.slice(1).filter((v) => v === 'arqueiro').length;
    expect(archers / 1000).toBeGreaterThanOrEqual(0.3);
    expect(archers / 1000).toBeLessThanOrEqual(0.4);
  });

  it('encounter.enemy_wisdom reports the variant actually played, and the archer gets the director W', () => {
    const { stack } = build({ enemies: { wisdom: { fixed: 0.7 }, archer: { chance: 0.5 } } });
    stack.startSession(INFO, null);
    const played = typeSequence(stack, 20);
    const events = wisdomEvents(stack.recorder.drain());
    expect(events.map((e) => e.enemy_type)).toEqual(played);
    expect(events.every((e) => e.w === 0.7)).toBe(true);
    // The current encounter's enemy carries the W the director computed.
    expect(stack.encounter.assaltante.wisdom).toBe(stack.director.enemyWisdom);
  });

  it('the archer reads the profile W of its own encounter (after the previous encounter boundary)', () => {
    const { stack } = build({ enemies: { wisdom: { source: 'profile' }, archer: { chance: 1 } } });
    stack.startSession(INFO, null);
    for (let i = 0; i < 4; i++) runBot(stack, 600);
    const events = wisdomEvents(stack.recorder.drain());
    const last = events[events.length - 1];
    expect(last.w).toBe(stack.director.enemyWisdom);
    expect(stack.encounter.assaltante.wisdom).toBe(stack.director.enemyWisdom);
  }, 60_000);

  it('leaving an archer encounter (boss or new run) brings back the Assaltante with no enemy shot in flight', () => {
    const fireAndCheck = (stack: Stack) => {
      expect(variant(stack)).toBe('arqueiro');
      for (let t = 0; t < 8000 && stack.encounter.enemyProjectiles.active.length === 0; t += STEP) {
        stack.encounter.player.hp = 100;
        stack.step(STEP);
      }
      expect(stack.encounter.enemyProjectiles.active.length).toBeGreaterThan(0);
    };
    // Archer → boss room.
    const toBoss = build({ enemies: { archer: { chance: 1 } }, boss: { afterEncounters: 2 } }).stack;
    toBoss.startSession(INFO, null);
    kill(toBoss);
    fireAndCheck(toBoss);
    kill(toBoss);
    expect(toBoss.director.inBossRoom).toBe(true);
    expect(variant(toBoss)).toBe('assaltante');
    expect(toBoss.encounter.enemyProjectiles.active).toHaveLength(0);
    // Archer → player death → the next run's first encounter.
    const toRun = build({ enemies: { archer: { chance: 1 } } }).stack;
    toRun.startSession(INFO, null);
    kill(toRun);
    fireAndCheck(toRun);
    killPlayer(toRun);
    expect(toRun.director.runIdx).toBe(1);
    expect(variant(toRun)).toBe('assaltante');
    expect(toRun.encounter.enemyProjectiles.active).toHaveLength(0);
    // Archer → Assaltante inside a run (chance 0.5 mixes both).
    const mixed = build({ enemies: { archer: { chance: 0.5 } } }).stack;
    mixed.startSession(INFO, null);
    let prev = variant(mixed);
    let switches = 0;
    for (let i = 0; i < 40; i++) {
      kill(mixed);
      const now = variant(mixed);
      if (prev === 'arqueiro' && now === 'assaltante') {
        switches += 1;
        expect(mixed.encounter.assaltante.hp).toBe(mixed.encounter.assaltante.maxHp);
        expect(mixed.encounter.enemyProjectiles.active).toHaveLength(0);
      }
      prev = now;
    }
    expect(switches).toBeGreaterThan(0);
  });
});

describe('archer spawn mix: end to end through RunDirector', () => {
  it('chance 1: a bot run meets archers whose shots land or expire, and archer encounters leave distance/patience/punish alone', () => {
    const { stack, runEnds } = build({ enemies: { wisdom: { source: 'profile' }, archer: { chance: 1 } }, boss: {} });
    const profile = stack.encounter.profile;
    const watched = new Set(['distance', 'patience', 'punish']);
    let archerWrites = 0;
    let assaltanteWrites = 0;
    const count = (skill: string) => {
      if (!watched.has(skill)) return;
      if (stack.encounter.assaltante.variant === 'arqueiro') archerWrites += 1;
      else assaltanteWrites += 1;
    };
    const record = profile.record.bind(profile);
    const recordOutcome = profile.recordOutcome.bind(profile);
    profile.record = (skill, ...rest) => { count(skill); return record(skill, ...rest); };
    profile.recordOutcome = (skill, ...rest) => { count(skill); return recordOutcome(skill, ...rest); };
    // Shot outcomes while the archer plays: expired at range, or landed on the player (hurt or defended).
    let shotOutcomes = 0;
    const bus = stack.encounter.bus;
    bus.on('eprojectile.expire', () => { shotOutcomes += 1; });
    bus.on('player.hurt', () => { if (stack.encounter.assaltante.variant === 'arqueiro') shotOutcomes += 1; });
    bus.on('player.defense', () => { if (stack.encounter.assaltante.variant === 'arqueiro') shotOutcomes += 1; });
    stack.startSession(INFO, null);
    let guard = 0;
    while (runEnds.count < 2 && guard++ < 200) runBot(stack, 600);
    const log = stack.recorder.drain();
    const archerShots = log.filter((e) => e.type === 'enemy.attack_start' && e.kind === 'shot');
    expect(runEnds.count).toBeGreaterThanOrEqual(2);
    expect(wisdomEvents(log).some((e) => e.enemy_type === 'arqueiro')).toBe(true);
    expect(archerShots.length).toBeGreaterThan(0);
    expect(shotOutcomes).toBeGreaterThan(0);
    expect(archerWrites).toBe(0);
    expect(assaltanteWrites).toBeGreaterThan(0);
  }, 120_000);
});
