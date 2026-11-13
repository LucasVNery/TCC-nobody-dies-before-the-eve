// Pure module (no phaser): decides where the ruins stand around one arena, in world coordinates.
// Props stand only on tiled cells at Chebyshev distance >= 2 from the playable rectangle, at the cell centre.
// Tall props (pillar, arch, banner) go on the back sides (top and left of the screen); the front sides
// (bottom and right, where x + y grows) only get low props so nothing hides the player.
import type { AABB } from '../../combat/types';
import type { FloorLayout } from '../floor/composeFloor';
import { createFloorRng, floorSeed } from '../floor/floorSeed';
import type { PlanId } from './arenaPlan';

export type PropKind = 'pillar' | 'pillar_broken' | 'arch' | 'wall_low' | 'brazier' | 'banner';

export interface Prop {
  kind: PropKind;
  /** World x of the cell centre, same space as ARENA_BOUNDS. */
  x: number;
  /** World y of the cell centre. */
  y: number;
  /** Integer in 0..3 drawn from the seeded rng; the view uses it for small visual variations. */
  variant: number;
}

export const TALL_PROPS: ReadonlySet<PropKind> = new Set<PropKind>(['pillar', 'arch', 'banner']);

const MIN_DIST = 2;
const VARIANTS = 4;

type Side = 'top' | 'left' | 'bottom' | 'right';

export function placeProps(layout: FloorLayout, plan: PlanId, seed: number, bounds: AABB, cellSize: number): Prop[] {
  const { col0, row0, cols, rows } = layout.playable;
  const H = layout.tiles.length;
  const W = H > 0 ? layout.tiles[0].length : 0;
  const rng = createFloorRng(floorSeed(seed, 0x91c3));
  const props: Prop[] = [];
  const used = new Set<string>();

  const tiled = (r: number, c: number) => r >= 0 && c >= 0 && r < H && c < W && layout.tiles[r][c] !== null;
  const dist = (r: number, c: number) =>
    Math.max(row0 - r, 0, r - (row0 + rows - 1), col0 - c, 0, c - (col0 + cols - 1));
  const centre = (r: number, c: number) => ({
    x: bounds.x + (c - col0) * cellSize + cellSize / 2,
    y: bounds.y + (r - row0) * cellSize + cellSize / 2,
  });
  const isFront = (x: number, y: number) => {
    const nx = Math.min(Math.max(x, bounds.x), bounds.x + bounds.width);
    const ny = Math.min(Math.max(y, bounds.y), bounds.y + bounds.height);
    return x + y > nx + ny;
  };
  const outside = (x: number, y: number) =>
    x < bounds.x || x > bounds.x + bounds.width || y < bounds.y || y > bounds.y + bounds.height;

  const add = (kind: PropKind, r: number, c: number, ignoreUsed = false): Prop | null => {
    const key = `${r},${c}`;
    if (!tiled(r, c) || dist(r, c) < MIN_DIST || (!ignoreUsed && used.has(key))) return null;
    const { x, y } = centre(r, c);
    if (!outside(x, y)) return null;
    if (TALL_PROPS.has(kind) && isFront(x, y)) return null;
    const prop: Prop = { kind, x, y, variant: Math.min(VARIANTS - 1, Math.floor(rng() * VARIANTS)) };
    props.push(prop);
    used.add(key);
    return prop;
  };

  /** Cell on a side for an along index: the first tiled cell going outward from distance 2. */
  const sideCell = (side: Side, along: number): [number, number] | null => {
    for (let d = MIN_DIST; d < Math.max(H, W); d++) {
      const r = side === 'top' ? row0 - d : side === 'bottom' ? row0 + rows - 1 + d : row0 + along;
      const c = side === 'left' ? col0 - d : side === 'right' ? col0 + cols - 1 + d : col0 + along;
      if (r < 0 || c < 0 || r >= H || c >= W) return null;
      if (tiled(r, c)) return [r, c];
    }
    return null;
  };
  const length = (side: Side) => (side === 'top' || side === 'bottom' ? cols : rows);

  // Braziers: nearest tiled cell to each corner of bounds (outside it).
  const corners: [number, number][] = [
    [bounds.x, bounds.y],
    [bounds.x + bounds.width, bounds.y],
    [bounds.x, bounds.y + bounds.height],
    [bounds.x + bounds.width, bounds.y + bounds.height],
  ];
  for (const [cx, cy] of corners) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        if (!tiled(r, c) || dist(r, c) < MIN_DIST || used.has(`${r},${c}`)) continue;
        const p = centre(r, c);
        const d = Math.hypot(p.x - cx, p.y - cy);
        if (d < bestD) {
          bestD = d;
          best = [r, c];
        }
      }
    }
    if (best) add('brazier', best[0], best[1]);
  }
  // Bridge: two more braziers at the far ends of the walkway (left and right of the middle row).
  if (plan === 'bridge') {
    const midRow = row0 + Math.floor(rows / 2);
    for (const dir of [-1, 1]) {
      for (let c = dir < 0 ? 0 : W - 1; c >= 0 && c < W && c !== col0 + Math.floor(cols / 2); c -= dir) {
        if (tiled(midRow, c) && dist(midRow, c) >= MIN_DIST) {
          add('brazier', midRow, c);
          break;
        }
      }
    }
  }

  // Back sides: pillars every 3-4 cells, one arch centred on each side.
  const backPillars: Prop[] = [];
  const backSides: Side[] = ['top', 'left'];
  for (const side of backSides) {
    const len = length(side);
    const mid = Math.floor(len / 2);
    let along = 1 + Math.floor(rng() * 2);
    while (along < len - 1) {
      if (Math.abs(along - mid) > 1) {
        const cell = sideCell(side, along);
        const p = cell && add('pillar', cell[0], cell[1]);
        if (p) backPillars.push(p);
      }
      along += 3 + (rng() < 0.5 ? 0 : 1);
    }
    for (const off of [0, 1, -1, 2, -2]) {
      const cell = sideCell(side, mid + off);
      if (cell && add('arch', cell[0], cell[1])) break;
    }
  }

  // Front sides: low walls, with broken pillars mixed in.
  for (const side of ['bottom', 'right'] as Side[]) {
    const len = length(side);
    let along = 1 + Math.floor(rng() * 2);
    while (along < len - 1) {
      const cell = sideCell(side, along);
      if (cell) add(rng() < 0.35 ? 'pillar_broken' : 'wall_low', cell[0], cell[1]);
      along += 2 + Math.floor(rng() * 2);
    }
  }

  // Banners hang on two back pillars: one near the start of the top row, one on the left column.
  const topPillars = backPillars.filter((p) => p.y < bounds.y);
  const leftPillars = backPillars.filter((p) => p.y >= bounds.y);
  const picks = [topPillars, leftPillars]
    .filter((list) => list.length > 0)
    .map((list) => list[Math.floor(rng() * list.length)]);
  if (picks.length < 2) {
    for (const p of backPillars) {
      if (picks.length < 2 && !picks.includes(p)) picks.push(p);
    }
  }
  for (const p of picks) {
    props.push({ kind: 'banner', x: p.x, y: p.y, variant: Math.min(VARIANTS - 1, Math.floor(rng() * VARIANTS)) });
  }

  return props;
}
