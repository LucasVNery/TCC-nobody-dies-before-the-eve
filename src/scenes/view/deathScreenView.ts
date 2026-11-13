// src/scenes/view/deathScreenView.ts
// The death screen drawn over the frozen arena: a dusk-blue veil, VOCÊ MORREU, the run summary and the two choices
// in the pause's style. The world is desaturated by a colour-matrix postFX on the world camera (WebGL only).
// UI objects (hand them to CameraRig.attach). Presentation only; DeathChoiceModel and deathScreenState decide.
import Phaser from 'phaser';
import { DEATH_ITEMS, summaryLines, type DeathScreenState } from '../../visual/flow/deathScreen';
import type { RunSummary } from '../../visual/flow/flowModel';

const SERIF = 'Georgia, "Times New Roman", serif';
const CX = 640;
const BUTTON_W = 320;
const BUTTON_H = 52;
const BUTTON_Y = [470, 540];
const SUMMARY_Y = 330;
const SUMMARY_LINE_H = 34;
const GOLD = 0xf2c46d;
const GOLD_DIM = 0x8a7448;
const DEPTH = 4000;

type Shown = Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible;

export class DeathScreenView {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly veil: Phaser.GameObjects.Rectangle;
  private readonly title: Phaser.GameObjects.Text;
  private readonly summary: Phaser.GameObjects.Text[] = [];
  private readonly hint: Phaser.GameObjects.Text;
  private readonly buttons: { rect: Phaser.GameObjects.Rectangle; label: Phaser.GameObjects.Text }[] = [];
  private readonly all: Shown[];
  private effect: Phaser.FX.ColorMatrix | null = null;
  private visible = false;

  constructor(private readonly scene: Phaser.Scene, on: { point(i: number): void; choose(i: number): void }) {
    this.veil = scene.add.rectangle(CX, 360, 1280, 720, 0x141a3c, 0).setInteractive(); // swallows clicks on the arena
    this.title = scene.add
      .text(CX, 250, 'VOCÊ MORREU', { fontFamily: SERIF, fontSize: '54px', color: '#ffe7a8', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setLetterSpacing(10)
      .setShadow(0, 0, '#f2c46d', 16, false, true);
    for (let i = 0; i < 3; i++) {
      this.summary.push(
        scene.add.text(CX, SUMMARY_Y + i * SUMMARY_LINE_H, '', { fontFamily: SERIF, fontSize: '22px', color: '#e9dcc0' }).setOrigin(0.5),
      );
    }
    this.hint = scene.add
      .text(CX, 610, '↑ ↓ escolhe   ·   Enter confirma', { fontFamily: SERIF, fontSize: '15px', color: '#cfc3a6' })
      .setOrigin(0.5);
    DEATH_ITEMS.forEach((item, i) => {
      const y = BUTTON_Y[i];
      const rect = scene.add.rectangle(CX, y, BUTTON_W, BUTTON_H, 0x1d2350, 0.9).setInteractive({ useHandCursor: true });
      const label = scene.add.text(CX, y, item.label, { fontFamily: SERIF, fontSize: '24px', color: '#f6ead0' }).setOrigin(0.5);
      rect.on('pointerover', () => on.point(i));
      rect.on('pointerdown', (p: Phaser.Input.Pointer) => {
        if (p.leftButtonDown()) on.choose(i);
      });
      this.buttons.push({ rect, label });
    });
    this.all = [this.veil, this.title, ...this.summary, this.hint, ...this.buttons.flatMap((b) => [b.rect, b.label])];
    for (const o of this.all) {
      (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(DEPTH);
      (o as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor(0);
    }
    this.objects = this.all;
    this.setVisible(false);
  }

  setVisible(on: boolean): void {
    this.visible = on;
    for (const o of this.all) o.setVisible(on);
    if (!on) this.clearEffect();
  }

  render(s: DeathScreenState, selected: number, summary: RunSummary | null): void {
    this.veil.setFillStyle(0x141a3c, s.veilAlpha);
    this.title.setAlpha(s.bannerAlpha);
    const lines = summary ? summaryLines(summary) : [];
    this.summary.forEach((t, i) => t.setText(lines[i] ?? '').setAlpha(s.summaryAlpha));
    this.hint.setAlpha(s.actionsAlpha);
    const interactive = s.actionsAlpha > 0.5;
    this.buttons.forEach(({ rect, label }, i) => {
      const on = i === selected;
      rect
        .setFillStyle(on ? 0x2f3570 : 0x1d2350, 0.92)
        .setStrokeStyle(on ? 2 : 1, on ? GOLD : GOLD_DIM, on ? 1 : 0.7)
        .setAlpha(s.actionsAlpha);
      label.setColor(on ? '#ffe7a8' : '#cfc3a6').setText(on ? `◆  ${DEATH_ITEMS[i].label}  ◆` : DEATH_ITEMS[i].label).setAlpha(s.actionsAlpha);
      if (rect.input) rect.input.enabled = interactive;
    });
    this.applyDesaturate(this.visible ? s.desaturate : 0);
  }

  /** Colour-matrix postFX on the world camera, WebGL only; the veil alone is enough on Canvas. */
  private applyDesaturate(amount: number): void {
    if (amount <= 0) {
      this.clearEffect();
      return;
    }
    if (this.scene.game.renderer.type !== Phaser.WEBGL) return;
    try {
      const cam = this.scene.cameras.main;
      if (!this.effect) this.effect = cam.postFX.addColorMatrix();
      this.effect.reset();
      this.effect.saturate(-amount, true);
    } catch (err) {
      console.warn('[death] desaturation unavailable', err);
      this.effect = null;
    }
  }

  private clearEffect(): void {
    if (!this.effect) return;
    // On scene shutdown the camera (and its postFX) may already be gone with the camera manager: nothing to clear.
    const main = this.scene.cameras?.main as Phaser.Cameras.Scene2D.Camera | undefined;
    if (!main) {
      this.effect = null;
      return;
    }
    try {
      main.postFX.remove(this.effect as unknown as Phaser.FX.Controller);
    } catch (err) {
      console.warn('[death] failed to clear desaturation', err);
    }
    this.effect = null;
  }
}
