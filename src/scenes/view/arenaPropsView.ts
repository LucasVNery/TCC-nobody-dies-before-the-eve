// src/scenes/view/arenaPropsView.ts
// The ruins around the arena (spec rework-visual-epico §5.6): pillars, broken pillars, arches, low walls, braziers
// and banners, drawn with Graphics at the positions placeProps chose. Each prop is its own Graphics so it sorts with
// the characters by world x + y like every sprite (a pillar behind the player draws behind, one in front draws in
// front). Static props are drawn once per room; only the brazier flames and the banner cloth are redrawn per frame.
// The Graphics come from a pool created before CameraRig.attach (so the UI camera ignores them); a pool that has to
// grow copies the camera filter of the first one. Presentation only: nothing here reads or writes the simulation.
import Phaser from 'phaser';
import type { AABB } from '../../combat/types';
import type { ArenaTheme } from '../../visual/arena/arenaTheme';
import type { Prop } from '../../visual/arena/arenaProps';
import { GROUND_PROJECTION, screenDepth, toScreen } from '../../visual/groundProjection';

/** Graphics made at construction: about twice the props of a room (≈ 40), so the pool rarely grows. */
const POOL_START = 96;
/** Banner cloth colours: deep blue-violet with gold heraldry (never the blocking blue 0x2196f3). */
const BANNER_CLOTH = 0x3b2c6e;
const BANNER_CLOTH_DARK = 0x2a1f52;
const GOLD = 0xd9ab4a;
const BRONZE = 0x6b5638;
const BRONZE_DARK = 0x4a3b27;

type Pt = { x: number; y: number };

/** Multiplies a colour's channels by k (0..1 darkens). */
function shade(color: number, k: number): number {
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((color >> s) & 0xff) * k)));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Mixes a toward b by t (0..1). */
function mix(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 0xff) * (1 - t) + ((b >> s) & 0xff) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Screen offset of a world offset (the projection is linear, so it maps offsets too). */
function off(dx: number, dy: number): Pt {
  return toScreen({ x: dx, y: dy }, GROUND_PROJECTION);
}

interface Stone {
  top: number;
  left: number;
  right: number;
  line: number;
}

function stoneOf(theme: ArenaTheme, variant: number): Stone {
  // Props stand in the same stone as the floor, a touch warmer toward the edge tint; variants shift the shade.
  const base = mix(theme.floorTint, theme.edgeTint, 0.25 + 0.08 * (variant % 2));
  return { top: mix(base, 0xffffff, 0.25), left: base, right: shade(base, 0.72), line: shade(theme.edgeTint, 0.62) };
}

/**
 * A box standing on the ground at (cx, cy) on screen, with world half-extents ax (along x) and ay (along y), from
 * height z0 to z1 (screen px). Draws the two faces toward the viewer and the top.
 */
function box(g: Phaser.GameObjects.Graphics, cx: number, cy: number, ax: number, ay: number, z0: number, z1: number, s: Stone): void {
  const n = off(-ax, -ay);
  const e = off(ax, -ay);
  const so = off(ax, ay);
  const w = off(-ax, ay);
  const at = (p: Pt, z: number) => new Phaser.Math.Vector2(cx + p.x, cy + p.y - z);
  g.fillStyle(s.left, 1);
  g.fillPoints([at(w, z0), at(so, z0), at(so, z1), at(w, z1)], true);
  g.fillStyle(s.right, 1);
  g.fillPoints([at(so, z0), at(e, z0), at(e, z1), at(so, z1)], true);
  g.fillStyle(s.top, 1);
  g.fillPoints([at(n, z1), at(e, z1), at(so, z1), at(w, z1)], true);
  g.lineStyle(1, s.line, 0.55);
  g.strokePoints([at(w, z1), at(n, z1), at(e, z1), at(so, z1)], true);
  g.lineBetween(cx + so.x, cy + so.y - z0, cx + so.x, cy + so.y - z1);
}

/** Soft contact shadow under a prop. */
function groundShadow(g: Phaser.GameObjects.Graphics, w: number, h: number): void {
  g.fillStyle(0x2a2018, 0.16);
  g.fillEllipse(4, 2, w * 1.25, h * 1.25);
  g.fillStyle(0x2a2018, 0.14);
  g.fillEllipse(2, 1, w, h);
}

/** Pillar shaft height by variant (a banner reads it from its pillar). */
function pillarHeight(variant: number): number {
  return 104 + 10 * variant;
}

