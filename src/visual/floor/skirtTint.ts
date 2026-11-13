// Grey tint for skirt tiles: white at the playable edge, darkening to 0x666666 at the outer ring.
import type { ArenaTheme } from '../arena/arenaTheme';

export function skirtTint(distance: number, skirt: number): number {
  const t = skirt > 0 ? Math.min(1, Math.max(0, distance / skirt)) : 0;
  const c = Math.round(255 * (1 - 0.6 * t));
  return (c << 16) | (c << 8) | c;
}

/** Themed skirt colour: floorTint at the playable edge to skirtFar at the outer ring, linear per channel. */
export function themeSkirtTint(distance: number, skirt: number, theme: ArenaTheme): number {
  const t = skirt > 0 ? Math.min(1, Math.max(0, distance / skirt)) : 0;
  const mix = (shift: number): number => {
    const a = (theme.floorTint >> shift) & 0xff;
    const b = (theme.skirtFar >> shift) & 0xff;
    return Math.round(a + (b - a) * t);
  };
  return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}
