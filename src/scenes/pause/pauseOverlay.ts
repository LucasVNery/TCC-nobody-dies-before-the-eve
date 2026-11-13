// src/scenes/pause/pauseOverlay.ts
// The pause panel drawn over the frozen arena: a dusk-blue veil, a gilded frame, PAUSA and the two choices.
// Its objects are UI objects (hand them to CameraRig.attach). Presentation only; PauseModel decides.
import Phaser from 'phaser';
import { PAUSE_ITEMS } from './pauseModel';

const SERIF = 'Georgia, "Times New Roman", serif';
const CX = 640;
const CY = 360;
const PANEL_W = 460;
const PANEL_H = 330;
const BUTTON_W = 320;
const BUTTON_H = 52;
const FIRST_BUTTON_Y = CY + 6;
const BUTTON_GAP = 70;
const GOLD = 0xf2c46d;
const GOLD_DIM = 0x8a7448;
const DEPTH = 5000;

export class PauseOverlay {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly frame: Phaser.GameObjects.Graphics;
  private readonly buttons: { rect: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text }[] = [];
  private readonly all: Array<Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible>;

  constructor(scene: Phaser.Scene, on: { point(i: number): void; choose(i: number): void }) {
    const veil = scene.add.rectangle(CX, CY, 1280, 720, 0x141a3c, 0.62).setInteractive(); // swallows clicks on the arena
    this.frame = scene.add.graphics();
    this.drawFrame();
    const title = scene.add
      .text(CX, CY - 104, 'PAUSA', { fontFamily: SERIF, fontSize: '46px', color: '#ffe7a8', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setLetterSpacing(12)
      .setShadow(0, 0, '#f2c46d', 16, false, true);
    const subtitle = scene.add
      .text(CX, CY - 58, 'O tempo da arena está suspenso', { fontFamily: SERIF, fontSize: '17px', color: '#e9dcc0', fontStyle: 'italic' })
      .setOrigin(0.5);
    const hint = scene.add
      .text(CX, CY + PANEL_H / 2 + 26, '↑ ↓ escolhe   ·   Enter confirma   ·   Esc continua', { fontFamily: SERIF, fontSize: '15px', color: '#cfc3a6' })
      .setOrigin(0.5);
    PAUSE_ITEMS.forEach((item, i) => {
      const y = FIRST_BUTTON_Y + i * BUTTON_GAP;
      const rect = scene.add.rectangle(CX, y, BUTTON_W, BUTTON_H, 0x1d2350, 0.9).setInteractive({ useHandCursor: true });
      const label = scene.add.text(CX, y, item.label, { fontFamily: SERIF, fontSize: '24px', color: '#f6ead0' }).setOrigin(0.5);
      rect.on('pointerover', () => on.point(i));
      rect.on('pointerdown', (p: Phaser.Input.Pointer) => {
        if (p.leftButtonDown()) on.choose(i);
      });
      this.buttons.push({ rect, label });
    });
    this.all = [veil, this.frame, title, subtitle, hint, ...this.buttons.flatMap((b) => [b.rect, b.label])];
    for (const o of this.all) (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(DEPTH);
    this.objects = this.all;
    this.setVisible(false);
  }

  setVisible(on: boolean): void {
    for (const o of this.all) o.setVisible(on);
  }

  /** Marks the selected choice: gold border and a diamond on each side. */
  render(selected: number): void {
    this.buttons.forEach(({ rect, label }, i) => {
      const on = i === selected;
      rect.setFillStyle(on ? 0x2f3570 : 0x1d2350, 0.92).setStrokeStyle(on ? 2 : 1, on ? GOLD : GOLD_DIM, on ? 1 : 0.7);
      label.setColor(on ? '#ffe7a8' : '#cfc3a6').setText(on ? `◆  ${PAUSE_ITEMS[i].label}  ◆` : PAUSE_ITEMS[i].label);
    });
  }

  private drawFrame(): void {
    const g = this.frame;
    const x = CX - PANEL_W / 2;
    const y = CY - PANEL_H / 2;
    g.fillGradientStyle(0x232a5e, 0x232a5e, 0x2f2a55, 0x2f2a55, 0.94);
    g.fillRect(x, y, PANEL_W, PANEL_H);
    g.lineStyle(2, GOLD, 0.95);
    g.strokeRect(x, y, PANEL_W, PANEL_H);
    g.lineStyle(1, GOLD, 0.45);
    g.strokeRect(x + 8, y + 8, PANEL_W - 16, PANEL_H - 16);
    // Corner ornaments: a small diamond at each corner of the inner frame.
    for (const [cx, cy] of [[x + 8, y + 8], [x + PANEL_W - 8, y + 8], [x + 8, y + PANEL_H - 8], [x + PANEL_W - 8, y + PANEL_H - 8]]) {
      g.fillStyle(GOLD, 1);
      g.fillPoints([new Phaser.Math.Vector2(cx, cy - 7), new Phaser.Math.Vector2(cx + 5, cy), new Phaser.Math.Vector2(cx, cy + 7), new Phaser.Math.Vector2(cx - 5, cy)], true);
    }
    // A rule under the subtitle.
    g.lineStyle(1, GOLD, 0.6);
    g.lineBetween(CX - 120, CY - 34, CX + 120, CY - 34);
  }
}
