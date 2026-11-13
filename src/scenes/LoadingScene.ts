// src/scenes/LoadingScene.ts
// The loading curtain: a scene that always runs above the others and is invisible until covered. It hides the
// switch between the menu and the arena (both ways) and the arena's own loading, so the screen never sits still.
//
// Art direction (spec rework-visual-epico §3): epic and luminous, not dark. A dusk sky going from deep blue to a
// warm gold horizon, a great golden halo, two rune rings turning against each other around a sword, embers
// rising, a serif title and a rotating line. Presentation only: it reads no game state and logs nothing.
import Phaser from 'phaser';
import { LoaderModel, loaderLine, type LoaderKind } from '../visual/loader/loaderModel';

export const LOADING_SCENE_KEY = 'LoadingScene';

const W = 1280;
const H = 720;
const CX = W / 2;
const CY = 300;
const SERIF = 'Georgia, "Times New Roman", serif';
const GOLD = 0xf2c46d;
const GOLD_LIGHT = 0xffe7a8;
const SKY_TOP = 0x18204a;
const SKY_MID = 0x3a3f7a;
const HORIZON = 0xe6a35c;
const EMBERS = 46;

interface Ember {
  x: number;
  y: number;
  speed: number;
  sway: number;
  phase: number;
  size: number;
}

export class LoadingScene extends Phaser.Scene {
  private readonly model = new LoaderModel();
  private root!: Phaser.GameObjects.Container;
  private sky!: Phaser.GameObjects.Graphics;
  private art!: Phaser.GameObjects.Graphics;
  private title!: Phaser.GameObjects.Text;
  private line!: Phaser.GameObjects.Text;
  private embers: Ember[] = [];
  private progress: number | null = null;
  private shownProgress = 0;
  private waiting: Array<() => void> = [];

  constructor() {
    // Active from boot and last in the scene list, so it is drawn above every other scene.
    super({ key: LOADING_SCENE_KEY, active: true });
  }

