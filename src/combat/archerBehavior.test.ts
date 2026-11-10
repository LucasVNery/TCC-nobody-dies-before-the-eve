// src/combat/archerBehavior.test.ts
import { describe, it, expect } from 'vitest';
import { EventBus } from '../core/eventBus';
import type { GameEvents } from '../core/events';
import { OpportunitySystem } from '../opportunity/opportunitySystem';
import { AssaltanteController } from './assaltanteController';
import { ARCHER } from './archerDefs';
import { archerMove, archerCooldownMs, archerShotSpeed, aimShot, shotWindowMs, canShoot } from './archerBehavior';
import { ARENA_BOUNDS, ASSALTANTE_CHASE_SPEED, ASSALTANTE_MAX_HP, DASH_DISTANCE, PROJECTILE } from './movementDefs';
import { DODGE } from './actionDefs';
import type { Vec2 } from './types';

/** 10 ms steps keep the phase sums exact (600 ms telegraph = 60 steps). */
const STEP = 10;

function makeArcher(x = 500, y = 600, wisdom = 0) {
  const bus = new EventBus<GameEvents>();
  const opp = new OpportunitySystem(bus);
  const enemy = new AssaltanteController(bus, opp, { x, y, width: 20, height: 20 });
  enemy.configureArcher({ wisdom });
  const log: { type: string; payload: unknown }[] = [];
  bus.on('enemy.attack_start', (p) => log.push({ type: 'enemy.attack_start', payload: p }));
  bus.on('opp.open', (p) => log.push({ type: 'opp.open', payload: p }));
  bus.on('opp.close', (p) => log.push({ type: 'opp.close', payload: p }));
  return { bus, opp, enemy, log };
}

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Steps until takeShot() returns a shot (or `maxMs` runs out); the player may move via `player(t)`. */
function stepUntilShot(enemy: AssaltanteController, player: (t: number) => Vec2, maxMs: number) {
  for (let t = 0; t < maxMs; t += STEP) {
    enemy.step(STEP, player(t));
    const shot = enemy.takeShot();
    if (shot) return { shot, t };
  }
  return null;
}

