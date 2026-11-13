// src/scenes/view/runeSpinner.ts
// A small turning rune ring (the loading curtain's, in miniature) shown next to a line that is waiting on
// something: the account loading, the history being read, a sign-out. Presentation only.
import Phaser from 'phaser';

const GOLD = 0xf2c46d;
const MARKS = 8;

export class RuneSpinner {
  private readonly g: Phaser.GameObjects.Graphics;
  private on = false;

  constructor(scene: Phaser.Scene, private readonly radius = 9) {
    this.g = scene.add.graphics().setVisible(false);
  }

  /** Shows it at (x, y), or hides it with `visible` false. */
  show(visible: boolean, x = 0, y = 0): void {
    this.on = visible;
    this.g.setVisible(visible).setPosition(x, y);
  }

  update(nowMs: number): void {
    if (!this.on) return;
    const g = this.g;
    g.clear();
    const step = (Math.PI * 2) / MARKS;
    const lead = Math.floor(nowMs / 90) % MARKS;
    for (let i = 0; i < MARKS; i++) {
      // The marks fade behind the leading one, so the ring reads as turning.
      const age = (lead - i + MARKS) % MARKS;
      g.lineStyle(2.5, GOLD, 1 - age / MARKS);
      const a = i * step - Math.PI / 2;
      g.beginPath();
      g.arc(0, 0, this.radius, a, a + step * 0.55);
      g.strokePath();
    }
  }
}
