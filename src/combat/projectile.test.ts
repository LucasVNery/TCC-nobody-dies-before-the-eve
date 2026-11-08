// src/combat/projectile.test.ts
import { describe, it, expect } from 'vitest';
import { ProjectileSystem } from './projectile';
import { PROJECTILE } from './movementDefs';

const FAR = { x: 5000, y: 5000, width: 20, height: 20 };
const launch = { origin: { x: 0, y: 10 }, dir: { x: 1, y: 0 }, actionId: 'bow.shot' };
const TICK = 1000 / 60;

describe('ProjectileSystem', () => {
  it('travels 500 u/s (8.33 u per tick)', () => {
    const sys = new ProjectileSystem();
    sys.spawn(launch);
    sys.step(TICK, FAR);
    expect(sys.active[0].pos.x).toBeCloseTo(500 / 60, 6);
    expect(sys.active[0].travelled).toBeCloseTo(500 / 60, 6);
  });

  it('expires on accumulating 260 u and then is gone', () => {
    const sys = new ProjectileSystem();
    const id = sys.spawn(launch);
    let expired: number[] = [];
    let ticks = 0;
    while (sys.active.length > 0 && ticks < 100) {
      expired = sys.step(TICK, FAR).expired;
      ticks++;
    }
    expect(expired).toEqual([id]);
    expect(ticks).toBe(32); // 260 / 8.33 = 31.2
    expect(sys.active).toHaveLength(0);
    expect(PROJECTILE.range).toBe(260);
  });

  it('hits once and disappears', () => {
    const sys = new ProjectileSystem();
    const id = sys.spawn(launch);
    const target = { x: 100, y: 0, width: 20, height: 20 };
    const hits: number[] = [];
    for (let i = 0; i < 40; i++) hits.push(...sys.step(TICK, target).hits);
    expect(hits).toEqual([id]);
    expect(sys.active).toHaveLength(0);
  });

  it('does not hit a target off the line', () => {
    const sys = new ProjectileSystem();
    sys.spawn(launch);
    const target = { x: 100, y: 100, width: 20, height: 20 };
    let hit = false;
    for (let i = 0; i < 40; i++) hit = hit || sys.step(TICK, target).hits.length > 0;
    expect(hit).toBe(false);
  });

  it('does not tunnel through a thin target even with one huge step', () => {
    const sys = new ProjectileSystem();
    const id = sys.spawn(launch);
    // a 400 ms step = 200 u in one go, jumping straight over a 1 u wide box
    expect(sys.step(400, { x: 100, y: 0, width: 1, height: 20 }).hits).toEqual([id]);
  });

  it('clear() removes every projectile', () => {
    const sys = new ProjectileSystem();
    sys.spawn(launch);
    sys.spawn(launch);
    sys.clear();
    expect(sys.active).toHaveLength(0);
  });

  it('a launch without the new fields keeps the bow trajectory and reports no per-shot damage', () => {
    const sys = new ProjectileSystem();
    const id = sys.spawn(launch);
    const target = { x: 100, y: 0, width: 20, height: 20 };
    let hitDamage = new Map<number, number | undefined>();
    for (let i = 0; i < 40 && hitDamage.size === 0; i++) hitDamage = sys.step(TICK, target).hitDamage;
    expect([...hitDamage.keys()]).toEqual([id]);
    expect(hitDamage.get(id)).toBeUndefined();
    const sys2 = new ProjectileSystem();
    sys2.spawn({ ...launch, speed: PROJECTILE.speed, range: PROJECTILE.range, radius: PROJECTILE.radius });
    const sys1 = new ProjectileSystem();
    sys1.spawn(launch);
    for (let i = 0; i < 10; i++) {
      sys1.step(TICK, FAR);
      sys2.step(TICK, FAR);
    }
    expect(sys2.active[0].pos).toEqual(sys1.active[0].pos);
  });

  it('with speed 300 it travels 3 px per 10 ms', () => {
    const sys = new ProjectileSystem();
    sys.spawn({ ...launch, speed: 300 });
    sys.step(10, FAR);
    expect(sys.active[0].pos.x).toBeCloseTo(3, 9);
    sys.step(10, FAR);
    expect(sys.active[0].travelled).toBeCloseTo(6, 9);
  });

  it('uses the launch range and radius when given', () => {
    const sys = new ProjectileSystem();
    const id = sys.spawn({ ...launch, speed: 300, range: 400 });
    let ticks = 0;
    let expired: number[] = [];
    while (sys.active.length > 0 && ticks < 1000) {
      expired = sys.step(10, FAR).expired;
      ticks++;
    }
    expect(expired).toEqual([id]);
    expect(ticks).toBe(134); // 400 / 3 = 133.3
    // radius 0: a target 5 px off the line is missed; the default radius 8 would hit it
    const thin = new ProjectileSystem();
    thin.spawn({ ...launch, radius: 0 });
    const off = { x: 100, y: 15, width: 20, height: 20 };
    let hit = false;
    for (let i = 0; i < 40; i++) hit = hit || thin.step(TICK, off).hits.length > 0;
    expect(hit).toBe(false);
    const wide = new ProjectileSystem();
    wide.spawn(launch);
    hit = false;
    for (let i = 0; i < 40; i++) hit = hit || wide.step(TICK, off).hits.length > 0;
    expect(hit).toBe(true);
  });

  it('hitDamage reports the damage of the shot that hit', () => {
    const sys = new ProjectileSystem();
    const a = sys.spawn({ ...launch, speed: 300, damage: 12 });
    const target = { x: 30, y: 0, width: 20, height: 20 };
    const r = sys.step(200, target);
    expect(r.hits).toEqual([a]);
    expect(r.hitDamage.get(a)).toBe(12);
  });
});
