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

  /**
   * The arena far away on the horizon: a flattened stone platform, a row of pillars (some broken, as ruins) along
   * its back edges, and a brazier at each side whose warm glow flickers.
   */
  private drawFarArena(g: Phaser.GameObjects.Graphics, nowMs: number): void {
    const cx = 640;
    const cy = 642;
    const hw = 180;
    const hh = 30;
    const V = Phaser.Math.Vector2;
    const left = new V(cx - hw, cy);
    const top = new V(cx, cy - hh);
    const right = new V(cx + hw, cy);
    const bottom = new V(cx, cy + hh);
    // The platform's thickness first (a darker rim under the front edges), then its top face.
    g.fillStyle(0x9c8f78, 1);
    g.fillPoints([left, bottom, right, new V(right.x, right.y + 12), new V(bottom.x, bottom.y + 12), new V(left.x, left.y + 12)], true);
    g.fillStyle(0xd9cdb4, 1);
    g.fillPoints([left, top, right, bottom], true);
    g.lineStyle(1, 0xb8a98c, 0.8);
    g.strokePoints([new V(cx - hw * 0.5, cy), new V(cx, cy - hh * 0.5), new V(cx + hw * 0.5, cy), new V(cx, cy + hh * 0.5)], true);
    // Pillars along the two back edges; every third one is broken.
    const heights = [46, 30, 52, 48, 22, 50, 44, 28];
    for (let i = 0; i < heights.length; i++) {
      const k = (i + 0.5) / heights.length;
      const p = k < 0.5 ? new V(left.x + (top.x - left.x) * k * 2, left.y + (top.y - left.y) * k * 2) : new V(top.x + (right.x - top.x) * (k - 0.5) * 2, top.y + (right.y - top.y) * (k - 0.5) * 2);
      const h = heights[i];
      g.fillStyle(0xcfc2a6, 1);
      g.fillRect(p.x - 3, p.y - h, 6, h);
      g.fillStyle(0xa89a7e, 1);
      g.fillRect(p.x + 1, p.y - h, 2, h);
      if (i % 3 !== 1) {
        g.fillStyle(0xe4d8bf, 1);
        g.fillRect(p.x - 5, p.y - h - 3, 10, 3);
      }
    }
    // Braziers at the side corners.
    for (const [bx, phase] of [[left.x + 10, 0], [right.x - 10, 1.7]] as const) {
      const flicker = 0.75 + 0.25 * Math.sin(nowMs / 140 + phase) * Math.sin(nowMs / 230 + phase * 2);
      for (let r = 4; r >= 1; r--) {
        g.fillStyle(0xffb347, 0.08 * flicker);
        g.fillCircle(bx, cy - 14, 8 * r * flicker);
      }
      g.fillStyle(0xffd27a, 0.95);
      g.fillCircle(bx, cy - 14, 3.5 * flicker);
      g.fillStyle(0x6b5a44, 1);
      g.fillRect(bx - 2, cy - 11, 4, 11);
    }
  }
}
