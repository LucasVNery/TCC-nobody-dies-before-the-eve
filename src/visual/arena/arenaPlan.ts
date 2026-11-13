// Pure module (no phaser): turns the rectangular skirt into one of four silhouettes by nulling cells.
// Nothing within one cell (Chebyshev) of the playable rectangle is ever nulled.
import type { FloorLayout } from '../floor/composeFloor';
import { createFloorRng, floorSeed } from '../floor/floorSeed';

export type PlanId = 'circle' | 'octagon' | 'courtyard' | 'bridge';

const PLAN_IDS: PlanId[] = ['circle', 'octagon', 'courtyard', 'bridge'];
const PROTECTED_RING = 1;
const DROP_CHANCE = 0.25;

export function planForSeed(seed: number): PlanId {
  const rng = createFloorRng(floorSeed(seed, 0x91a0));
  return PLAN_IDS[Math.min(PLAN_IDS.length - 1, Math.floor(rng() * PLAN_IDS.length))];
}

export function applyPlan(layout: FloorLayout, plan: PlanId, seed: number): FloorLayout {
  const { col0, row0, cols, rows } = layout.playable;
  const tiles = layout.tiles.map((row) => row.slice());
  const H = tiles.length;
  const W = H > 0 ? tiles[0].length : 0;
  const s = Math.min(col0, row0);

  // Rectangle distance (in cells) from the playable area, per axis.
  const dRow = (r: number) => Math.max(row0 - r, 0, r - (row0 + rows - 1));
  const dCol = (c: number) => Math.max(col0 - c, 0, c - (col0 + cols - 1));
  const isProtected = (r: number, c: number) => Math.max(dRow(r), dCol(c)) <= PROTECTED_RING;

  const cx = col0 + cols / 2;
  const cy = row0 + rows / 2;
  const ra = cols / 2 + s * 0.6;
  const rb = rows / 2 + s * 0.6;
  const cut = Math.round(s * 0.7);
  const reach = Math.floor(s * 0.55);

  const keep = (r: number, c: number): boolean => {
    const dr = dRow(r);
    const dc = dCol(c);
    switch (plan) {
      case 'circle':
        return ((c + 0.5 - cx) / ra) ** 2 + ((r + 0.5 - cy) / rb) ** 2 <= 1;
      case 'octagon':
        return Math.min(c, W - 1 - c) + Math.min(r, H - 1 - r) >= cut;
      case 'courtyard': {
        const d = Math.max(dr, dc);
        if (d > reach) return false;
        if (d >= reach - 1) {
          const along = dc >= dr ? r : c;
          if (along % 6 >= 4) return false;
        }
        return true;
      }
      case 'bridge':
        return dr === 0 || (dc === 0 && dr <= 2);
    }
  };

  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (!isProtected(r, c) && !keep(r, c)) tiles[r][c] = null;
    }
  }

  const rng = createFloorRng(floorSeed(seed, 0x91b2));
  const solid = (r: number, c: number) => r >= 0 && c >= 0 && r < H && c < W && tiles[r][c] !== null;
  const boundary: [number, number][] = [];
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (!solid(r, c) || isProtected(r, c)) continue;
      if (!solid(r - 1, c) || !solid(r + 1, c) || !solid(r, c - 1) || !solid(r, c + 1)) boundary.push([r, c]);
    }
  }

  // Ragged edge: drop boundary cells at random.
  for (const [r, c] of boundary) {
    if (rng() < DROP_CHANCE) tiles[r][c] = null;
  }

  // Fallen sections: 2..4 square bites of 2..3 cells starting at an outer boundary cell.
  if (boundary.length > 0) {
    const bites = 2 + Math.floor(rng() * 3);
    for (let b = 0; b < bites; b++) {
      const [br, bc] = boundary[Math.min(boundary.length - 1, Math.floor(rng() * boundary.length))];
      const size = 2 + Math.floor(rng() * 2);
      for (let r = br; r < br + size; r++) {
        for (let c = bc; c < bc + size; c++) {
          if (r < H && c < W && !isProtected(r, c)) tiles[r][c] = null;
        }
      }
    }
  }

  return { ...layout, tiles };
}
