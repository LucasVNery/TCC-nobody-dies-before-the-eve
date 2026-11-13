import { describe, expect, it } from 'vitest';
import { skirtTint, themeSkirtTint } from './skirtTint';
import { ARENA_THEMES } from '../arena/arenaTheme';

describe('skirtTint', () => {
  it('maps distance to a grey that darkens towards the outer ring', () => {
    expect(skirtTint(0, 10)).toBe(0xffffff);
    expect(skirtTint(1, 10)).toBe(0xf0f0f0);
    expect(skirtTint(5, 10)).toBe(0xb3b3b3);
    expect(skirtTint(10, 10)).toBe(0x666666);
  });

  it('clamps out-of-range distances', () => {
    expect(skirtTint(20, 10)).toBe(0x666666);
    expect(skirtTint(-3, 10)).toBe(0xffffff);
  });

  it('does not throw for skirt 0', () => {
    expect(skirtTint(0, 0)).toBe(0xffffff);
  });
});

describe('themeSkirtTint', () => {
  const theme = ARENA_THEMES.limestone;
  it('goes from floorTint at the edge to skirtFar at the outer ring', () => {
    expect(themeSkirtTint(0, 10, theme)).toBe(theme.floorTint);
    expect(themeSkirtTint(10, 10, theme)).toBe(theme.skirtFar);
    expect(themeSkirtTint(20, 10, theme)).toBe(theme.skirtFar);
    expect(themeSkirtTint(-3, 10, theme)).toBe(theme.floorTint);
  });

  it('blends linearly per channel', () => {
    const t = { ...theme, floorTint: 0x000000, skirtFar: 0x640a28 };
    expect(themeSkirtTint(5, 10, t)).toBe(0x320514);
  });

  it('a zero skirt gives floorTint', () => {
    expect(themeSkirtTint(3, 0, theme)).toBe(theme.floorTint);
  });
});
