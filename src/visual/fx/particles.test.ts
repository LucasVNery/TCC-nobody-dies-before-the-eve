import { describe, expect, it } from 'vitest';
import { ParticlePool, type LiveParticle, type ParticleSpec } from './particles';

const SPEC: ParticleSpec = {
  count: 100, speed: [50, 150], lifeMs: [200, 400], size: [2, 4], color: 0xffffff, spreadRad: Math.PI, gravity: 0, drag: 0,
};

/** Small deterministic generator (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const live = (pool: ParticlePool): LiveParticle[] => {
  const out: LiveParticle[] = [];
  pool.forEachLive((p) => out.push({ ...p }));
  return out;
};

describe('ParticlePool', () => {
  it('never holds more particles than its capacity', () => {
    const pool = new ParticlePool(400, seeded(1));
    for (let i = 0; i < 10; i++) pool.burst(SPEC, 0, 0, 0, 0);
    expect(pool.liveCount).toBe(400);
    expect(live(pool)).toHaveLength(400);
  });

  it('drops every particle once the longest life has passed', () => {
    const pool = new ParticlePool(400, seeded(2));
    pool.burst(SPEC, 0, 0, 0, 1000);
    pool.update(1100);
    expect(pool.liveCount).toBe(100);
    pool.update(1401);
    expect(pool.liveCount).toBe(0);
    expect(live(pool)).toEqual([]);
  });

  it('fades alpha from 1 to 0 and never below', () => {
    const pool = new ParticlePool(10, seeded(3));
    pool.burst({ ...SPEC, count: 1, lifeMs: [200, 200] }, 0, 0, 0, 0);
    pool.update(0);
    expect(live(pool)[0].alpha).toBeCloseTo(1, 5);
    pool.update(100);
    expect(live(pool)[0].alpha).toBeCloseTo(0.5, 5);
    pool.update(199);
    const a = live(pool)[0].alpha;
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(0.05);
  });

  it('is deterministic for a seeded generator', () => {
    const run = () => {
      const pool = new ParticlePool(50, seeded(42));
      pool.burst({ ...SPEC, count: 20, gravity: 300, drag: 2 }, 10, 20, 1, 0);
      pool.update(120);
      return live(pool);
    };
    expect(run()).toEqual(run());
  });

  it('moves particles away from the origin inside the spread, with gravity pulling down', () => {
    const pool = new ParticlePool(50, seeded(5));
    pool.burst({ ...SPEC, count: 20, spreadRad: 0.2, gravity: 0 }, 100, 100, 0, 0);
    pool.update(100);
    for (const p of live(pool)) {
      expect(p.x).toBeGreaterThan(100);
      expect(Math.abs(p.y - 100)).toBeLessThan(p.x - 100);
    }
    const falling = new ParticlePool(5, seeded(6));
    falling.burst({ ...SPEC, count: 1, speed: [0, 0], gravity: 1000, lifeMs: [1000, 1000] }, 0, 0, 0, 0);
    falling.update(500);
    expect(live(falling)[0].y).toBeGreaterThan(50);
  });

  it('creates nothing for an empty burst', () => {
    const pool = new ParticlePool(10, seeded(7));
    pool.burst({ ...SPEC, count: 0 }, 0, 0, 0, 0);
    expect(pool.liveCount).toBe(0);
  });
});
