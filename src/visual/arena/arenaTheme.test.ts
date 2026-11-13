import { describe, it, expect } from 'vitest';
import { ARENA_THEMES, themeForSeed, type ThemeId } from './arenaTheme';

function channelDistance(a: number, b: number): number {
  return Math.max(
    Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)),
    Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)),
    Math.abs((a & 255) - (b & 255)),
  );
}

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

  it('no theme uses a function colour as its floor tint', () => {
    for (const t of Object.values(ARENA_THEMES)) {
      for (const fc of [0xff9800, 0xf44336, 0x00bcd4, 0x2196f3]) {
        expect(channelDistance(t.floorTint, fc)).toBeGreaterThan(120);
      }
    }
  });

  it('only the mossy theme grows moss', () => {
    for (const id of Object.keys(ARENA_THEMES) as ThemeId[]) {
      expect(ARENA_THEMES[id].mossWeight > 0).toBe(id === 'mossy');
    }
  });
});
