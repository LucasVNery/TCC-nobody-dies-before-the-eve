// src/enemy/wisdomEvent.test.ts
import { describe, it, expect } from 'vitest';
import { createTelemetryStack, type TelemetryStackOptions } from '../telemetry/stack';
import { GAME_VERSION, CONFIG_VERSION, sessionStartPayload, type LoggedEvent } from '../telemetry/schema';
import { ProfileAccumulator } from '../profile/profileAccumulator';
import { rebuildProfileWithStats } from '../telemetry/replay';
import { runBot } from '../telemetry/testing/scriptedBot';
import { computeWisdom, wisdomTier, enemyTypeOf, WISDOM_TIERS } from './wisdom';
import { PRESSURE_CONFIG } from './pressure';
import { ARCHER, ARCHER_RECOVERY_MS, ARCHER_PROGRESS_EPSILON, ARCHER_SIDESTEP_BAND_PX } from '../combat/archerDefs';
import { enemyWisdomLine } from '../scenes/hud/gameplayHud';
import { EventBus } from '../core/eventBus';
import type { GameEvents } from '../core/events';
import { OpportunitySystem } from '../opportunity/opportunitySystem';
import { AssaltanteController } from '../combat/assaltanteController';

const STEP = 1000 / 60;
const INFO = sessionStartPayload('2026-11-08T00:00:00.000Z', true);

function build(enemies?: TelemetryStackOptions['enemies'], boss?: TelemetryStackOptions['boss']) {
  let seed = 4242;
  return createTelemetryStack({
    accumulator: new ProfileAccumulator(),
    playerId: 'p',
    sessionId: 's',
    firstRunIdx: 0,
    nextSeed: () => seed++,
    entitySize: 20,
    ...(enemies ? { enemies } : {}),
    ...(boss ? { boss } : {}),
  });
}

function kill(stack: ReturnType<typeof build>): void {
  stack.encounter.assaltante.takeDamage(1e9);
  stack.step(STEP);
}

const wisdomEvents = (log: readonly LoggedEvent[]) => log.filter((e) => e.type === 'encounter.enemy_wisdom');

describe('encounter.enemy_wisdom event', () => {
  it('is logged once per non-boss encounter, right after encounter.start, with enc_idx and a coherent tier', () => {
    const stack = build({ wisdom: { fixed: 0.4 } });
    stack.startSession(INFO, null);
    kill(stack);
    kill(stack);
    const log = stack.recorder.drain();
    const starts = log.filter((e) => e.type === 'encounter.start');
    const events = wisdomEvents(log);
    expect(starts.length).toBe(3);
    expect(events.length).toBe(starts.length);
    for (const start of starts) {
      const i = log.indexOf(start);
      const ev = log[i + 1];
      expect(ev.type).toBe('encounter.enemy_wisdom');
      expect(ev.enc_idx).toBe(start.enc_idx);
      expect(ev.run_idx).toBe(start.run_idx);
      expect(ev.room_idx).toBe(start.room_idx);
      expect(ev.w).toBe(0.4);
      expect(ev.tier).toBe(wisdomTier(0.4).id);
      expect(ev.tier).toBe('espertinho');
      expect(ev.enemy_type).toBe('assaltante');
    }
    expect(events.map((e) => e.enc_idx)).toEqual([0, 1, 0]); // the third encounter opens room 1
  });

  it('logs the exact float W read from the profile', () => {
    const stack = build({ wisdom: { source: 'profile' } });
    stack.startSession(INFO, null);
    for (let i = 0; i < 10; i++) runBot(stack, 600);
    const events = wisdomEvents(stack.recorder.drain());
    expect(events.length).toBeGreaterThan(1);
    expect(events[0].w).toBe(0);
    expect(events[0].tier).toBe('incompetente');
    for (const e of events) {
      expect(typeof e.w).toBe('number');
      expect(e.tier).toBe(wisdomTier(e.w as number).id);
    }
  }, 60_000);

  it('profile wisdom is 0 for every common encounter of the first run (author decision 2026-11-11)', () => {
    const stack = build({ wisdom: { source: 'profile' } });
    stack.startSession(INFO, null);
    for (let i = 0; i < 10; i++) runBot(stack, 600);
    const first = wisdomEvents(stack.recorder.drain()).filter((e) => e.run_idx === 0);
    expect(first.length).toBeGreaterThan(1);
    for (const e of first) expect(e.w).toBe(0);
  }, 60_000);

  it('is not logged without the wisdom option', () => {
    const stack = build();
    stack.startSession(INFO, null);
    kill(stack);
    kill(stack);
    expect(wisdomEvents(stack.recorder.drain())).toEqual([]);
  });

  it('is not logged for the boss encounter (the boss is not wisdom-tuned)', () => {
    const stack = build({ wisdom: { fixed: 0.9 } }, { afterEncounters: 2 });
    stack.startSession(INFO, null);
    kill(stack);
    kill(stack);
    expect(stack.director.inBossRoom).toBe(true);
    const log = stack.recorder.drain();
    const starts = log.filter((e) => e.type === 'encounter.start');
    expect(starts.length).toBe(3);
    expect(wisdomEvents(log).length).toBe(2);
    expect(log[log.length - 1].type).not.toBe('encounter.enemy_wisdom');
  });

  it('is ignored by the profile replay: the rebuilt profile is the same with or without it', () => {
    const stack = build({ wisdom: { source: 'profile' } });
    stack.startSession(INFO, null);
    for (let i = 0; i < 6; i++) runBot(stack, 600);
    const log = stack.recorder.drain();
    expect(wisdomEvents(log).length).toBeGreaterThan(0);
    const withEvent = rebuildProfileWithStats(log, 'p', { gameVersion: GAME_VERSION });
    const without = rebuildProfileWithStats(log.filter((e) => e.type !== 'encounter.enemy_wisdom'), 'p', { gameVersion: GAME_VERSION });
    expect(withEvent.skipped).toBe(0);
    expect(withEvent.excludedSessions).toBe(0);
    expect(withEvent.accumulator.snapshot('room.exit')).toEqual(without.accumulator.snapshot('room.exit'));
  }, 60_000);

  it('director exposes the W of the current encounter, null in the boss room and without the option', () => {
    const off = build();
    off.startSession(INFO, null);
    expect(off.director.enemyWisdom).toBeNull();
    const on = build({ wisdom: { fixed: 0.6 } }, { afterEncounters: 1 });
    on.startSession(INFO, null);
    expect(on.director.enemyWisdom).toBe(0.6);
    kill(on);
    expect(on.director.inBossRoom).toBe(true);
    expect(on.director.enemyWisdom).toBeNull();
  });
});

