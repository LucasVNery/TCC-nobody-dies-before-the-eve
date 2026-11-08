// src/combat/archerEncounter.test.ts
// Task 7 (spec 2026-11-08 §6 / §8b-8, §8b-10): the archer's shot resolves through the dodge/block/hit flow of
// Encounter, logs its telemetry, and an archer encounter keeps distance, patience and punish out of the profile.
import { describe, it, expect, vi } from 'vitest';
import { Encounter } from './encounter';
import { primeElite } from './testing/eliteTestKit';
import { PLAYER_MAX_HP } from './movementDefs';
import { ARCHER } from './archerDefs';
import type { Vec2 } from './types';
import { metricsFromLog } from '../debug/analysis/metricsAggregator';
import { mk } from '../debug/analysis/testing/events';
import { isWellFormed } from '../debug/analysis/eventGuards';
import { archerCooldownMs } from './archerBehavior';

const SEED = 4242;
const STEP_MS = 16;
const BOX = 20;

type Logged = { type: string; payload: Record<string, unknown> };

const TRACKED = [
  'enemy.attack_start', 'opp.open', 'opp.close', 'player.defense', 'player.hurt', 'player.hit_unmitigated',
  'eprojectile.expire', 'player.action',
] as const;

function makeArcherEncounter(playerAt: Vec2 = { x: 400, y: 400 }, archerAt: Vec2 = { x: 640, y: 400 }) {
  const encounter = new Encounter(
    { x: playerAt.x, y: playerAt.y, width: BOX, height: BOX },
    { x: archerAt.x, y: archerAt.y, width: BOX, height: BOX },
  );
  encounter.assaltante.reseed(SEED);
  const log: Logged[] = [];
  for (const type of TRACKED) {
    encounter.bus.on(type, (p: unknown) => log.push({ type, payload: { ...(p as Record<string, unknown>) } }));
  }
  encounter.respawnEnemy(archerAt, 'source_interrupted', 'arqueiro', 0);
  return { encounter, log };
}

/** Steps until the archer fires (attack_start {kind:'shot'}); fails after 6 s. */
function runUntilShot(encounter: Encounter, log: Logged[]): void {
  const start = log.length;
  for (let t = 0; t < 6000; t += STEP_MS) {
    encounter.step(STEP_MS);
    if (log.slice(start).some((e) => e.type === 'enemy.attack_start' && e.payload.kind === 'shot')) return;
  }
  throw new Error('the archer never fired');
}

/** Moves the player so its box centre sits `k` px down the shot line (plus `side` px across it). */
function placeOnLine(encounter: Encounter, k: number, side = 0): void {
  const p = encounter.enemyProjectiles.active[0];
  const nx = -p.dir.y;
  const ny = p.dir.x;
  const cx = p.pos.x + p.dir.x * k + nx * side;
  const cy = p.pos.y + p.dir.y * k + ny * side;
  encounter.resetPlayer({ x: cx - BOX / 2, y: cy - BOX / 2 });
}

function runFor(encounter: Encounter, ms: number): void {
  for (let t = 0; t < ms; t += STEP_MS) encounter.step(STEP_MS);
}

const after = (log: Logged[], from: number) => log.slice(from);
const ofType = (log: Logged[], type: string) => log.filter((e) => e.type === type);

