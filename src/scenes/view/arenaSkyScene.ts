// src/scenes/view/arenaSkyScene.ts
// The sky beneath the arena (spec rework-visual-epico §5.6 "Fundo"): the dusk gradient, far mountains and embers of
// EpicBackdrop (no halo), five slow clouds, a horizon haze tinted toward the room's mist colour and, far on the
// horizon, the world's golden landmark: a tall luminous spire of light crowned by thin branching rays, breathing
// slowly. ArenaScene launches it under itself (its world camera is transparent, so the sky shows through void cells)
// and stops it on shutdown. Screen space, no input, presentation only.
import Phaser from 'phaser';
import type { ArenaTheme } from '../../visual/arena/arenaTheme';
import { EpicBackdrop } from './epicBackdrop';

export const ARENA_SKY_KEY = 'ArenaSky';

const W = 1280;
const H = 720;
const LIGHT = 0xffd98a;
const CORE = 0xfff0c8;
const GOLD = 0xf2b84d;
/** The landmark: base on the horizon, behind the mountains' haze; top high in the sky. */
const SPIRE = { x: 930, base: 590, top: 96 } as const;
/** Five cloud clusters: start x, height, drift speed (px/s), size. Fixed, so the sky never depends on a random draw. */
const CLOUDS = [
  { x: 120, y: 118, speed: 6, size: 1.1 },
  { x: 520, y: 210, speed: 9, size: 0.8 },
  { x: 860, y: 72, speed: 4, size: 1.3 },
  { x: 1120, y: 268, speed: 10, size: 0.7 },
  { x: 300, y: 330, speed: 7, size: 0.9 },
] as const;
/** Ellipses of one cloud, relative to its centre (dx, dy, w, h). */
const PUFFS = [
  [-60, 6, 120, 34],
  [-18, -8, 110, 46],
  [34, -2, 120, 40],
  [80, 8, 90, 28],
  [0, 12, 200, 26],
] as const;
const WRAP = 220;

export class ArenaSkyScene extends Phaser.Scene {
  private theme: ArenaTheme | null = null;
  private backdrop: EpicBackdrop | null = null;
  private haze: Phaser.GameObjects.Graphics | null = null;
  private landmark: Phaser.GameObjects.Graphics | null = null;
  private crown: Phaser.GameObjects.Graphics | null = null;
  private clouds: { g: Phaser.GameObjects.Graphics; x: number; y: number; speed: number }[] = [];

  constructor() {
    super({ key: ARENA_SKY_KEY });
  }

  /** Tints the horizon toward the room's mist colour; kept until the scene is (re)created if it is not running yet. */
  setTheme(theme: ArenaTheme): void {
    this.theme = theme;
    this.drawHaze();
  }