describe('enemyTypeOf', () => {
  it('defaults to assaltante and recognises the archer variant', () => {
    expect(enemyTypeOf({})).toBe('assaltante');
    expect(enemyTypeOf({ variant: undefined })).toBe('assaltante');
    expect(enemyTypeOf({ variant: 'assaltante' })).toBe('assaltante');
    expect(enemyTypeOf({ variant: 'arqueiro' })).toBe('arqueiro');
  });

  it('reads the controller variant', () => {
    const bus = new EventBus<GameEvents>();
    const enemy = new AssaltanteController(bus, new OpportunitySystem(bus), { x: 0, y: 0, width: 20, height: 20 });
    expect(enemyTypeOf(enemy)).toBe('assaltante');
    enemy.configureArcher({ wisdom: 0 });
    expect(enemyTypeOf(enemy)).toBe('arqueiro');
    enemy.clearArcher();
    expect(enemyTypeOf(enemy)).toBe('assaltante');
  });
});

describe('HUD enemy wisdom line', () => {
  it('reads "Inimigo: Incompetente" with an empty profile and climbs with W', () => {
    expect(enemyWisdomLine(computeWisdom(new ProfileAccumulator()))).toBe('Inimigo: Incompetente');
    expect(enemyWisdomLine(0.2)).toBe('Inimigo: Desatento');
    expect(enemyWisdomLine(0.6)).toBe('Inimigo: Astuto');
    expect(enemyWisdomLine(1)).toBe('Inimigo: Sábio');
  });

  it('is empty when wisdom is off or in the boss room (null)', () => {
    expect(enemyWisdomLine(null)).toBe('');
  });
});

describe('versions since 0.0.8', () => {
  it('bumps the game and config versions (0.0.8 for enemy wisdom, 0.0.9 for the predictive boss, 0.0.10 for run-1 boss, 0.0.11 for defense per weapon)', () => {
    expect(GAME_VERSION).toBe('0.0.11');
    expect(CONFIG_VERSION).toBe('0.0.11-c1');
  });

  it('session.start carries the wisdom tiers and the pressure config', () => {
    const p = sessionStartPayload('2026-11-08T00:00:00.000Z', true);
    expect(p.enemy_config).toEqual({
      wisdom_tiers: WISDOM_TIERS.map((t) => ({ id: t.id, min: t.min })),
      pressure: { ...PRESSURE_CONFIG },
      archer: {
        ...ARCHER,
        recovery_ms: ARCHER_RECOVERY_MS,
        progress_epsilon: ARCHER_PROGRESS_EPSILON,
        sidestep_band_px: ARCHER_SIDESTEP_BAND_PX,
      },
    });
  });

  it('session.start adds the archer spawn chance only when configured', () => {
    const p = sessionStartPayload('2026-11-08T00:00:00.000Z', true, 0.35);
    expect((p.enemy_config as { archer: { chance?: number } }).archer.chance).toBe(0.35);
    const q = sessionStartPayload('2026-11-08T00:00:00.000Z', true);
    expect('chance' in (q.enemy_config as { archer: object }).archer).toBe(false);
  });

  it('clamps a fixed wisdom to [0,1] and NaN to 0', () => {
    const w = (fixed: number) => {
      const stack = build({ wisdom: { fixed } });
      stack.startSession(INFO, null);
      return wisdomEvents(stack.recorder.drain())[0].w;
    };
    expect(w(2)).toBe(1);
    expect(w(-3)).toBe(0);
    expect(w(NaN)).toBe(0);
  });
});