/** A fluted round shaft from z0 to z1, radius r (screen px), lit from the left. */
function shaft(g: Phaser.GameObjects.Graphics, r: number, z0: number, z1: number, s: Stone): void {
  g.fillStyle(s.left, 1);
  g.fillRect(-r, -z1, r, z1 - z0);
  g.fillStyle(s.right, 1);
  g.fillRect(0, -z1, r, z1 - z0);
  g.fillStyle(s.top, 1);
  g.fillRect(-r * 0.7, -z1, r * 0.35, z1 - z0);
  g.fillStyle(s.left, 1);
  g.fillEllipse(0, -z0, 2 * r, r);
  g.lineStyle(1, s.line, 0.35);
  for (const fx of [-0.45, 0.15, 0.6]) g.lineBetween(r * fx, -z1 + 2, r * fx, -z0 - 1);
}

function drawPillar(g: Phaser.GameObjects.Graphics, p: Prop, s: Stone): void {
  const h = pillarHeight(p.variant);
  groundShadow(g, 46, 20);
  box(g, 0, 0, 22, 22, 0, 9, s);
  shaft(g, 11, 9, h - 10, s);
  box(g, 0, 0, 20, 20, h - 10, h - 4, s);
  box(g, 0, 0, 24, 24, h - 4, h, s);
}

function drawBrokenPillar(g: Phaser.GameObjects.Graphics, p: Prop, s: Stone): void {
  const h = 30 + 6 * p.variant;
  groundShadow(g, 44, 18);
  box(g, 0, 0, 22, 22, 0, 9, s);
  shaft(g, 11, 9, h, s);
  // Jagged break across the top.
  const jag = [-11, -h + 2, -6, -h - 7, -1, -h - 1, 4, -h - 10, 8, -h - 3, 11, -h + 1];
  g.fillStyle(s.top, 1);
  g.beginPath();
  g.moveTo(-11, -h + 4);
  for (let i = 0; i < jag.length; i += 2) g.lineTo(jag[i], jag[i + 1]);
  g.lineTo(11, -h + 4);
  g.closePath();
  g.fillPath();
  // A fallen drum beside it, on the ground.
  const side = p.variant % 2 === 0 ? 1 : -1;
  const d = off(26 * side, -10 * side);
  box(g, d.x, d.y, 9, 9, 0, 8, s);
}

/** Arches span along the side they stand on: along world x above the arena, along world y on its left. */
function drawArch(g: Phaser.GameObjects.Graphics, p: Prop, s: Stone, bounds: AABB): void {
  const alongX = p.y < bounds.y;
  const span = 50;
  const h = 96 + 6 * p.variant;
  const a = alongX ? off(-span, 0) : off(0, -span);
  const b = alongX ? off(span, 0) : off(0, span);
  groundShadow(g, 120, 36);
  for (const q of [a, b]) {
    box(g, q.x, q.y, 12, 12, 0, 8, s);
    box(g, q.x, q.y, 9, 9, 8, h, s);
  }
  // The curved soffit: a thick stone curve between the two post tops, rising toward the middle.
  const pts: Phaser.Math.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const rise = Math.sin(Math.PI * t) * 26;
    pts.push(new Phaser.Math.Vector2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - h + 6 - rise));
  }
  g.lineStyle(12, s.right, 1);
  g.strokePoints(pts, false);
  g.lineStyle(7, s.left, 1);
  g.strokePoints(pts, false);
  // The lintel over it.
  const ax = alongX ? span + 14 : 10;
  const ay = alongX ? 10 : span + 14;
  box(g, 0, 0, ax, ay, h + 20, h + 32, s);
  // Keystone in gold-touched stone.
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  g.fillStyle(mix(s.top, GOLD, 0.35), 1);
  g.fillTriangle(mid.x - 6, mid.y - h - 20, mid.x + 6, mid.y - h - 20, mid.x, mid.y - h - 6);
}

/** Low walls run along the front side they stand on: along world x below the arena, along world y on its right. */
function drawWall(g: Phaser.GameObjects.Graphics, p: Prop, s: Stone, bounds: AABB): void {
  const alongX = p.y > bounds.y + bounds.height;
  const h = 16 + 3 * (p.variant % 3);
  const ax = alongX ? 40 : 11;
  const ay = alongX ? 11 : 40;
  groundShadow(g, 70, 26);
  box(g, 0, 0, ax, ay, 0, h, s);
  // Broken variants lose a block at one end and leave rubble.
  if (p.variant >= 2) {
    const d = alongX ? off(46, 14) : off(14, 46);
    box(g, d.x, d.y, 8, 8, 0, 6, s);
    const e = alongX ? off(56, -4) : off(-4, 56);
    box(g, e.x, e.y, 5, 5, 0, 4, s);
  } else {
    const cap = { ...s, top: mix(s.top, 0xffffff, 0.2) };
    box(g, 0, 0, ax - 3, ay - 3, h, h + 3, cap);
  }
}

