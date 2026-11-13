// src/scenes/hud/hudIcons.ts
// Procedural weapon and item icons for the player HUD, drawn with Phaser Graphics inside the gilded sockets.
// Filled shapes with a gold outline so they stay readable at 36 px on a dusk-blue socket. Presentation only.
// Every function takes the icon's CENTRE (x, y) and its full width/height `size`. Type-only Phaser import, so the HUD
// that uses it stays loadable in tests.
import type Phaser from 'phaser';
import type { ItemKind } from '../../game/items';
import { fillDiamond } from '../view/gildedFrame';

const GOLD = 0xf2c46d;
const LIGHT_GOLD = 0xffe7a8;

type Pt = { x: number; y: number };

/** Maps unit coordinates (-1..1 across the icon) to pixels. */
function mapper(x: number, y: number, size: number): (ux: number, uy: number) => Pt {
  const h = size / 2;
  return (ux, uy) => ({ x: x + ux * h, y: y + uy * h });
}

function lw(size: number): number {
  return Math.max(1.5, size / 18);
}

/** Filled closed polygon with a gold outline. */
function shape(g: Phaser.GameObjects.Graphics, pts: Pt[], fill: number, size: number, outline = GOLD): void {
  g.fillStyle(fill, 1);
  g.fillPoints(pts as Phaser.Types.Math.Vector2Like[], true);
  g.lineStyle(lw(size), outline, 1);
  g.strokePoints(pts as Phaser.Types.Math.Vector2Like[], true, true);
}

function disc(g: Phaser.GameObjects.Graphics, c: Pt, r: number, fill: number, size: number, outline = GOLD): void {
  g.fillStyle(fill, 1);
  g.fillCircle(c.x, c.y, r);
  g.lineStyle(lw(size), outline, 1);
  g.strokeCircle(c.x, c.y, r);
}

function line(g: Phaser.GameObjects.Graphics, a: Pt, b: Pt, width: number, color: number): void {
  g.lineStyle(width, color, 1);
  g.lineBetween(a.x, a.y, b.x, b.y);
}

/** Weapon icon centred on (x, y), `size` wide and tall. Unknown ids get a plain gold diamond. */
export function drawWeaponIcon(g: Phaser.GameObjects.Graphics, weaponId: string, x: number, y: number, size: number): void {
  const p = mapper(x, y, size);
  const w = lw(size);
  if (weaponId === 'sword_shield') {
    // Round shield, lower left, with a boss; sword crossing over it from lower left to upper right.
    disc(g, p(-0.18, 0.2), size * 0.3, 0x3a5aa8, size);
    disc(g, p(-0.18, 0.2), size * 0.1, LIGHT_GOLD, size);
    shape(g, [p(0.78, -0.88), p(0.9, -0.76), p(0.18, 0.02), p(0.04, -0.12)], 0xe8eef8, size);
    line(g, p(-0.02, 0.0), p(0.4, 0.42), w * 2.2, GOLD); // cross-guard
    line(g, p(0.05, 0.47), p(0.34, 0.76), w * 1.6, LIGHT_GOLD); // grip
    disc(g, p(0.36, 0.8), size * 0.06, GOLD, size);
  } else if (weaponId === 'bow') {
    // Bow limb as a thick arc, a straight string, and an arrow pointing up-right.
    const c = p(-0.25, 0);
    g.lineStyle(w * 2.6, GOLD, 1);
    g.beginPath();
    g.arc(c.x, c.y, size * 0.5, -Math.PI * 0.42, Math.PI * 0.42, false);
    g.strokePath();
    g.lineStyle(w * 1.4, 0x8a5a2a, 1);
    g.beginPath();
    g.arc(c.x, c.y, size * 0.5, -Math.PI * 0.42, Math.PI * 0.42, false);
    g.strokePath();
    const top = { x: c.x + Math.cos(-Math.PI * 0.42) * size * 0.5, y: c.y + Math.sin(-Math.PI * 0.42) * size * 0.5 };
    const bot = { x: c.x + Math.cos(Math.PI * 0.42) * size * 0.5, y: c.y + Math.sin(Math.PI * 0.42) * size * 0.5 };
    line(g, top, bot, w, 0xf6ead0); // string
    line(g, p(-0.55, 0), p(0.62, 0), w * 1.6, 0xf6ead0); // arrow shaft
    shape(g, [p(0.92, 0), p(0.56, -0.2), p(0.56, 0.2)], 0xe8eef8, size); // head
    shape(g, [p(-0.55, 0), p(-0.78, -0.2), p(-0.66, 0), p(-0.78, 0.2)], 0xf2c46d, size, LIGHT_GOLD); // fletching
  } else if (weaponId === 'heavy_weapon') {
    // Two-handed axe: long diagonal haft and a broad crescent blade at the top.
    line(g, p(-0.7, 0.85), p(0.5, -0.65), w * 3.2, GOLD);
    line(g, p(-0.7, 0.85), p(0.5, -0.65), w * 1.8, 0x8a5a2a);
    shape(g, [p(0.3, -0.92), p(0.95, -0.6), p(0.78, 0.0), p(0.5, -0.2), p(0.22, -0.4)], 0xe8eef8, size);
    disc(g, p(-0.72, 0.88), size * 0.07, GOLD, size);
  } else {
    fillDiamond(g, x, y, size * 0.4);
    g.lineStyle(w, LIGHT_GOLD, 1);
    const pts: Phaser.Types.Math.Vector2Like[] = [{ x, y: y - size * 0.4 }, { x: x + size * 0.28, y }, { x, y: y + size * 0.4 }, { x: x - size * 0.28, y }];
    g.strokePoints(pts, true, true);
  }
}

