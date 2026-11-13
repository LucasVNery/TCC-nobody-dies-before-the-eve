// src/scenes/view/gildedFrame.ts
// The gilded panel of the epic UI (pause panel, menu sub-screens): a dusk-blue gradient, a double gold border and
// a small diamond at each inner corner. Presentation only. Type-only Phaser import: modules that draw with it (the
// gameplay HUD) stay loadable in tests, which never run Phaser.
import type Phaser from 'phaser';

const GOLD = 0xf2c46d;

/** A gold diamond (rhombus) centred on (x, y), `s` from the centre to the top. */
export function fillDiamond(g: Phaser.GameObjects.Graphics, x: number, y: number, s: number, color = GOLD, alpha = 1): void {
  g.fillStyle(color, alpha);
  const pts: Phaser.Types.Math.Vector2Like[] = [{ x, y: y - s }, { x: x + s * 0.7, y }, { x, y: y + s }, { x: x - s * 0.7, y }];
  g.fillPoints(pts, true);
}

/** Draws the frame with its top-left corner at (x, y). */
export function drawGildedFrame(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number): void {
  g.fillGradientStyle(0x232a5e, 0x232a5e, 0x2f2a55, 0x2f2a55, 0.94);
  g.fillRect(x, y, w, h);
  g.lineStyle(2, GOLD, 0.95);
  g.strokeRect(x, y, w, h);
  g.lineStyle(1, GOLD, 0.45);
  g.strokeRect(x + 8, y + 8, w - 16, h - 16);
  for (const [cx, cy] of [[x + 8, y + 8], [x + w - 8, y + 8], [x + 8, y + h - 8], [x + w - 8, y + h - 8]]) fillDiamond(g, cx, cy, 7);
}