describe('archerBehavior — pure decisions', () => {
  it('retreats from a player 150 px away at 150 px/s', () => {
    const m = archerMove({ x: 150, y: 0 }, 1, { x: 1, y: 0 });
    expect(m.mode).toBe('retreat');
    expect(m.speed).toBe(ARCHER.retreatSpeed);
    expect(m.dir.x).toBeCloseTo(-1, 9);
    expect(m.dir.y).toBeCloseTo(0, 9);
  });

  it('strafes sideways at 60 px/s when the player is 270 px away', () => {
    const m = archerMove({ x: 270, y: 0 }, 1, { x: 1, y: 0 });
    expect(m.mode).toBe('strafe');
    expect(m.speed).toBe(ARCHER.strafeSpeed);
    expect(Math.abs(m.dir.x)).toBeCloseTo(0, 9);
    expect(Math.abs(m.dir.y)).toBeCloseTo(1, 9);
    const other = archerMove({ x: 270, y: 0 }, -1, { x: 1, y: 0 });
    expect(other.dir.y).toBeCloseTo(-m.dir.y, 9);
  });

  it('approaches a player 500 px away at 150 px/s', () => {
    const m = archerMove({ x: 0, y: 500 }, 1, { x: 1, y: 0 });
    expect(m.mode).toBe('approach');
    expect(m.speed).toBe(ARCHER.retreatSpeed);
    expect(m.dir.y).toBeCloseTo(1, 9);
  });

  it('a player on the same spot (distance 0) gives a finite unit direction, never NaN', () => {
    const m = archerMove({ x: 0, y: 0 }, 1, { x: 0, y: 0 });
    expect(Number.isFinite(m.dir.x) && Number.isFinite(m.dir.y)).toBe(true);
    expect(Math.hypot(m.dir.x, m.dir.y)).toBeCloseTo(1, 9);
    const a = aimShot({ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 0, y: 0 }, 1, { x: 0, y: 0 });
    expect(Number.isFinite(a.dir.x) && Number.isFinite(a.dir.y) && Number.isFinite(a.flightMs)).toBe(true);
    expect(Math.hypot(a.dir.x, a.dir.y)).toBeCloseTo(1, 9);
    expect(shotWindowMs(a.flightMs)).toBe(ARCHER.dodgeWindowMinMs);
  });

  it('cooldown is 1800 ms at W=0 and 25% shorter at W=1', () => {
    expect(archerCooldownMs(0)).toBe(1800);
    expect(archerCooldownMs(1)).toBeCloseTo(1350, 9);
    expect(archerCooldownMs(0.5)).toBeCloseTo(1575, 9);
    expect(archerCooldownMs(5)).toBeCloseTo(1350, 9); // clamped
    expect(archerCooldownMs(Number.NaN)).toBe(1800);
  });

  it('shot speed is 300 px/s at W=0 and rises linearly to the 600 px/s ceiling at W=1', () => {
    expect(archerShotSpeed(0)).toBe(300);
    expect(archerShotSpeed(0.5)).toBeCloseTo(450, 9);
    expect(archerShotSpeed(1)).toBeCloseTo(600, 9);
    expect(archerShotSpeed(5)).toBeCloseTo(600, 9); // clamped: never above the ceiling
    expect(archerShotSpeed(-1)).toBe(300);
    expect(archerShotSpeed(Number.NaN)).toBe(300);
  });

  it('a faster shot shortens the flight time to the aim point', () => {
    const slow = aimShot({ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 0, y: 0 }, 0, { x: 1, y: 0 });
    const fast = aimShot({ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 0, y: 0 }, 1, { x: 1, y: 0 });
    expect(slow.flightMs).toBeCloseTo(1000, 6);
    expect(fast.flightMs).toBeCloseTo(500, 6);
  });

  it('W=0 aims at the current position, W=1 leads the moving target', () => {
    const origin = { x: 0, y: 0 };
    const target = { x: 270, y: 0 };
    const vel = { x: 0, y: 175 };
    const plain = aimShot(origin, target, vel, 0, { x: 1, y: 0 });
    expect(plain.dir).toEqual({ x: 1, y: 0 });
    expect(plain.flightMs).toBeCloseTo(900, 9);
    const lead = aimShot(origin, target, vel, 1, { x: 1, y: 0 });
    // at W=1 the shot flies at 600 px/s: lead time 270/600 = 0.45 s, aim point = target + vel · 0.45 s = (270, 78.75)
    expect(lead.dir.y).toBeGreaterThan(0.25);
    expect(lead.dir.y / lead.dir.x).toBeCloseTo(78.75 / 270, 6);
  });

  it('dodge window is the flight time clamped to 350..800 ms', () => {
    expect(shotWindowMs(0)).toBe(350);
    expect(shotWindowMs(500)).toBe(500);
    expect(shotWindowMs(1333)).toBe(800);
  });

  it('shoots only when ready and in range; a close player is fled unless cornered', () => {
    expect(canShoot({ cooldownMs: 0, distance: 270, cornered: false })).toBe(true);
    expect(canShoot({ cooldownMs: 1, distance: 270, cornered: false })).toBe(false);
    expect(canShoot({ cooldownMs: 0, distance: 401, cornered: false })).toBe(false);
    expect(canShoot({ cooldownMs: 0, distance: 60, cornered: false })).toBe(false);
    expect(canShoot({ cooldownMs: 0, distance: 60, cornered: true })).toBe(true);
  });

  it('the shot is slower than the player bow and than the dash', () => {
    expect(ARCHER.shotSpeed).toBe(300);
    expect(ARCHER.shotSpeed).toBeLessThan(PROJECTILE.speed);
    expect(ARCHER.shotSpeed).toBeLessThan(DASH_DISTANCE / (DODGE.durationMs / 1000));
    expect(ARCHER.retreatSpeed).toBe(ASSALTANTE_CHASE_SPEED);
  });
});

