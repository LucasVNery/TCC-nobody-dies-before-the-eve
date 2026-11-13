// Pure module (no phaser): the four stone themes of the arena, picked per room from the floor seed.
import { createFloorRng, floorSeed } from '../floor/floorSeed';

export type ThemeId = 'limestone' | 'marble' | 'sandstone' | 'mossy';

export interface ArenaTheme {
  id: ThemeId;
  floorTint: number;
  edgeTint: number;
  skirtFar: number;
  mistColor: number;
  lightColor: number;
  mossWeight: number;
}

export const ARENA_THEMES: Record<ThemeId, ArenaTheme> = {
  limestone: {
    id: 'limestone',
    floorTint: 0xf3dfb0,
    edgeTint: 0xd9b877,
    skirtFar: 0x9a8a6c,
    mistColor: 0xf6e7c8,
    lightColor: 0xffc66b,
    mossWeight: 0,
  },
  marble: {
    id: 'marble',
    floorTint: 0xf4f1ea,
    edgeTint: 0xd2c9b8,
    skirtFar: 0x9c9a95,
    mistColor: 0xeef0f5,
    lightColor: 0xfff1cf,
    mossWeight: 0,
  },
  sandstone: {
    id: 'sandstone',
    floorTint: 0xefc08f,
    edgeTint: 0xd1945e,
    skirtFar: 0x9a6f4f,
    mistColor: 0xf6dcc0,
    lightColor: 0xffb35c,
    mossWeight: 0,
  },
  mossy: {
    id: 'mossy',
    floorTint: 0xd9dccb,
    edgeTint: 0xb8bda4,
    skirtFar: 0x7c8470,
    mistColor: 0xe6eee0,
    lightColor: 0xffd27a,
    mossWeight: 2,
  },
};

const THEME_ORDER: readonly ThemeId[] = ['limestone', 'marble', 'sandstone', 'mossy'];

/** One draw of the room's floor rng, uniform over the four themes. */
export function themeForSeed(seed: number): ArenaTheme {
  const draw = createFloorRng(floorSeed(seed, 0x7e3a))();
  return ARENA_THEMES[THEME_ORDER[Math.min(THEME_ORDER.length - 1, Math.floor(draw * THEME_ORDER.length))]];
}
