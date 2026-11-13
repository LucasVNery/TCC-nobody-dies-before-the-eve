// src/scenes/LoadingScene.ts
// The loading curtain: a scene that always runs above the others and is invisible until covered. It hides the
// switch between the menu and the arena (both ways) and the arena's own loading, so the screen never sits still.
//
// Art direction (spec rework-visual-epico §3): epic and luminous, not dark. A dusk sky going from deep blue to a
// warm gold horizon, a great golden halo, two rune rings turning against each other around a sword, embers
// rising, a serif title and a rotating line. Presentation only: it reads no game state and logs nothing.
import Phaser from 'phaser';
import { LoaderModel, loaderLine, type LoaderKind } from '../visual/loader/loaderModel';
import { EpicBackdrop } from './view/epicBackdrop';

export const LOADING_SCENE_KEY = 'LoadingScene';

const CX = 640;
const CY = 300;
const SERIF = 'Georgia, "Times New Roman", serif';
const GOLD = 0xf2c46d;
const GOLD_LIGHT = 0xffe7a8;

export class LoadingScene extends Phaser.Scene {
  private readonly model = new LoaderModel();
  private root!: Phaser.GameObjects.Container;
  private backdrop!: EpicBackdrop;
  private art!: Phaser.GameObjects.Graphics;
  private title!: Phaser.GameObjects.Text;
  private line!: Phaser.GameObjects.Text;
  private progress: number | null = null;
  private shownProgress = 0;
  private waiting: Array<() => void> = [];
  /** release() came before create() (the menu is created first on boot). */
  private releasedEarly = false;

  constructor() {
    // Active from boot and last in the scene list, so it is drawn above every other scene.
    super({ key: LOADING_SCENE_KEY, active: true });
  }

  create(): void {
    this.backdrop = new EpicBackdrop(this, { halo: { x: CX, y: CY } });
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
    this.root = this.add.container(0, 0, [...this.backdrop.objects, this.art, this.title, this.line]).setVisible(false).setAlpha(0);
    // The game opens behind the curtain. The menu is created before this scene and releases it from its own
    // create(), which then found no curtain yet: that release was kept and is applied now.
    this.model.cover(performance.now(), 'boot', true);
    if (this.releasedEarly) this.release();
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
    if (!this.root) {
      this.releasedEarly = true; // before create(): see the boot cover there
      return;
    }
    this.progress = this.progress === null ? null : 1;
    this.model.release(performance.now());
  }

  /** True while the scene underneath must not advance (curtain up, not fading out yet). */
  holding(): boolean {
    return this.model.holding(performance.now());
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
    this.backdrop.update(now, delta);
    this.drawArt(t, delta);
  }

  private drawArt(t: number, delta: number): void {
    const g = this.art;
    g.clear();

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
}

/** The curtain of this game (the LoadingScene instance). */
export function loadingCurtain(scene: Phaser.Scene): LoadingScene {
  return scene.scene.get(LOADING_SCENE_KEY) as LoadingScene;
}
