/** HUD measures in screen px at 1280x720. */
export const HUD_LAYOUT = {
  health: { x: 24, y: 22, w: 300, h: 16 },
  stamina: { x: 24, y: 46, w: 240, h: 10 },
  loadout: { x: 24, y: 652 },
  progress: { y: 18 },
  wisdom: { y: 44 },
  bossBar: { w: 640, h: 16, y: 676 },
  bossName: { y: 650 },
  help: { x: 860, y: 70, w: 396, maxBottom: 620 },
  notice: { y: 610 },
} as const;

const DOT = 10;
const GAP = 8;

/** Fractions (0..1) of the stamina bar for each distinct cost, sorted ascending. */
export function staminaMarks(max: number, costs: readonly number[]): number[] {
  return [...new Set(costs)].sort((a, b) => a - b).map((c) => c / max);
}

/** Encounter dots; `enc` is the 1-based current encounter. */
export function progressDots(enc: number, total: number): { filled: boolean; current: boolean }[] {
  return Array.from({ length: total }, (_, i) => ({ filled: i < enc - 1, current: i === enc - 1 }));
}

export function dotsWidth(total: number): number {
  return total <= 0 ? 0 : total * DOT + (total - 1) * GAP;
}
