// src/visual/feedbackDefs.ts
// Pure tuning and helpers for the production-style combat feedback (spec combate-v2 §4.4).

/** Camera shake amplitude in screen px. */
export const SHAKE_PX = { light: 4, heavy: 9 } as const;
export const SHAKE_DECAY_MS = 250;
/** White flash on the entity that was hit. */
export const FLASH_MS = 100;
/** Floating damage number lifetime. */
export const DAMAGE_NUMBER_MS = 700;

export function shakeFor(kind: 'light' | 'heavy'): { px: number; decayMs: number } {
  return { px: SHAKE_PX[kind], decayMs: SHAKE_DECAY_MS };
}

/** Function colours of the melee telegraphs (spec rework-visual-epico §3): never a theme's main colour. */
export const TELEGRAPH_COLORS = { swing: 0xff9800, combo: 0xff9800, slam: 0xf44336, lunge: 0x00bcd4 } as const;
/** Alpha of a telegraph's full-size outline. */
export const TELEGRAPH_OUTLINE_ALPHA = 0.55;
/** Alpha of a telegraph's growing fill: what the floor themes are checked against (arenaTheme.test). */
export const TELEGRAPH_FILL_ALPHA = 0.35;

/**
 * Dark under-stroke drawn beneath every telegraph contour: a deep blue-violet line a little wider than the coloured
 * one, so the contour keeps a dark edge on the light stone floors (where an orange or red fill alone reads weaker
 * than on the old dark floor). Not a function colour: it only frames the telegraph's own colour.
 */
export const TELEGRAPH_UNDERSTROKE = { color: 0x1b1d3a, alpha: 0.55, extraWidth: 2 } as const;

export interface LineStyle {
  width: number;
  color: number;
  alpha: number;
}

/**
 * The two strokes of a telegraph contour, in drawing order: the dark under-stroke, then the coloured contour exactly
 * as given. The under-stroke fades with a contour fainter than the full outline, so a closing contour that is just
 * appearing does not get a heavy dark line.
 */
export function telegraphStrokes(width: number, color: number, alpha: number): [LineStyle, LineStyle] {
  const k = Math.min(1, Math.max(0, alpha) / TELEGRAPH_OUTLINE_ALPHA);
  return [
    { width: width + TELEGRAPH_UNDERSTROKE.extraWidth, color: TELEGRAPH_UNDERSTROKE.color, alpha: TELEGRAPH_UNDERSTROKE.alpha * k },
    { width, color, alpha },
  ];
}

/** Fill fraction of a telegraph indicator: progress clamped to 0..1 (non-finite counts as 0). */
export function telegraphFill(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.min(1, Math.max(0, progress));
}