/** Item icon centred on (x, y), `size` wide and tall. `null` is an empty socket ring. */
export function drawItemIcon(g: Phaser.GameObjects.Graphics, kind: ItemKind | null, x: number, y: number, size: number): void {
  const p = mapper(x, y, size);
  const w = lw(size);
  if (kind === 'heal') {
    // Green flask: round body, narrow neck, cork, and a highlight.
    disc(g, p(0, 0.28), size * 0.36, 0x4fcf6a, size);
    shape(g, [p(-0.17, -0.5), p(0.17, -0.5), p(0.17, -0.05), p(-0.17, -0.05)], 0x4fcf6a, size);
    shape(g, [p(-0.24, -0.66), p(0.24, -0.66), p(0.24, -0.5), p(-0.24, -0.5)], 0xd9a066, size);
    disc(g, p(-0.12, 0.2), size * 0.07, 0xd8ffe0, size, 0xd8ffe0);
  } else if (kind === 'power') {
    // Gold four-point star with a bright core.
    const pts: Pt[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (-Math.PI / 2) + (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 0.92 : 0.34;
      pts.push(p(Math.cos(a) * r, Math.sin(a) * r));
    }
    shape(g, pts, GOLD, size, LIGHT_GOLD);
    disc(g, p(0, 0), size * 0.12, 0xfff6d8, size, 0xfff6d8);
  } else if (kind === 'bomb') {
    // Dark sphere, a short fuse and a lit orange-yellow spark.
    disc(g, p(-0.05, 0.22), size * 0.38, 0x2b2d3d, size);
    disc(g, p(-0.19, 0.08), size * 0.08, 0x6a6f8c, size, 0x6a6f8c);
    g.lineStyle(w * 1.6, 0xd9a066, 1);
    g.beginPath();
    g.moveTo(p(0.2, -0.12).x, p(0.2, -0.12).y);
    g.lineTo(p(0.34, -0.42).x, p(0.34, -0.42).y);
    g.lineTo(p(0.2, -0.62).x, p(0.2, -0.62).y);
    g.strokePath();
    const spark: Pt[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 0.3 : 0.12;
      spark.push(p(0.2 + Math.cos(a) * r, -0.7 + Math.sin(a) * r));
    }
    shape(g, spark, 0xffc83a, size, 0xff7a1a);
  } else {
    g.lineStyle(w, GOLD, 0.7);
    g.strokeCircle(x, y, size * 0.34);
    fillDiamond(g, x, y, size * 0.08, GOLD, 0.6);
  }
}