describe('archer shot: hit resolution', () => {
  it('a dash through the shot credits a dodge and the player is not hurt', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const mark = log.length;
    placeOnLine(encounter, 160);
    const dir = encounter.enemyProjectiles.active[0].dir;
    for (let t = 0; t < 2000 && encounter.enemyProjectiles.active.length > 0; t += STEP_MS) {
      const p = encounter.enemyProjectiles.active[0];
      const c = { x: encounter.player.position.x + BOX / 2, y: encounter.player.position.y + BOX / 2 };
      if (Math.hypot(p.pos.x - c.x, p.pos.y - c.y) < 40 && !encounter.player.isInvulnerable) {
        encounter.setPlayerMoveInput(-dir.x, -dir.y);
        encounter.player.tryDodge();
      }
      encounter.step(STEP_MS);
    }
    runFor(encounter, 1000);
    const evs = after(log, mark);
    expect(ofType(evs, 'player.defense').map((e) => e.payload.label)).toEqual(['dodge']);
    expect(ofType(evs, 'player.hurt')).toHaveLength(0);
    expect(encounter.player.hp).toBe(PLAYER_MAX_HP);
  });

  it('a raised guard records a block and the shot deals no HP damage (block absorbs it)', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const mark = log.length;
    placeOnLine(encounter, 120);
    encounter.player.startBlock();
    runFor(encounter, 1500);
    const evs = after(log, mark);
    expect(ofType(evs, 'player.defense').map((e) => e.payload.label)).toEqual(['block']);
    expect(ofType(evs, 'player.hurt')).toHaveLength(0);
    expect(encounter.player.hp).toBeGreaterThan(PLAYER_MAX_HP - ARCHER.shotDamage);
  });

  it('with no defense the shot hurts for 12 and nothing else is recorded for that window', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const mark = log.length;
    placeOnLine(encounter, 120);
    const record = vi.spyOn(encounter.profile, 'recordDefense');
    runFor(encounter, 1500);
    const evs = after(log, mark);
    expect(ofType(evs, 'player.hurt').map((e) => e.payload.dmg)).toEqual([12]);
    expect(ofType(evs, 'player.hit_unmitigated')).toHaveLength(1);
    expect(ofType(evs, 'player.defense')).toHaveLength(0);
    expect(record).not.toHaveBeenCalled();
    expect(encounter.player.hp).toBe(PLAYER_MAX_HP - 12);
  });

  it('a hit that lands after its window already expired still resolves once: hurt, no retreat', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const mark = log.length;
    placeOnLine(encounter, 330); // ~1.07 s of flight, past the 800 ms window cap
    runFor(encounter, 2000);
    const evs = after(log, mark);
    const closeIdx = evs.findIndex((e) => e.type === 'opp.close' && e.payload.type === 'dodge');
    const hurtIdx = evs.findIndex((e) => e.type === 'player.hurt');
    expect(closeIdx).toBeGreaterThanOrEqual(0);
    expect(hurtIdx).toBeGreaterThan(closeIdx);
    expect(ofType(evs, 'player.defense')).toHaveLength(0);
    expect(ofType(evs, 'player.hurt')).toHaveLength(1);
  });

  it('a player off the line: eprojectile.expire and a single retreat once the window has closed', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const mark = log.length;
    placeOnLine(encounter, 150, 80);
    runFor(encounter, 2000);
    const evs = after(log, mark);
    expect(ofType(evs, 'eprojectile.expire')).toHaveLength(1);
    expect(ofType(evs, 'player.defense').map((e) => e.payload.label)).toEqual(['retreat']);
    const closeIdx = evs.findIndex((e) => e.type === 'opp.close' && e.payload.type === 'dodge');
    const retreatIdx = evs.findIndex((e) => e.type === 'player.defense');
    expect(retreatIdx).toBeGreaterThan(closeIdx);
    expect(ofType(evs, 'player.hurt')).toHaveLength(0);
  });

  it('one hit records exactly one defense (block held through the whole flight)', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const mark = log.length;
    placeOnLine(encounter, 60);
    encounter.player.startBlock();
    const record = vi.spyOn(encounter.profile, 'recordDefense');
    runFor(encounter, 1500);
    expect(record).toHaveBeenCalledTimes(1);
    expect(ofType(after(log, mark), 'player.defense')).toHaveLength(1);
  });

  it('enemy.attack_start {kind:shot} comes right before the dodge window opens', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const i = log.findIndex((e) => e.type === 'enemy.attack_start' && e.payload.kind === 'shot');
    expect(log[i + 1].type).toBe('opp.open');
    expect(log[i + 1].payload.type).toBe('dodge');
    expect(log[i + 1].payload.src).toBe('arqueiro.shot');
  });

  it('respawnEnemy mid-flight drops the shot: it never hits later', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    placeOnLine(encounter, 120);
    encounter.respawnEnemy({ x: 1200, y: 900 }, 'source_interrupted', 'arqueiro', 0);
    expect(encounter.enemyProjectiles.active).toHaveLength(0);
    const mark = log.length;
    runFor(encounter, 600);
    expect(ofType(after(log, mark), 'player.hurt')).toHaveLength(0);
    expect(ofType(after(log, mark), 'player.defense')).toHaveLength(0);
  });

  it('configureBoss mid-flight drops the shot on the next step', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    placeOnLine(encounter, 200);
    encounter.assaltante.configureBoss({ maxHp: 300, advanceMult: 1, bodyScale: 1 });
    const mark = log.length;
    encounter.step(STEP_MS);
    expect(encounter.enemyProjectiles.active).toHaveLength(0);
    expect(ofType(after(log, mark), 'player.hurt')).toHaveLength(0);
  });
});

