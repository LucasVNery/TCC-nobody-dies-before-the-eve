// Pure module (no phaser): lays out one room's arena floor on top of the procedural floor with skirt.
import { composeFloorWithSkirt, type FloorLayout, type TileSet } from '../floor/composeFloor';
import { createFloorRng, floorSeed } from '../floor/floorSeed';
import type { ArenaTheme } from './arenaTheme';

export const ARENA_TILESET: TileSet = {
  border: ['floor_edge'],
  interior: [
    { id: 'floor_base', weight: 6, repeatable: true },
    { id: 'floor_a', weight: 2, repeatable: false },
    { id: 'floor_b', weight: 2, repeatable: false },
    { id: 'floor_slab', weight: 2, repeatable: false },
    { id: 'floor_worn', weight: 1, repeatable: false },
    { id: 'floor_cracked', weight: 1, repeatable: false },
  ],
};

/** Tiles the composer places outside the base tileset: moss (themed) and the carved ring. */
export const ARENA_EXTRA_TILE_IDS = ['floor_moss', 'floor_carved'] as const;
const MOSS_ID = 'floor_moss';
const MEDALLION_HALF = 2;

export function composeArenaFloor(
  seed: number,
  cols: number,
  rows: number,
  skirt: number,
  theme: ArenaTheme,
): FloorLayout & { medallion: { col: number; row: number } } {
  const tileset: TileSet =
    theme.mossWeight > 0
      ? { ...ARENA_TILESET, interior: [...ARENA_TILESET.interior, { id: MOSS_ID, weight: theme.mossWeight, repeatable: false }] }
      : ARENA_TILESET;
  const layout = composeFloorWithSkirt(seed, cols, rows, skirt, tileset);
  const rng = createFloorRng(floorSeed(seed, 0xa7e4));
  const { col0, row0 } = layout.playable;
  const tiles = layout.tiles;

  // (2) wear patches, strictly inside the edge ring.
  const patches = 3 + Math.floor(rng() * 3);
  for (let p = 0; p < patches; p++) {
    const radius = 1 + Math.floor(rng() * 2);
    const pc = 1 + Math.floor(rng() * (cols - 2));
    const pr = 1 + Math.floor(rng() * (rows - 2));
    for (let r = pr - radius; r <= pr + radius; r++) {
      for (let c = pc - radius; c <= pc + radius; c++) {
        if (r < 1 || c < 1 || r > rows - 2 || c > cols - 2) continue;
        if (Math.hypot(c - pc, r - pr) > radius) continue;
        tiles[row0 + r][col0 + c] = rng() < 0.5 ? 'floor_worn' : 'floor_cracked';
      }
    }
  }

  // (3) ornamental ring around the playable centre, measured between cell centres.
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;
  const ringRadius = Math.min(cols, rows) * 0.32;
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      if (Math.abs(Math.hypot(c - cx, r - cy) - ringRadius) <= 0.5) tiles[row0 + r][col0 + c] = 'floor_carved';
    }
  }

  // (4) medallion reserve.
  const medallion = { col: Math.floor(cols / 2), row: Math.floor(rows / 2) };
  for (let dr = -MEDALLION_HALF; dr <= MEDALLION_HALF; dr++) {
    for (let dc = -MEDALLION_HALF; dc <= MEDALLION_HALF; dc++) {
      tiles[row0 + medallion.row + dr][col0 + medallion.col + dc] = 'floor_slab';
    }
  }

  return { ...layout, medallion };
}
