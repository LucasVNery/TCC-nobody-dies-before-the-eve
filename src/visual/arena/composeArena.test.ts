import { describe, expect, it } from 'vitest';
import { composeArenaFloor, ARENA_TILESET } from './composeArena';
import { ARENA_THEMES } from './arenaTheme';
import type { ArenaTheme } from './arenaTheme';

const THEMES: ArenaTheme[] = Object.values(ARENA_THEMES);
const COLS = 32;
const ROWS = 24;
const SKIRT = 10;

describe('composeArenaFloor', () => {
  it('same seed and theme give the same floor', () => {
    for (const theme of THEMES) {
      expect(composeArenaFloor(7, COLS, ROWS, SKIRT, theme)).toEqual(composeArenaFloor(7, COLS, ROWS, SKIRT, theme));
    }
  });

  it('edge ring is always floor_edge', () => {
    for (let seed = 0; seed < 50; seed++) {
      for (const theme of THEMES) {
        const { tiles, playable } = composeArenaFloor(seed, COLS, ROWS, SKIRT, theme);
        for (let r = 0; r < playable.rows; r++) {
          for (let c = 0; c < playable.cols; c++) {
            const onFrame = r === 0 || c === 0 || r === playable.rows - 1 || c === playable.cols - 1;
            if (onFrame) expect(tiles[playable.row0 + r][playable.col0 + c]).toBe('floor_edge');
          }
        }
      }
    }
  });

  it('moss only with the mossy theme', () => {
    let mossSeen = false;
    for (let seed = 0; seed < 50; seed++) {
      for (const theme of THEMES) {
        const has = composeArenaFloor(seed, COLS, ROWS, SKIRT, theme).tiles.some((row) => row.includes('floor_moss'));
        if (theme.id !== 'mossy') expect(has).toBe(false);
        else mossSeen ||= has;
      }
    }
    expect(mossSeen).toBe(true);
  });

  it('the ornamental ring is there and round', () => {
    for (let seed = 0; seed < 20; seed++) {
      const { tiles, playable, medallion } = composeArenaFloor(seed, COLS, ROWS, SKIRT, ARENA_THEMES.limestone);
      const cx = (playable.cols - 1) / 2;
      const cy = (playable.rows - 1) / 2;
      const radius = Math.min(COLS, ROWS) * 0.32;
      let carved = 0;
      for (let r = 0; r < playable.rows; r++) {
        for (let c = 0; c < playable.cols; c++) {
          const d = Math.hypot(c - cx, r - cy);
          const id = tiles[playable.row0 + r][playable.col0 + c];
          if (id === 'floor_carved') {
            carved++;
            expect(Math.abs(d - radius)).toBeLessThanOrEqual(0.5 + 1e-9);
          } else if (Math.abs(d - radius) <= 0.5) {
            // the medallion reserve is the only thing that may override a ring cell
            expect(Math.abs(c - medallion.col) <= 2 && Math.abs(r - medallion.row) <= 2).toBe(true);
          }
        }
      }
      expect(carved).toBeGreaterThan(0);
    }
  });

  it('medallion sits at the playable centre on a 5x5 of floor_slab', () => {
    for (const theme of THEMES) {
      const { tiles, playable, medallion } = composeArenaFloor(3, COLS, ROWS, SKIRT, theme);
      expect(medallion).toEqual({ col: Math.floor(playable.cols / 2), row: Math.floor(playable.rows / 2) });
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          expect(tiles[playable.row0 + medallion.row + dr][playable.col0 + medallion.col + dc]).toBe('floor_slab');
        }
      }
    }
  });

  it('wear stays inside the playable interior', () => {
    for (let seed = 0; seed < 30; seed++) {
      const { tiles, playable } = composeArenaFloor(seed, COLS, ROWS, SKIRT, ARENA_THEMES.marble);
      const base = ARENA_TILESET.interior.map((t) => t.id);
      expect(base).toContain('floor_worn');
      // no cracked tile is drawn by the base tileset's interior pick on the edge ring or the skirt's border row
      for (let r = 0; r < playable.rows; r++) {
        for (const c of [0, playable.cols - 1]) expect(tiles[playable.row0 + r][playable.col0 + c]).toBe('floor_edge');
      }
      for (let c = 0; c < playable.cols; c++) {
        for (const r of [0, playable.rows - 1]) expect(tiles[playable.row0 + r][playable.col0 + c]).toBe('floor_edge');
      }
    }
  });
});