describe('archer shot: sidestep dodge credit', () => {
  /** Steps until the shot is within `gap` px of the player's centre, then dashes along `dashDir(shotDir)`. */
  function dashWhenClose(encounter: Encounter, gap: number, dashDir: (d: Vec2) => Vec2): void {
    for (let t = 0; t < 2000; t += STEP_MS) {
      const p = encounter.enemyProjectiles.active[0];
      if (!p) throw new Error('the shot is gone before the dash');
      const c = { x: encounter.player.position.x + BOX / 2, y: encounter.player.position.y + BOX / 2 };
      if (Math.hypot(p.pos.x - c.x, p.pos.y - c.y) < gap) {
        const d = dashDir(p.dir);
        encounter.setPlayerMoveInput(d.x, d.y);
        encounter.player.tryDodge();
        return;
      }
      encounter.step(STEP_MS);
    }
    throw new Error('the shot never came close');
  }

  it('a sideways dash that makes the shot miss is exactly one dodge: no retreat, no hurt', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const mark = log.length;
    placeOnLine(encounter, 160);
    dashWhenClose(encounter, 60, (d) => ({ x: -d.y, y: d.x }));
    runFor(encounter, 2500);
    const evs = after(log, mark);
    expect(ofType(evs, 'player.hurt')).toHaveLength(0);
    expect(ofType(evs, 'player.defense').map((e) => e.payload.label)).toEqual(['dodge']);
    expect(ofType(evs, 'eprojectile.expire')).toHaveLength(1); // the shot flew on and missed
  });

  it('once credited the shot is spent: a dash along its path that ends before impact never gets hurt', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const mark = log.length;
    placeOnLine(encounter, 100);
    dashWhenClose(encounter, 50, (d) => d); // away from the archer, the shot catches up after the i-frames
    runFor(encounter, 2500);
    const evs = after(log, mark);
    expect(ofType(evs, 'player.defense').map((e) => e.payload.label)).toEqual(['dodge']);
    expect(ofType(evs, 'player.hurt')).toHaveLength(0);
    expect(encounter.player.hp).toBe(PLAYER_MAX_HP);
  });

  it('walking out of the line (never invulnerable) still records the retreat after the shot expires', () => {
    const { encounter, log } = makeArcherEncounter();
    runUntilShot(encounter, log);
    const mark = log.length;
    placeOnLine(encounter, 160);
    const d = encounter.enemyProjectiles.active[0].dir;
    encounter.setPlayerMoveInput(-d.y, d.x);
    runFor(encounter, 2500);
    const evs = after(log, mark);
    expect(ofType(evs, 'player.hurt')).toHaveLength(0);
    expect(ofType(evs, 'player.defense').map((e) => e.payload.label)).toEqual(['retreat']);
    const expireIdx = evs.findIndex((e) => e.type === 'eprojectile.expire');
    const retreatIdx = evs.findIndex((e) => e.type === 'player.defense');
    expect(retreatIdx).toBeGreaterThan(expireIdx);
  });
});

describe('archer shot overlap guard', () => {
  it('even at W = 1 the cooldown outlasts a full-range flight, so two shots are never in the air together', () => {
    expect(archerCooldownMs(1)).toBeGreaterThan((ARCHER.shotRange / ARCHER.shotSpeed) * 1000);
  });
});

describe('archer encounter: clean profile', () => {
  const SKILLS = ['distance', 'patience', 'punish'] as const;

  function profileRun(variant: 'arqueiro' | 'assaltante') {
    const encounter = new Encounter(
      { x: 400, y: 400, width: BOX, height: BOX },
      { x: 460, y: 400, width: BOX, height: BOX },
    );
    encounter.assaltante.reseed(SEED);
    encounter.respawnEnemy({ x: 460, y: 400 }, 'source_interrupted', variant, 0);
    if (variant === 'assaltante') primeElite(encounter.assaltante);
    encounter.profile.applyRoomBoundary();
    const before = Object.fromEntries(SKILLS.map((s) => [s, encounter.profile.sampleSize(s, 'trait')]));
    for (let t = 0; t < 20000; t += STEP_MS) {
      if (t % 1000 === 0) encounter.player.tryAction('sword_shield.light');
      encounter.step(STEP_MS);
    }
    encounter.profile.applyRoomBoundary();
    const afterS = Object.fromEntries(SKILLS.map((s) => [s, encounter.profile.sampleSize(s, 'trait')]));
    return { before, after: afterS };
  }

  it('an archer encounter does not change distance, patience or punish', () => {
    const { before, after: a } = profileRun('arqueiro');
    expect(a).toEqual(before);
  });

  it('the Assaltante still feeds distance and patience', () => {
    const { before, after: a } = profileRun('assaltante');
    expect(a.distance).toBeGreaterThan(before.distance);
    expect(a.patience).toBeGreaterThan(before.patience);
  });
});