/** Brazier stand and bowl; the flame is the animated part. */
const BRAZIER_BOWL_Z = 40;
function drawBrazier(g: Phaser.GameObjects.Graphics, s: Stone): void {
  groundShadow(g, 40, 18);
  box(g, 0, 0, 16, 16, 0, 7, s);
  // Three legs.
  g.lineStyle(3, BRONZE_DARK, 1);
  for (const [lx, ly] of [[-12, 2], [12, 2], [0, 7]] as const) g.lineBetween(lx, ly - 7, lx * 0.4, -BRAZIER_BOWL_Z + 4);
  g.fillStyle(BRONZE, 1);
  g.fillRect(-3, -BRAZIER_BOWL_Z + 2, 6, BRAZIER_BOWL_Z - 10);
  // The bowl: a half disc with a gold rim.
  g.fillStyle(BRONZE_DARK, 1);
  g.fillEllipse(0, -BRAZIER_BOWL_Z + 2, 34, 18);
  g.fillStyle(BRONZE, 1);
  g.beginPath();
  g.arc(0, -BRAZIER_BOWL_Z, 17, 0, Math.PI, false);
  g.closePath();
  g.fillPath();
  g.lineStyle(2, GOLD, 1);
  g.strokeEllipse(0, -BRAZIER_BOWL_Z, 34, 12);
  g.fillStyle(0x2b1d10, 1);
  g.fillEllipse(0, -BRAZIER_BOWL_Z, 30, 9);
}

/** Flame in the theme's light colour: soft additive glow, a flickering tongue and a white-hot core. */
function drawFlame(g: Phaser.GameObjects.Graphics, light: number, now: number, phase: number): void {
  g.clear();
  const f = 0.8 + 0.2 * Math.sin(now / 130 + phase) * Math.sin(now / 210 + phase * 1.7);
  const sway = 2.5 * Math.sin(now / 260 + phase);
  const y = -BRAZIER_BOWL_Z;
  // Light pool on the ground and halo around the bowl.
  g.fillStyle(light, 0.05 * f);
  g.fillEllipse(0, 0, 150 * f, 70 * f);
  for (let r = 4; r >= 1; r--) {
    g.fillStyle(light, 0.06 * f);
    g.fillCircle(0, y - 10, 13 * r * f);
  }
  // The tongue: stacked triangles narrowing upward.
  const hgt = 30 * f;
  g.fillStyle(light, 0.75);
  g.fillTriangle(-11, y, 11, y, sway, y - hgt);
  g.fillStyle(mix(light, 0xffffff, 0.45), 0.85);
  g.fillTriangle(-6, y, 6, y, sway * 0.6, y - hgt * 0.7);
  g.fillStyle(0xffffff, 0.8);
  g.fillEllipse(0, y - 3, 9, 6);
  // A few sparks rising.
  for (let i = 0; i < 3; i++) {
    const t = ((now / 900 + i / 3 + phase) % 1 + 1) % 1;
    g.fillStyle(mix(light, 0xffffff, 0.3), 0.8 * (1 - t));
    g.fillCircle(sway + Math.sin(t * 9 + i) * 5, y - hgt - t * 34, 1.6);
  }
}