  create(): void {
    this.backdrop = new EpicBackdrop(this);
    const [sky, embers] = this.backdrop.objects as Phaser.GameObjects.Graphics[];
    sky.setDepth(0);
    this.landmark = this.add.graphics().setDepth(1).setBlendMode(Phaser.BlendModes.ADD);
    this.crown = this.add.graphics().setDepth(1).setBlendMode(Phaser.BlendModes.ADD);
    this.drawLandmark();
    this.haze = this.add.graphics().setDepth(2);
    this.drawHaze();
    this.clouds = CLOUDS.map((c) => {
      const g = this.add.graphics().setDepth(3);
      drawCloud(g, c.size);
      return { g, x: c.x, y: c.y, speed: c.speed };
    });
    embers.setDepth(4);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.backdrop = null;
      this.haze = null;
      this.landmark = null;
      this.crown = null;
      this.clouds = [];
    });
  }

  update(time: number, delta: number): void {
    this.backdrop?.update(time, delta);
    for (const c of this.clouds) {
      c.x += (c.speed * delta) / 1000;
      if (c.x > W + WRAP) c.x = -WRAP;
      c.g.setPosition(c.x, c.y);
    }
    // Breathing: the whole landmark swells and dims slowly; the crown answers a little later.
    const breath = Math.sin(time / 2400);
    this.landmark?.setAlpha(0.82 + 0.18 * breath);
    this.crown?.setAlpha(0.75 + 0.25 * Math.sin(time / 2400 - 0.9));
  }

  private drawHaze(): void {
    const g = this.haze;
    if (!g) return;
    g.clear();
    const mist = this.theme?.mistColor ?? 0xf6e7c8;
    // A veil rising from below the horizon, strongest at the bottom of the screen, and a bright horizon line.
    g.fillGradientStyle(mist, mist, mist, mist, 0, 0, 0.42, 0.42);
    g.fillRect(0, H * 0.58, W, H * 0.24);
    g.fillStyle(mist, 0.42);
    g.fillRect(0, H * 0.82, W, H * 0.18);
    g.fillStyle(mist, 0.12);
    g.fillRect(0, SPIRE.base - 40, W, 34);
    // Haze pooling around the landmark's foot.
    for (let i = 5; i >= 1; i--) {
      g.fillStyle(mist, 0.06);
      g.fillEllipse(SPIRE.x, SPIRE.base - 6, 90 * i, 18 * i);
    }
  }

  private drawLandmark(): void {
    const g = this.landmark;
    const c = this.crown;
    if (!g || !c) return;
    const { x, base, top } = SPIRE;
    const tall = base - top;
    // The glow column around the spire.
    for (let i = 6; i >= 1; i--) {
      g.fillStyle(GOLD, 0.04);
      g.fillEllipse(x, top + tall * 0.55, 26 * i, tall * (0.8 + 0.06 * i));
    }
    // The spire: a long tapered blade of light with a white-hot core.
    g.fillStyle(LIGHT, 0.55);
    g.fillPoints([new Phaser.Math.Vector2(x - 8, base), new Phaser.Math.Vector2(x + 8, base), new Phaser.Math.Vector2(x + 1.2, top), new Phaser.Math.Vector2(x - 1.2, top)], true);
    g.fillStyle(CORE, 0.7);
    g.fillTriangle(x - 2.5, base, x + 2.5, base, x, top - 14);
    // The crown: glow and thin rays branching outward and upward from the upper spire.
    const crownY = top + tall * 0.3;
    for (let i = 7; i >= 1; i--) {
      c.fillStyle(GOLD, 0.045);
      c.fillEllipse(x, crownY - 20, 70 * i, 46 * i);
    }
    const starts: [number, number, number][] = [
      // [height along the spire 0..1 from the top, angle offset from vertical, length]
      [0.42, -0.95, 92],
      [0.42, 0.95, 96],
      [0.3, -0.7, 104],
      [0.3, 0.72, 100],
      [0.18, -0.45, 96],
      [0.18, 0.48, 98],
      [0.06, -0.2, 70],
      [0.06, 0.22, 74],
    ];
    starts.forEach(([at, ang, len], i) => {
      branch(c, x, top + tall * at, -Math.PI / 2 + ang, len, 3, i);
    });
    // The very tip: a small star of light.
    c.fillStyle(CORE, 0.8);
    c.fillCircle(x, top - 4, 3);
    c.lineStyle(1, LIGHT, 0.5);
    c.lineBetween(x - 14, top - 4, x + 14, top - 4);
    c.lineBetween(x, top - 22, x, top + 12);
  }
}

/** One ray of the crown: a thin line that forks twice more, each fork shorter, with a glint at every tip. */
function branch(g: Phaser.GameObjects.Graphics, x0: number, y0: number, angle: number, len: number, depth: number, seed: number): void {
  const x1 = x0 + Math.cos(angle) * len;
  const y1 = y0 + Math.sin(angle) * len;
  // A wide faint gold glow under a thin bright ray, so the crown reads as light, not as bare branches.
  g.lineStyle(5 + 3 * depth, GOLD, 0.07);
  g.lineBetween(x0, y0, x1, y1);
  g.lineStyle(0.6 + 0.5 * depth, LIGHT, 0.2 + 0.1 * depth);
  g.lineBetween(x0, y0, x1, y1);
  if (depth <= 1) {
    g.fillStyle(CORE, 0.55);
    g.fillCircle(x1, y1, 1.6);
    g.fillStyle(GOLD, 0.12);
    g.fillCircle(x1, y1, 6);
    return;
  }
  // Forks lean up toward the sky; small fixed asymmetries keep the crown from looking mechanical.
  const lean = angle < -Math.PI / 2 ? 0.08 : -0.08;
  const spread = 0.34 + 0.06 * Math.sin(seed * 2.3 + depth);
  const k = 0.62 + 0.05 * Math.cos(seed * 1.7 + depth);
  branch(g, x1, y1, angle - spread + lean, len * k, depth - 1, seed + 1);
  branch(g, x1, y1, angle + spread + lean, len * k, depth - 1, seed + 2);
}

/** A soft dusk cloud: lit puffs on top, a warmer shaded underside. */
function drawCloud(g: Phaser.GameObjects.Graphics, size: number): void {
  for (const [dx, dy, w, h] of PUFFS) {
    g.fillStyle(0xc99aa8, 0.16);
    g.fillEllipse(dx * size, (dy + 8) * size, w * size, h * size);
  }
  for (const [dx, dy, w, h] of PUFFS) {
    g.fillStyle(0xf7e4d2, 0.22);
    g.fillEllipse(dx * size, dy * size, w * size * 0.92, h * size * 0.8);
  }
}