describe('respawnEnemy variants', () => {
  function trace(respawn: (e: Encounter) => void): string[] {
    const encounter = new Encounter(
      { x: 400, y: 400, width: BOX, height: BOX },
      { x: 500, y: 400, width: BOX, height: BOX },
    );
    encounter.assaltante.reseed(SEED);
    const out: string[] = [];
    for (const type of TRACKED) encounter.bus.on(type, (p: unknown) => out.push(`${type} ${JSON.stringify(p)}`));
    respawn(encounter);
    for (let t = 0; t < 8000; t += STEP_MS) {
      encounter.step(STEP_MS);
      out.push(`${encounter.assaltante.position.x},${encounter.assaltante.position.y},${encounter.player.hp}`);
    }
    return out;
  }

  it('respawnEnemy without a variant is the old respawn (Assaltante kept, same trace as an explicit assaltante)', () => {
    const plain = trace((e) => e.respawnEnemy({ x: 520, y: 400 }, 'source_interrupted'));
    const explicit = trace((e) => e.respawnEnemy({ x: 520, y: 400 }, 'source_interrupted', 'assaltante'));
    expect(explicit).toEqual(plain);
  });

  it('respawnEnemy without a variant keeps the archer; with assaltante it goes back to melee', () => {
    const { encounter } = makeArcherEncounter();
    encounter.respawnEnemy({ x: 600, y: 400 }, 'source_interrupted');
    expect(encounter.assaltante.variant).toBe('arqueiro');
    expect(encounter.assaltante.position).toEqual({ x: 600, y: 400 });
    encounter.respawnEnemy({ x: 700, y: 400 }, 'source_interrupted', 'assaltante');
    expect(encounter.assaltante.variant).toBe('assaltante');
    expect(encounter.assaltante.position).toEqual({ x: 700, y: 400 });
  });

  it('respawnEnemy with arqueiro sets the wisdom and the archer HP at the given position', () => {
    const encounter = new Encounter(
      { x: 400, y: 400, width: BOX, height: BOX },
      { x: 500, y: 400, width: BOX, height: BOX },
    );
    encounter.respawnEnemy({ x: 650, y: 420 }, 'source_interrupted', 'arqueiro', 0.6);
    expect(encounter.assaltante.variant).toBe('arqueiro');
    expect(encounter.assaltante.wisdom).toBe(0.6);
    expect(encounter.assaltante.hp).toBe(ARCHER.maxHp);
    expect(encounter.assaltante.position).toEqual({ x: 650, y: 420 });
  });
});

describe('shot in the analysis layer', () => {
  const atk = (t: number, kind?: string) => mk('enemy.attack_start', t, kind === undefined ? {} : { kind });

  it('an old log without shot reads and aggregates exactly as before', () => {
    const w = metricsFromLog([atk(1), atk(2, 'swing'), atk(3, 'lunge')]).windows.history.enemyAttacks;
    const p = [2 / 3, 1 / 3];
    const h = -p.reduce((a, x) => a + x * Math.log(x), 0);
    expect(w.count).toBe(3);
    expect(w.byKind.counts).toEqual({ swing: 2, lunge: 1 });
    expect(w.byKind.entropy).toBeCloseTo(h / Math.log(4), 9);
  });

  it('a shot is counted (kept apart in byKind) but does not change the attack-kind entropy', () => {
    const base = [atk(1, 'swing'), atk(2, 'swing'), atk(3, 'lunge')];
    const without = metricsFromLog(base).windows.history.enemyAttacks;
    const withShot = metricsFromLog([...base, atk(4, 'shot'), atk(5, 'shot')]).windows.history.enemyAttacks;
    expect(withShot.count).toBe(5);
    expect(withShot.byKind.counts).toEqual({ swing: 2, lunge: 1, shot: 2 });
    expect(withShot.byKind.entropy).toBe(without.byKind.entropy);
    // only shots: still no kind entropy
    expect(metricsFromLog([atk(1, 'shot'), atk(2, 'swing')]).windows.history.enemyAttacks.byKind.entropy).toBeNull();
  });

  it('eprojectile.expire is well formed with an id and malformed without', () => {
    expect(isWellFormed(mk('eprojectile.expire', 0, { id: 1 }))).toBe(true);
    expect(isWellFormed(mk('eprojectile.expire', 0, {}))).toBe(false);
  });
});