/** Banner hanging from the front of its pillar, its cloth swaying slowly. */
function drawBanner(g: Phaser.GameObjects.Graphics, pillarH: number, now: number, phase: number): void {
  g.clear();
  const top = -pillarH + 18;
  const len = 58;
  const w = 13;
  const sway = Math.sin(now / 900 + phase) * 3;
  const sway2 = Math.sin(now / 650 + phase * 1.3) * 1.5;
  // Crossbar.
  g.fillStyle(GOLD, 1);
  g.fillRect(-w - 4, top - 3, 2 * (w + 4), 3);
  g.fillCircle(-w - 4, top - 1.5, 2.5);
  g.fillCircle(w + 4, top - 1.5, 2.5);
  // Cloth with a swallowtail, its lower corners following the sway.
  const P = Phaser.Math.Vector2;
  const cloth = [
    new P(-w, top),
    new P(w, top),
    new P(w + sway * 0.6, top + len * 0.6 + sway2),
    new P(w + sway, top + len),
    new P(sway, top + len - 12),
    new P(-w + sway, top + len),
    new P(-w + sway * 0.6, top + len * 0.6 - sway2),
  ];
  g.fillStyle(BANNER_CLOTH, 1);
  g.fillPoints(cloth, true);
  g.fillStyle(BANNER_CLOTH_DARK, 1);
  g.fillPoints([cloth[1], cloth[2], cloth[3], new P(w * 0.4 + sway, top + len - 5), new P(w * 0.4, top)], true);
  g.lineStyle(1.5, GOLD, 0.95);
  g.strokePoints(cloth, true);
  // Heraldry: a gold sun with a ray crown.
  const cx = sway * 0.35;
  const cy = top + len * 0.38;
  g.fillStyle(GOLD, 1);
  g.fillCircle(cx, cy, 4);
  g.lineStyle(1, GOLD, 0.9);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.lineBetween(cx + Math.cos(a) * 5.5, cy + Math.sin(a) * 5.5, cx + Math.cos(a) * 8.5, cy + Math.sin(a) * 8.5);
  }
  g.fillRect(-w + 3 + sway * 0.2, top + 4, 2 * w - 6, 1.5);
}

interface Animated {
  g: Phaser.GameObjects.Graphics;
  kind: 'flame' | 'banner';
  phase: number;
  pillarH: number;
}

export class ArenaPropsView {
  private readonly pool: Phaser.GameObjects.Graphics[] = [];
  private used = 0;
  private animated: Animated[] = [];
  private light = 0xffc66b;

  constructor(private readonly scene: Phaser.Scene, private readonly bounds: AABB) {
    for (let i = 0; i < POOL_START; i++) this.pool.push(this.make());
  }

  /** Redraws every prop of a room (on room change only). */
  rebuild(props: readonly Prop[], theme: ArenaTheme): void {
    for (let i = 0; i < this.used; i++) {
      const g = this.pool[i];
      g.clear();
      g.setVisible(false);
      g.setBlendMode(Phaser.BlendModes.NORMAL);
    }
    this.used = 0;
    this.animated = [];
    this.light = theme.lightColor;
    const pillarH = new Map<string, number>();
    for (const p of props) if (p.kind === 'pillar') pillarH.set(`${p.x},${p.y}`, pillarHeight(p.variant));

    props.forEach((p, i) => {
      const at = toScreen(p, GROUND_PROJECTION);
      const depth = screenDepth(p, GROUND_PROJECTION);
      const s = stoneOf(theme, p.variant);
      if (p.kind === 'banner') {
        // Same cell as its pillar: drawn just after it.
        const g = this.take(at, depth + 0.5);
        this.animated.push({ g, kind: 'banner', phase: i * 1.37, pillarH: pillarH.get(`${p.x},${p.y}`) ?? pillarHeight(0) });
        return;
      }
      const g = this.take(at, depth);
      if (p.kind === 'pillar') drawPillar(g, p, s);
      else if (p.kind === 'pillar_broken') drawBrokenPillar(g, p, s);
      else if (p.kind === 'arch') drawArch(g, p, s, this.bounds);
      else if (p.kind === 'wall_low') drawWall(g, p, s, this.bounds);
      else if (p.kind === 'brazier') {
        drawBrazier(g, s);
        const flame = this.take(at, depth + 0.25).setBlendMode(Phaser.BlendModes.ADD);
        this.animated.push({ g: flame, kind: 'flame', phase: i * 2.11, pillarH: 0 });
      }
    });
    this.animate(performance.now());
  }

  /** Once per frame (also while paused or behind the curtain: presentation only). */
  animate(now: number): void {
    for (const a of this.animated) {
      if (a.kind === 'flame') drawFlame(a.g, this.light, now, a.phase);
      else drawBanner(a.g, a.pillarH, now, a.phase);
    }
  }

  private take(at: Pt, depth: number): Phaser.GameObjects.Graphics {
    if (this.used >= this.pool.length) this.pool.push(this.make());
    const g = this.pool[this.used++];
    g.setPosition(at.x, at.y).setDepth(depth).setVisible(true);
    return g;
  }

  private make(): Phaser.GameObjects.Graphics {
    const g = this.scene.add.graphics().setVisible(false);
    // A pool grown after CameraRig.attach keeps the UI camera's ignore flag of the first Graphics.
    if (this.pool.length > 0) g.cameraFilter = this.pool[0].cameraFilter;
    return g;
  }
}
