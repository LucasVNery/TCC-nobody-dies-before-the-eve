import { describe, expect, it } from 'vitest';
import { applyPlan, planForSeed, type PlanId } from './arenaPlan';
import { composeArenaFloor, } from './composeArena';
import { ARENA_THEMES } from './arenaTheme';

const COLS = 32;
const ROWS = 24;
const SKIRT = 10;
const PLANS: PlanId[] = ['circle', 'octagon', 'courtyard', 'bridge'];

function base(seed: number) {
  return composeArenaFloor(seed, COLS, ROWS, SKIRT, ARENA_THEMES.limestone);
}

function cheb(layout: ReturnType<typeof base>, r: number, c: number): number {
  const { col0, row0, cols, rows } = layout.playable;
  const dr = Math.max(row0 - r, 0, r - (row0 + rows - 1));
  const dc = Math.max(col0 - c, 0, c - (col0 + cols - 1));
  return Math.max(dr, dc);
}

describe('applyPlan', () => {
  it('keeps the playable area and one ring around it tiled, for every plan and 200 seeds', () => {
    for (let seed = 0; seed < 200; seed++) {
      const layout = base(seed);
      for (const plan of PLANS) {
        const out = applyPlan(layout, plan, seed);
        for (let r = 0; r < out.tiles.length; r++) {
          for (let c = 0; c < out.tiles[r].length; c++) {
            if (cheb(layout, r, c) <= 1) expect(out.tiles[r][c], `${plan} ${seed} ${r},${c}`).toBe(layout.tiles[r][c]);
          }
        }
      }
    }
  });

  it('does not mutate its input', () => {
    const layout = base(3);
    const copy = JSON.parse(JSON.stringify(layout));
    applyPlan(layout, 'circle', 3);
    expect(layout).toEqual(copy);
  });

  it('each plan leaves some void outside', () => {
    const layout = base(5);
    for (const plan of PLANS) {
      const out = applyPlan(layout, plan, 5);
      expect(out.tiles.flat().some((t) => t === null), plan).toBe(true);
    }
  });

  it('same seed, same silhouette', () => {
    const layout = base(9);
    for (const plan of PLANS) expect(applyPlan(layout, plan, 9)).toEqual(applyPlan(layout, plan, 9));
  });

  it('the bridge is wide sideways and short above and below', () => {
    for (let seed = 0; seed < 20; seed++) {
      const layout = base(seed);
      const out = applyPlan(layout, 'bridge', seed);
      const { col0, row0, cols, rows } = layout.playable;
      let side = 0;
      let vertical = 0;
      for (let r = 0; r < out.tiles.length; r++) {
        for (let c = 0; c < out.tiles[r].length; c++) {
          if (out.tiles[r][c] === null) continue;
          const inRows = r >= row0 && r < row0 + rows;
          const inCols = c >= col0 && c < col0 + cols;
          if (inRows && !inCols) side++;
          else if (inCols && !inRows) vertical++;
        }
      }
      expect(side).toBeGreaterThan(3 * vertical);
    }
  });
});

describe('planForSeed', () => {
  it('all four plans come up over 400 seeds', () => {
    const seen = new Set<PlanId>();
    for (let seed = 0; seed < 400; seed++) seen.add(planForSeed(seed));
    expect([...seen].sort()).toEqual([...PLANS].sort());
  });
});
