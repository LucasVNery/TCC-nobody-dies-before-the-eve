import { describe, it, expect } from 'vitest';
import { ARENA_THEMES, themeForSeed, type ThemeId } from './arenaTheme';
import { TELEGRAPH_COLORS, TELEGRAPH_FILL_ALPHA, TELEGRAPH_UNDERSTROKE } from '../feedbackDefs';

type Rgb = [number, number, number];
const rgb = (c: number): Rgb => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
/** `top` drawn at `alpha` over `under` (normal blending). */
const over = (top: Rgb, under: Rgb, alpha: number): Rgb => [0, 1, 2].map((i) => top[i] * alpha + under[i] * (1 - alpha)) as Rgb;
const distance = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const luma = (c: Rgb): number => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
/**
 * Typical light of the base tile: the tint is multiplicative and floor_base's mean is about 222/219/213, so the
 * tinted floor shows at roughly 0.8-0.87 of the tint; 0.8 is the darker (stricter) end.
 */
const TILE_LIGHT = 0.8;
const floorOf = (tint: number): Rgb => rgb(tint).map((v) => v * TILE_LIGHT) as Rgb;
/**
 * Minimum RGB distance between a telegraph's fill (at the game's fill alpha) and the floor under it.
 * The old dark floor (tile mean 89/92/98, untinted) measured orange 70.7, red 57.1, cyan 60.8; red at 57 is the
 * weakest telegraph the game ever shipped and read fine, so every colour must clear it with a margin (60).
 * Orange's 70.7 came from the dark floor's luma lift, which no light floor can give at 0.35 (even neutral
 * marble measures 70.2): the dark under-stroke restores that edge instead (checked below).
 */
const MIN_FILL_CONTRAST = 60;
/**
 * The one-cell frame (edgeTint) is darker than the floor by design, so it cannot reach the floor's margin; it must
 * still not turn into an orange/red ground: no worse than the neutral frames (marble 53.4, mossy 52.4).
 */
const MIN_EDGE_CONTRAST = 50;
/**
 * The dark under-stroke against every floor and frame: at least the old dark floor's best telegraph (orange 70.7),
 * and darker than the floor, so the contour gives back the luma edge the light floor took away.
 */
const MIN_UNDERSTROKE_CONTRAST = 71;
const FUNCTION_COLOURS = [TELEGRAPH_COLORS.swing, TELEGRAPH_COLORS.slam, TELEGRAPH_COLORS.lunge];

describe('arenaTheme', () => {
  it('the same seed always gives the same theme', () => {
    for (const s of [0, 1, 42, 123456, 0xdeadbeef]) {
      expect(themeForSeed(s)).toBe(themeForSeed(s));
    }
  });

  it('all four themes come up over 400 seeds, none above 40%', () => {
    const counts: Record<string, number> = {};
    for (let s = 0; s < 400; s++) {
      const id = themeForSeed(s * 7919 + 13).id;
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(Object.keys(counts).sort()).toEqual(['limestone', 'marble', 'mossy', 'sandstone']);
    for (const n of Object.values(counts)) expect(n / 400).toBeLessThanOrEqual(0.4);
  });

  it('no theme uses a function colour (telegraphs, blocking blue) as its floor tint', () => {
    const channelDistance = (a: Rgb, b: Rgb): number => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    for (const t of Object.values(ARENA_THEMES)) {
      for (const fc of [...FUNCTION_COLOURS, 0x2196f3]) {
        expect(channelDistance(rgb(t.floorTint), rgb(fc))).toBeGreaterThan(120);
      }
    }
  });

  it('a telegraph fill stands out on every theme floor (orange, red and cyan at the game fill alpha)', () => {
    for (const t of Object.values(ARENA_THEMES)) {
      const floor = floorOf(t.floorTint);
      for (const fc of FUNCTION_COLOURS) {
        const d = distance(over(rgb(fc), floor, TELEGRAPH_FILL_ALPHA), floor);
        expect(d, `${t.id} floor vs 0x${fc.toString(16)}`).toBeGreaterThanOrEqual(MIN_FILL_CONTRAST);
      }
    }
  });

  it('a telegraph fill does not vanish on the playable frame either (edgeTint)', () => {
    for (const t of Object.values(ARENA_THEMES)) {
      const edge = floorOf(t.edgeTint);
      for (const fc of FUNCTION_COLOURS) {
        const d = distance(over(rgb(fc), edge, TELEGRAPH_FILL_ALPHA), edge);
        expect(d, `${t.id} edge vs 0x${fc.toString(16)}`).toBeGreaterThanOrEqual(MIN_EDGE_CONTRAST);
      }
    }
  });

  it('the dark under-stroke of a telegraph contour reads on every floor and frame, darker than the stone', () => {
    for (const t of Object.values(ARENA_THEMES)) {
      for (const tint of [t.floorTint, t.edgeTint]) {
        const ground = floorOf(tint);
        const stroke = over(rgb(TELEGRAPH_UNDERSTROKE.color), ground, TELEGRAPH_UNDERSTROKE.alpha);
        expect(distance(stroke, ground), `${t.id} 0x${tint.toString(16)}`).toBeGreaterThanOrEqual(MIN_UNDERSTROKE_CONTRAST);
        expect(luma(stroke)).toBeLessThan(luma(ground));
      }
    }
  });

  it('only the mossy theme grows moss', () => {
    for (const id of Object.keys(ARENA_THEMES) as ThemeId[]) {
      expect(ARENA_THEMES[id].mossWeight > 0).toBe(id === 'mossy');
    }
  });
});
