// src/scenes/menu/menuLayout.ts
// Where the epic menu puts things and in which colours (spec rework-visual-epico §3, §5.4). Pure.

export const MENU_LAYOUT = {
  titleY: 128,
  subtitleY: 184,
  statusY: 222,
  firstButtonY: 284,
  buttonW: 440,
  buttonH: 46,
  gap: 14,
  noticeY: 650,
  hintY: 690,
} as const;

export const MENU_THEME = {
  idle: 0x1d2350,
  selected: 0x2f3570,
  disabled: 0x161a36,
  border: 0x8a7448,
  borderSelected: 0xf2c46d,
  text: '#f6ead0',
  textSelected: '#ffe7a8',
  textDisabled: '#7d7aa0',
} as const;

/** Vertical centres of `count` buttons, from the first one down. */
export function menuButtonYs(count: number): number[] {
  const step = MENU_LAYOUT.buttonH + MENU_LAYOUT.gap;
  return Array.from({ length: count }, (_, i) => MENU_LAYOUT.firstButtonY + i * step);
}

/** Font size of a button label: 24 px up to 22 characters, then 1 px less per 2 extra characters, never below 16. */
export function labelFontSize(label: string): number {
  const extra = Math.max(0, label.length - 22);
  return Math.max(16, 24 - Math.ceil(extra / 2));
}