  create(): void {
    this.sky = this.add.graphics();
    this.drawSky();
    this.art = this.add.graphics();
    this.title = this.add
      .text(CX, 520, 'ARENA ADAPTATIVA', { fontFamily: SERIF, fontSize: '44px', color: '#ffe7a8', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setLetterSpacing(10)
      .setShadow(0, 0, '#f2c46d', 18, false, true);
    this.line = this.add
      .text(CX, 578, '', { fontFamily: SERIF, fontSize: '20px', color: '#f6ead0', fontStyle: 'italic' })
      .setOrigin(0.5)
      .setShadow(0, 2, '#1b1d3a', 6, false, true);
    this.root = this.add.container(0, 0, [this.sky, this.art, this.title, this.line]).setVisible(false).setAlpha(0);
    for (let i = 0; i < EMBERS; i++) this.embers.push(this.newEmber(true));
  }

  /** Brings the curtain up; resolves once it is opaque (the scene underneath can be swapped unseen). */
  cover(kind: LoaderKind): Promise<void> {
    const now = performance.now();
    this.model.cover(now, kind);
    this.progress = null;
    this.shownProgress = 0;
    this.scene.bringToTop();
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  /** The new scene is ready: the curtain goes down (after its minimum time on screen). */
  release(): void {
    this.progress = this.progress === null ? null : 1;
    this.model.release(performance.now());
  }

  /** 0..1 when the loading has a known progress; null for an open-ended wait (the bar shimmers instead). */
  setProgress(p: number | null): void {
    this.progress = p === null ? null : Math.min(1, Math.max(0, p));
  }

  update(_time: number, delta: number): void {
    const now = performance.now();
    if (this.waiting.length > 0 && this.model.covered(now)) {
      const done = this.waiting;
      this.waiting = [];
      for (const resolve of done) resolve();
    }
    if (!this.model.active(now)) {
      if (this.root.visible) this.root.setVisible(false);
      return;
    }
    this.root.setVisible(true).setAlpha(this.model.alpha(now));
    const t = this.model.elapsed(now);
    this.line.setText(`${loaderLine(this.model.kind, t)}${'.'.repeat(1 + (Math.floor(t / 400) % 3))}`);
    this.title.setAlpha(0.85 + 0.15 * Math.sin(t / 700));
    this.drawArt(t, delta);
  }

  private drawSky(): void {
    const g = this.sky;
    // Two bands: deep blue to violet, violet to the gold horizon.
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

  private drawArt(t: number, delta: number): void {
    const g = this.art;
    g.clear();

    // The great halo: stacked soft discs, breathing slowly.
    const breath = 1 + 0.04 * Math.sin(t / 900);
    for (let i = 8; i >= 1; i--) {
      g.fillStyle(GOLD_LIGHT, 0.035);
      g.fillCircle(CX, CY, 34 * i * breath);
    }

    // Light rays fanning out from the halo, turning very slowly.
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + t / 9000;
      const len = 230 + 40 * Math.sin(t / 600 + i);
      g.lineStyle(2, GOLD_LIGHT, 0.08);
      g.lineBetween(CX + Math.cos(a) * 120, CY + Math.sin(a) * 120, CX + Math.cos(a) * len, CY + Math.sin(a) * len);
    }

    // Outer rune ring: dashed arcs turning one way.
    this.ring(g, 150, 24, 0.55, t / 2400, 3, 0.9);
    // Inner ring: finer marks, turning the other way, with diamonds at the quarters.
    this.ring(g, 118, 40, 0.35, -t / 1700, 2, 0.7);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 - t / 1700;
      this.diamond(g, CX + Math.cos(a) * 118, CY + Math.sin(a) * 118, 7, GOLD_LIGHT, 1);
    }

    // The sword at the center, upright, with a glint running up the blade.
    this.sword(g, t);

    // Embers rising.
    for (const e of this.embers) {
      e.y -= (e.speed * delta) / 1000;
      if (e.y < -10) Object.assign(e, this.newEmber(false));
      const x = e.x + Math.sin(t / 900 + e.phase) * e.sway;
      const fade = Math.min(1, (H - e.y) / 120) * Math.min(1, e.y / 160);
      g.fillStyle(e.size > 2.4 ? GOLD_LIGHT : GOLD, 0.75 * fade);
      g.fillCircle(x, e.y, e.size);
    }

    // The bar: a thin gold line, filled by the known progress, or a shimmer running across it.
    const barW = 420;
    const bx = CX - barW / 2;
    const by = 622;
    g.fillStyle(0x1b1d3a, 0.45);
    g.fillRect(bx, by, barW, 3);
    if (this.progress !== null) {
      this.shownProgress += (this.progress - this.shownProgress) * Math.min(1, delta / 120);
      g.fillStyle(GOLD, 0.95);
      g.fillRect(bx, by, barW * this.shownProgress, 3);
    } else {
      const head = ((t / 1400) % 1) * (barW + 120) - 60;
      g.fillStyle(GOLD, 0.95);
      g.fillRect(bx + Math.max(0, head), by, Math.max(0, Math.min(barW, head + 120) - Math.max(0, head)), 3);
    }
    this.diamond(g, bx - 12, by + 1.5, 5, GOLD, 0.9);
    this.diamond(g, bx + barW + 12, by + 1.5, 5, GOLD, 0.9);
  }

  private ring(g: Phaser.GameObjects.Graphics, r: number, marks: number, fill: number, turn: number, width: number, alpha: number): void {
    const step = (Math.PI * 2) / marks;
    g.lineStyle(width, GOLD, alpha);
    for (let i = 0; i < marks; i++) {
      const a0 = turn + i * step;
      g.beginPath();
      g.arc(CX, CY, r, a0, a0 + step * fill);
      g.strokePath();
    }
  }

  private diamond(g: Phaser.GameObjects.Graphics, x: number, y: number, s: number, color: number, alpha: number): void {
    g.fillStyle(color, alpha);
    g.fillPoints([new Phaser.Math.Vector2(x, y - s), new Phaser.Math.Vector2(x + s * 0.7, y), new Phaser.Math.Vector2(x, y + s), new Phaser.Math.Vector2(x - s * 0.7, y)], true);
  }

  private sword(g: Phaser.GameObjects.Graphics, t: number): void {
    const V = Phaser.Math.Vector2;
    const tip = CY - 92;
    const guard = CY + 34;
    // Blade.
    g.fillStyle(GOLD_LIGHT, 0.95);
    g.fillPoints([new V(CX, tip), new V(CX + 9, tip + 22), new V(CX + 9, guard), new V(CX - 9, guard), new V(CX - 9, tip + 22)], true);
    // Fuller (the groove down the middle).
    g.lineStyle(2, GOLD, 0.9);
    g.lineBetween(CX, tip + 26, CX, guard - 6);
    // Glint running up the blade.
    const k = (t / 1600) % 1;
    const gy = guard - (guard - tip) * k;
    g.fillStyle(0xffffff, 0.8 * Math.sin(Math.PI * k));
    g.fillCircle(CX, gy, 5);
    // Cross-guard, grip and pommel.
    g.fillStyle(GOLD, 1);
    g.fillRect(CX - 38, guard, 76, 8);
    this.diamond(g, CX - 42, guard + 4, 7, GOLD, 1);
    this.diamond(g, CX + 42, guard + 4, 7, GOLD, 1);
    g.fillStyle(0x6b4a2b, 1);
    g.fillRect(CX - 5, guard + 8, 10, 34);
    this.diamond(g, CX, guard + 50, 9, GOLD, 1);
  }

  private newEmber(anywhere: boolean): Ember {
    return {
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : H + Math.random() * 40,
      speed: 18 + Math.random() * 40,
      sway: 6 + Math.random() * 18,
      phase: Math.random() * Math.PI * 2,
      size: 1 + Math.random() * 2.2,
    };
  }
}

/** The curtain of this game (the LoadingScene instance). */
export function loadingCurtain(scene: Phaser.Scene): LoadingScene {
  return scene.scene.get(LOADING_SCENE_KEY) as LoadingScene;
}
