import { describe, expect, it } from 'vitest';
import { ARENA_BOUNDS } from '../../combat/movementDefs';
import { GROUND_PROJECTION } from '../groundProjection';
import { SKIRT_TILES } from '../floor/composeFloor';
import { applyPlan, type PlanId } from './arenaPlan';
import { ARENA_THEMES } from './arenaTheme';
import { composeArenaFloor } from './composeArena';
import { placeProps, TALL_PROPS, type Prop } from './arenaProps';

const T = GROUND_PROJECTION.tileWorldSize;
const B = ARENA_BOUNDS;
const COLS = Math.ceil(B.width / T);
const ROWS = Math.ceil(B.height / T);
const PLANS: PlanId[] = ['circle', 'octagon', 'courtyard', 'bridge'];

function build(seed: number, plan: PlanId) {
  const layout = applyPlan(composeArenaFloor(seed, COLS, ROWS, SKIRT_TILES, ARENA_THEMES.limestone), plan, seed);
  return { layout, props: placeProps(layout, plan, seed, B, T) };
}

function cellOf(layout: ReturnType<typeof build>['layout'], p: Prop) {
  const { col0, row0 } = layout.playable;
  return { r: row0 + Math.floor((p.y - B.y) / T), c: col0 + Math.floor((p.x - B.x) / T) };
}

describe('placeProps', () => {
  it('no prop inside ARENA_BOUNDS (200 seeds, all plans)', () => {
    for (let seed = 0; seed < 200; seed++) {
      for (const plan of PLANS) {
        for (const p of build(seed, plan).props) {
          const inside = p.x >= B.x && p.x <= B.x + B.width && p.y >= B.y && p.y <= B.y + B.height;
          expect(inside, `${plan} ${seed} ${p.kind}`).toBe(false);
        }
      }
    }
  });

  it('every prop stands on a tiled cell at Chebyshev distance >= 2', () => {
    for (let seed = 0; seed < 100; seed++) {
      for (const plan of PLANS) {
        const { layout, props } = build(seed, plan);
        const { col0, row0, cols, rows } = layout.playable;
        for (const p of props) {
          const { r, c } = cellOf(layout, p);
          expect(layout.tiles[r]?.[c], `${plan} ${seed} ${p.kind}`).toBeTruthy();
          const d = Math.max(row0 - r, 0, r - (row0 + rows - 1), col0 - c, 0, c - (col0 + cols - 1));
          expect(d, `${plan} ${seed} ${p.kind}`).toBeGreaterThanOrEqual(2);
          expect(Number.isInteger(p.variant)).toBe(true);
        }
      }
    }
  });

  it('only low props on the front side', () => {
    for (let seed = 0; seed < 200; seed++) {
      for (const plan of PLANS) {
        for (const p of build(seed, plan).props) {
          const nx = Math.min(Math.max(p.x, B.x), B.x + B.width);
          const ny = Math.min(Math.max(p.y, B.y), B.y + B.height);
          if (p.x + p.y > nx + ny) expect(TALL_PROPS.has(p.kind), `${plan} ${seed} ${p.kind}`).toBe(false);
        }
      }
    }
  });

  it('braziers mark the four corners', () => {
    const corners = [
      [B.x, B.y], [B.x + B.width, B.y], [B.x, B.y + B.height], [B.x + B.width, B.y + B.height],
    ];
    for (let seed = 0; seed < 100; seed++) {
      for (const plan of PLANS) {
        // The bridge's ragged edge can rarely eat every cell near a corner (3.81 cells worst case in 200 seeds).
        const reach = plan === 'bridge' ? 4 : 3;
        const braziers = build(seed, plan).props.filter((p) => p.kind === 'brazier');
        for (const [cx, cy] of corners) {
          const near = braziers.some((p) => Math.hypot(p.x - cx, p.y - cy) <= reach * T);
          expect(near, `${plan} ${seed} ${cx},${cy}`).toBe(true);
        }
        if (plan === 'bridge') expect(braziers.length).toBe(6);
      }
    }
  });

  it('has pillars, an arch, and two banners on back pillars', () => {
    for (const plan of PLANS) {
      const { props } = build(7, plan);
      expect(props.some((p) => p.kind === 'pillar'), plan).toBe(true);
      expect(props.some((p) => p.kind === 'arch'), plan).toBe(true);
      const banners = props.filter((p) => p.kind === 'banner');
      expect(banners.length, plan).toBe(2);
      for (const b of banners) {
        expect(props.some((p) => p.kind === 'pillar' && p.x === b.x && p.y === b.y), plan).toBe(true);
      }
    }
  });

  it('same seed, same props', () => {
    for (const plan of PLANS) expect(build(11, plan).props).toEqual(build(11, plan).props);
  });
});
