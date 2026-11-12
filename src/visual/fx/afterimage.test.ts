import { describe, expect, it } from 'vitest';
import { AfterimageTrail } from './afterimage';

describe('AfterimageTrail', () => {
  it('has no ghost without a dash', () => {
    const t = new AfterimageTrail<number>();
    for (let ms = 0; ms < 300; ms += 16) t.tick(ms, false, { x: ms, y: 0 }, 0);
    expect(t.ghosts(300)).toEqual([]);
  });

  it('drops at most four ghosts in a dash, at least 45 ms apart', () => {
    const t = new AfterimageTrail<number>();
    const born: number[] = [];
    let known = new Set<number>();
    for (let ms = 0; ms <= 180; ms += 16) {
      t.tick(ms, true, { x: ms, y: 0 }, ms);
      const frames = t.ghosts(ms).map((g) => g.frame);
      for (const f of frames) if (!known.has(f)) born.push(f);
      known = new Set([...known, ...frames]);
      expect(frames.length).toBeLessThanOrEqual(4);
    }
    expect(born.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < born.length; i++) expect(born[i] - born[i - 1]).toBeGreaterThanOrEqual(45);
  });

  it('keeps the position and frame of the moment each ghost was dropped', () => {
    const t = new AfterimageTrail<string>();
    t.tick(0, true, { x: 1, y: 2 }, 'a');
    t.tick(50, true, { x: 9, y: 9 }, 'b');
    const g = t.ghosts(60);
    expect(g.map((x) => x.frame)).toEqual(['a', 'b']);
    expect(g[0].pos).toEqual({ x: 1, y: 2 });
  });

  it('fades with age and is gone 200 ms after the last ghost', () => {
    const t = new AfterimageTrail<number>();
    t.tick(0, true, { x: 0, y: 0 }, 0);
    t.tick(50, true, { x: 5, y: 0 }, 1);
    const [older, newer] = t.ghosts(100);
    expect(older.alpha).toBeLessThan(newer.alpha);
    expect(older.alpha).toBeGreaterThan(0);
    expect(newer.alpha).toBeLessThanOrEqual(1);
    expect(t.ghosts(251)).toEqual([]);
  });
});