describe('AssaltanteController — archer variant', () => {
  it('defaults to the assaltante, which never shoots', () => {
    const bus = new EventBus<GameEvents>();
    const enemy = new AssaltanteController(bus, new OpportunitySystem(bus), { x: 500, y: 600, width: 20, height: 20 });
    expect(enemy.variant).toBe('assaltante');
    for (let i = 0; i < 300; i++) {
      enemy.step(STEP, { x: 770, y: 600 });
      expect(enemy.takeShot()).toBeNull();
      expect(enemy.shotTelegraph).toBeNull();
    }
  });

  it('configureArcher: variant arqueiro, 80 hp, idle', () => {
    const { enemy } = makeArcher();
    expect(enemy.variant).toBe('arqueiro');
    expect(enemy.hp).toBe(ARCHER.maxHp);
    expect(enemy.maxHp).toBe(ARCHER.maxHp);
    expect(enemy.state).toBe('idle');
  });

  it('backs away from a player 150 px away, at the retreat speed', () => {
    const { enemy } = makeArcher(500, 600);
    const player = { x: 350, y: 600 };
    for (let i = 0; i < 30; i++) enemy.step(STEP, player); // 0.3 s: still short of the 220 px band
    expect(dist(enemy.position, player)).toBeCloseTo(150 + ARCHER.retreatSpeed * 0.3, 6);
  });

  it('strafes sideways around a player 270 px away', () => {
    const { enemy } = makeArcher(500, 600);
    const player = { x: 230, y: 600 };
    for (let i = 0; i < 50; i++) enemy.step(STEP, player); // 0.5 s, before the first shot
    expect(Math.abs(enemy.position.y - 600)).toBeGreaterThan(25);
    expect(dist(enemy.position, player)).toBeGreaterThanOrEqual(270);
    expect(dist(enemy.position, player)).toBeLessThan(ARCHER.preferredMax);
  });

  it('closes in on a player 500 px away', () => {
    const { enemy } = makeArcher(500, 600);
    const player = { x: 0, y: 600 };
    for (let i = 0; i < 50; i++) enemy.step(STEP, player);
    expect(dist(enemy.position, player)).toBeCloseTo(500 - ARCHER.retreatSpeed * 0.5, 6);
  });

  it('telegraphs 600 ms (no hitbox, no landing, no melee telegraph) before takeShot()', () => {
    const { enemy } = makeArcher(500, 600);
    const player = { x: 230, y: 600 };
    let start = -1;
    let fired = -1;
    for (let i = 0; i < 400 && fired < 0; i++) {
      enemy.step(STEP, player);
      if (enemy.state === 'attacking') {
        if (start < 0) start = i;
        expect(enemy.attackHitbox()).toBeNull();
        expect(enemy.strikeLanding()).toBe(false);
        expect(enemy.telegraph).toBeNull();
        expect(enemy.attackKind).toBeNull();
        expect(enemy.isCommitted).toBe(false);
        const tele = enemy.shotTelegraph;
        expect(tele).not.toBeNull();
        expect(tele!.progress).toBeCloseTo(((i - start + 1) * STEP) / ARCHER.telegraphMs, 9);
      }
      const shot = enemy.takeShot();
      if (shot) {
        fired = i;
        expect(enemy.takeShot()).toBeNull(); // once per shot
        expect(shot.speed).toBe(ARCHER.shotSpeed);
        expect(shot.damage).toBe(ARCHER.shotDamage);
        expect(shot.range).toBe(ARCHER.shotRange);
        expect(shot.origin).toEqual({ x: enemy.position.x + 10, y: enemy.position.y + 10 });
        expect(Math.hypot(shot.dir.x, shot.dir.y)).toBeCloseTo(1, 9);
      } else if (start < 0 || fired < 0) {
        expect(shot).toBeNull();
      }
    }
    expect(start).toBeGreaterThanOrEqual(0);
    expect((fired - start + 1) * STEP).toBe(ARCHER.telegraphMs);
    expect(enemy.state).toBe('recovering');
    expect(enemy.shotTelegraph).toBeNull();
  });

  it('emits attack_start {kind:shot} then opens one dodge window of 350..800 ms; never a punish window', () => {
    const { enemy, log } = makeArcher(500, 600);
    const player = { x: 230, y: 600 };
    let shots = 0;
    for (let i = 0; i < 1000; i++) {
      enemy.step(STEP, player);
      if (enemy.takeShot()) shots++;
    }
    expect(shots).toBeGreaterThanOrEqual(4);
    const starts = log.filter((e) => e.type === 'enemy.attack_start');
    const opens = log.filter((e) => e.type === 'opp.open') as { type: string; payload: GameEvents['opp.open'] }[];
    expect(starts).toHaveLength(shots);
    expect(opens).toHaveLength(shots);
    for (const s of starts) expect(s.payload).toEqual({ kind: 'shot' });
    for (const o of opens) {
      expect(o.payload.type).toBe('dodge');
      expect(o.payload.src).toBe('arqueiro.shot');
      expect(o.payload.window_ms).toBeGreaterThanOrEqual(ARCHER.dodgeWindowMinMs);
      expect(o.payload.window_ms).toBeLessThanOrEqual(ARCHER.dodgeWindowMaxMs);
    }
    // each attack_start comes right before its window
    log.forEach((e, i) => {
      if (e.type === 'enemy.attack_start') expect(log[i + 1].type).toBe('opp.open');
    });
  });

  it('W=1 shoots every 1350 ms, W=0 every 1800 ms', () => {
    const fireTimes = (w: number): number[] => {
      const { enemy } = makeArcher(500, 600, w);
      const times: number[] = [];
      for (let i = 0; i < 800; i++) {
        enemy.step(STEP, { x: 230, y: 600 });
        if (enemy.takeShot()) times.push(i * STEP);
      }
      return times;
    };
    const w0 = fireTimes(0);
    const w1 = fireTimes(1);
    expect(w0.length).toBeGreaterThanOrEqual(3);
    expect(w1.length).toBeGreaterThan(w0.length);
    for (let i = 1; i < w0.length; i++) expect(w0[i] - w0[i - 1]).toBe(1800);
    for (let i = 1; i < w1.length; i++) expect(w1[i] - w1[i - 1]).toBe(1350);
  });

  it('W=0 aims at where the player is, W=1 aims ahead of the moving player', () => {
    const moving = (t: number): Vec2 => ({ x: 230, y: 500 + (175 * t) / 1000 });
    const a0 = makeArcher(500, 600, 0).enemy;
    const r0 = stepUntilShot(a0, moving, 5000)!;
    const p0 = moving(r0.t);
    const anchor0 = a0.position;
    const want = Math.atan2(p0.y - anchor0.y, p0.x - anchor0.x);
    expect(Math.atan2(r0.shot.dir.y, r0.shot.dir.x)).toBeCloseTo(want, 9);

    const a1 = makeArcher(500, 600, 1).enemy;
    const r1 = stepUntilShot(a1, moving, 5000)!;
    const p1 = moving(r1.t);
    const anchor1 = a1.position;
    const atPlayer = Math.atan2(p1.y - anchor1.y, p1.x - anchor1.x);
    const aimed = Math.atan2(r1.shot.dir.y, r1.shot.dir.x);
    // the player moves +y and the archer is to its right (+x): leading turns the aim toward +y, i.e. a
    // smaller angle when looking toward -x (angles near ±π); compare through the cross product instead
    const cross = (p1.x - anchor1.x) * r1.shot.dir.y - (p1.y - anchor1.y) * r1.shot.dir.x;
    expect(Math.abs(aimed - atPlayer)).toBeGreaterThan(0.05);
    expect(cross).toBeLessThan(0); // rotated toward the player's direction of motion
  });

  it('cornered in a corner with the player close, it stays put and shoots on the next cooldown', () => {
    const { enemy } = makeArcher(ARENA_BOUNDS.x, ARENA_BOUNDS.y);
    const player = { x: ARENA_BOUNDS.x + 40, y: ARENA_BOUNDS.y + 40 }; // ≈ 57 px, < retreatBelow
    const r = stepUntilShot(enemy, () => player, 2000 + ARCHER.telegraphMs + 100);
    expect(r).not.toBeNull();
    expect(enemy.position).toEqual({ x: ARENA_BOUNDS.x, y: ARENA_BOUNDS.y });
    // and it keeps shooting, it never hangs
    const again = stepUntilShot(enemy, () => player, ARCHER.cooldownMs + 100);
    expect(again).not.toBeNull();
  });

  it('a player kept within 100 px in the open is fled, not shot', () => {
    const { enemy } = makeArcher(800, 600);
    let shots = 0;
    for (let i = 0; i < 300; i++) {
      const e = enemy.position;
      enemy.step(STEP, { x: e.x - 60, y: e.y });
      if (enemy.takeShot()) shots++;
    }
    expect(shots).toBe(0);
    expect(enemy.position.x).toBeGreaterThan(800);
  });

  it('a player on the same spot never produces NaN', () => {
    const { enemy } = makeArcher(800, 600);
    for (let i = 0; i < 600; i++) {
      enemy.step(STEP, enemy.position);
      const p = enemy.position;
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      const shot = enemy.takeShot();
      if (shot) expect(Number.isFinite(shot.dir.x) && Number.isFinite(shot.dir.y)).toBe(true);
    }
  });

  it('msUntilThreatens is null for the archer', () => {
    const { enemy } = makeArcher(500, 600);
    const target = { x: 230, y: 600, width: 20, height: 20 };
    for (let i = 0; i < 400; i++) {
      enemy.step(STEP, { x: 230, y: 600 });
      enemy.takeShot();
      expect(enemy.msUntilThreatens(target, 5000)).toBeNull();
    }
  });

  it('respawn keeps the variant; clearArcher goes back to the assaltante', () => {
    const { enemy } = makeArcher();
    enemy.takeDamage(50);
    enemy.respawn({ x: 100, y: 100 }, 'source_interrupted');
    expect(enemy.variant).toBe('arqueiro');
    expect(enemy.hp).toBe(ARCHER.maxHp);
    enemy.clearArcher();
    expect(enemy.variant).toBe('assaltante');
    expect(enemy.hp).toBe(ASSALTANTE_MAX_HP);
    expect(enemy.maxHp).toBe(ASSALTANTE_MAX_HP);
    expect(enemy.state).toBe('idle');
  });

  it('respawn closes the in-flight shot window as source_interrupted', () => {
    const { enemy, log } = makeArcher(500, 600);
    const r = stepUntilShot(enemy, () => ({ x: 230, y: 600 }), 5000);
    expect(r).not.toBeNull();
    enemy.respawn({ x: 500, y: 600 }, 'source_interrupted');
    const closes = log.filter((e) => e.type === 'opp.close');
    expect(closes).toHaveLength(1);
    expect(closes[0].payload).toMatchObject({ outcome: 'invalid', reason: 'source_interrupted' });
  });

  it('a dodge through the shot resolves its window as taken', () => {
    const { enemy, log } = makeArcher(500, 600);
    stepUntilShot(enemy, () => ({ x: 230, y: 600 }), 5000);
    enemy.onPlayerDodgeSuccess();
    const closes = log.filter((e) => e.type === 'opp.close');
    expect(closes).toHaveLength(1);
    expect(closes[0].payload).toMatchObject({ type: 'dodge', outcome: 'taken' });
  });

  it('configureBoss turns an archer back into the assaltante body', () => {
    const { enemy } = makeArcher();
    enemy.configureBoss({ maxHp: 400, advanceMult: 1, bodyScale: 1 });
    expect(enemy.variant).toBe('assaltante');
    expect(enemy.hp).toBe(400);
  });
});
