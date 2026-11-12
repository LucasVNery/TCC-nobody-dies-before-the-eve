// src/visual/fx/fxTextures.ts
// Small textures drawn in code for the effects (no asset files). Idempotent: safe on every scene create.
import type Phaser from 'phaser';

export const FX_TEXTURES = {
  arrow: 'fx-arrow',
  soft: 'fx-soft',
  vignette: 'fx-vignette',
} as const;

const ARROW = { width: 18, height: 5 } as const;
const SOFT_SIZE = 32;
const VIGNETTE = { width: 256, height: 144 } as const;

function canvas(scene: Phaser.Scene, key: string, width: number, height: number): CanvasRenderingContext2D | null {
  if (scene.textures.exists(key)) return null;
  const texture = scene.textures.createCanvas(key, width, height);
  return texture ? texture.getContext() : null;
}

function refresh(scene: Phaser.Scene, key: string): void {
  const texture = scene.textures.get(key) as Phaser.Textures.CanvasTexture;
  texture.refresh();
}

/** Creates the effect textures once per game. White on transparent, so tint gives the colour. */
export function generateFxTextures(scene: Phaser.Scene): void {
  // Arrow pointing right: a thin shaft and a head.
  const arrow = canvas(scene, FX_TEXTURES.arrow, ARROW.width, ARROW.height);
  if (arrow) {
    arrow.fillStyle = '#ffffff';
    arrow.fillRect(0, 2, ARROW.width - 5, 1);
    arrow.beginPath();
    arrow.moveTo(ARROW.width, 2.5);
    arrow.lineTo(ARROW.width - 6, 0);
    arrow.lineTo(ARROW.width - 6, ARROW.height);
    arrow.closePath();
    arrow.fill();
    refresh(scene, FX_TEXTURES.arrow);
  }

  // Soft round glow.
  const soft = canvas(scene, FX_TEXTURES.soft, SOFT_SIZE, SOFT_SIZE);
  if (soft) {
    const r = SOFT_SIZE / 2;
    const g = soft.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    soft.fillStyle = g;
    soft.fillRect(0, 0, SOFT_SIZE, SOFT_SIZE);
    refresh(scene, FX_TEXTURES.soft);
  }

  // Screen vignette: clear in the middle, opaque at the edges. Stretched to the screen by the view.
  const vignette = canvas(scene, FX_TEXTURES.vignette, VIGNETTE.width, VIGNETTE.height);
  if (vignette) {
    const cx = VIGNETTE.width / 2;
    const cy = VIGNETTE.height / 2;
    vignette.save();
    // Scale the gradient space so the circle becomes an ellipse matching the screen's shape.
    vignette.translate(cx, cy);
    vignette.scale(1, VIGNETTE.height / VIGNETTE.width);
    const g = vignette.createRadialGradient(0, 0, cx * 0.55, 0, 0, cx * 1.1);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,1)');
    vignette.fillStyle = g;
    vignette.fillRect(-cx, -cx, VIGNETTE.width, VIGNETTE.width);
    vignette.restore();
    refresh(scene, FX_TEXTURES.vignette);
  }
}
