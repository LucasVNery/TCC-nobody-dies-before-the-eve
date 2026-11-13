// src/scenes/view/epicBackdrop.ts
// The epic backdrop shared by the loading curtain and the menu (spec rework-visual-epico §3): a dusk sky going from
// deep blue to a warm gold horizon, far mountains, an optional great golden halo with slow light rays, and embers
// rising. Presentation only; nothing here is interactive, so it never takes input from what is drawn above it.
import Phaser from 'phaser';
import { emberAlpha, spawnEmber, stepEmbers, type Ember } from '../../visual/backdrop/embers';

const W = 1280;
const H = 720;
const GOLD = 0xf2c46d;
const GOLD_LIGHT = 0xffe7a8;
const SKY_TOP = 0x18204a;
const SKY_MID = 0x3a3f7a;
const HORIZON = 0xe6a35c;
const EMBERS = 46;
const rand = (): number => Math.random();

export interface BackdropOptions {
  /** Centre of the great halo and its rays; none without it. */
  halo?: { x: number; y: number };
  /** The arena seen far away on the horizon (the menu). */
  farArena?: boolean;
}

export class EpicBackdrop {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly sky: Phaser.GameObjects.Graphics;
  private readonly live: Phaser.GameObjects.Graphics;
  private readonly embers: Ember[] = [];

  constructor(scene: Phaser.Scene, private readonly opts: BackdropOptions = {}) {
    this.sky = scene.add.graphics();
    this.drawSky();
    this.live = scene.add.graphics();
    this.objects = [this.sky, this.live];
    for (let i = 0; i < EMBERS; i++) this.embers.push(spawnEmber(rand, W, H, true));
  }

  setVisible(on: boolean): void {
    this.sky.setVisible(on);
    this.live.setVisible(on);
  }

  /** Once per frame. */
  update(nowMs: number, deltaMs: number): void {
    const g = this.live;
    g.clear();
    const halo = this.opts.halo;
    if (halo) {
      // The great halo: stacked soft discs, breathing slowly; rays fanning out, turning very slowly.
      const breath = 1 + 0.04 * Math.sin(nowMs / 900);
      for (let i = 8; i >= 1; i--) {
        g.fillStyle(GOLD_LIGHT, 0.035);
        g.fillCircle(halo.x, halo.y, 34 * i * breath);
      }
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + nowMs / 9000;
        const len = 230 + 40 * Math.sin(nowMs / 600 + i);
        g.lineStyle(2, GOLD_LIGHT, 0.08);
        g.lineBetween(halo.x + Math.cos(a) * 120, halo.y + Math.sin(a) * 120, halo.x + Math.cos(a) * len, halo.y + Math.sin(a) * len);
      }
    }
    if (this.opts.farArena) this.drawFarArena(g, nowMs);
    stepEmbers(this.embers, deltaMs, rand, W, H);
    for (const e of this.embers) {
      g.fillStyle(e.size > 2.4 ? GOLD_LIGHT : GOLD, 0.75 * emberAlpha(e, H));
      g.fillCircle(e.x + Math.sin(nowMs / 900 + e.phase) * e.sway, e.y, e.size);
    }
  }

  private drawSky(): void {
    const g = this.sky;
    g.fillGradientStyle(SKY_TOP, SKY_TOP, SKY_MID, SKY_MID, 1);
    g.fillRect(0, 0, W, H * 0.55);
    g.fillGradientStyle(SKY_MID, SKY_MID, HORIZON, HORIZON, 1);
    g.fillRect(0, H * 0.55, W, H * 0.45);
    // Far mountains, a soft silhouette against the horizon.
    g.fillStyle(0x2a2d5c, 0.55);
    g.beginPath();
    g.moveTo(0, H);
    const peaks = [0, 610, 140, 540, 300, 600, 470, 520, 640, 585, 820, 515, 980, 590, 1140, 535, 1280, 600];
    for (let i = 0; i < peaks.length; i += 2) g.lineTo(peaks[i], peaks[i + 1]);
    g.lineTo(W, H);
    g.closePath();
    g.fillPath();
  }

  /** Drawn in Task 3 of the menu plan. */
  private drawFarArena(_g: Phaser.GameObjects.Graphics, _nowMs: number): void {}
}
