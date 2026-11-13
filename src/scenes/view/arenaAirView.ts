import Phaser from 'phaser';
import type { ArenaTheme } from '../../visual/arena/arenaTheme';
import {
  AIR,
  airLight,
  approachMix,
  createDust,
  dustAlpha,
  dustPosition,
  lightShafts,
  shaftAlpha,
  type DustMote,
} from '../../visual/arena/arenaAir';
import { FX_TEXTURES, generateFxTextures } from '../../visual/fx/fxTextures';

/**
 * Under the screen effects (ScreenFxView, -10) and every HUD object (0 and up); the UI camera draws all of it over
 * the world, so this layer sits above the telegraphs: its alphas stay low (arenaAir caps them).
 */
const SHAFT_DEPTH = -30;
const DUST_DEPTH = -25;
const VIGNETTE_DEPTH = -20;
/** Soft-glow texture size (fxTextures SOFT_SIZE): a mote's visible core is about a quarter of it. */
const SOFT_TEXTURE_PX = 32;
const DUST_DISPLAY_PER_RADIUS = 4;
/**
 * Each shaft is three nested bands (core, middle, halo) so its edges fade instead of cutting. The layers overlap,
 * so their alphas add up to 1 at the core: the brightest part of a shaft is exactly shaftAlpha (capped).
 */
const SHAFT_LAYERS = [
  { inset: 0.3, alpha: 0.45 },
  { inset: 0.12, alpha: 0.3 },
  { inset: 0, alpha: 0.25 },
] as const;

/**
 * "Luz e ar" of the arena (spec §5.6) in screen space: golden dust floating slowly, very faint diagonal light
 * shafts and a light vignette; the boss room eases into warmer light and more contrast. Its objects go into the
 * UI list handed to CameraRig.attach, so the layer does not scroll with the world. Presentation only: it reads
 * the theme, the boss-room flag, the comfort option and the camera scroll, and never touches the simulation, so
 * it keeps animating while paused or behind the curtain.
 */
export class ArenaAirView {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly shafts: Phaser.GameObjects.Graphics[];
  private readonly motes: { mote: DustMote; image: Phaser.GameObjects.Image }[];
  private readonly vignette: Phaser.GameObjects.Image;
  private readonly width: number;
  private readonly height: number;
  private themeLight = 0xfff1cf;
  private bossTarget = 0;
  private bossMix = 0;
  private lastMs: number | null = null;
  private shaftKey = -1;

  constructor(scene: Phaser.Scene) {
    generateFxTextures(scene);
    this.width = scene.scale.width;
    this.height = scene.scale.height;
    this.shafts = lightShafts(this.width, this.height).map(() =>
      scene.add.graphics().setScrollFactor(0).setDepth(SHAFT_DEPTH).setBlendMode(Phaser.BlendModes.ADD),
    );
    this.motes = createDust().map((mote) => ({
      mote,
      image: scene.add
        .image(0, 0, FX_TEXTURES.soft)
        .setScrollFactor(0)
        .setDepth(DUST_DEPTH)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setScale((mote.radius * DUST_DISPLAY_PER_RADIUS) / SOFT_TEXTURE_PX)
        .setAlpha(0),
    }));
    this.vignette = scene.add
      .image(this.width / 2, this.height / 2, FX_TEXTURES.vignette)
      .setDisplaySize(this.width, this.height)
      .setScrollFactor(0)
      .setDepth(VIGNETTE_DEPTH)
      .setAlpha(0);
    this.objects = [...this.shafts, ...this.motes.map((m) => m.image), this.vignette];
  }

  /** The room's light colour (called on every room change, with the floor). */
  setTheme(theme: ArenaTheme): void {
    this.themeLight = theme.lightColor;
  }

  /** The boss room's warmer, higher-contrast light eases in (and out on the next run). */
  setBossRoom(boss: boolean): void {
    this.bossTarget = boss ? 1 : 0;
  }

  /** Once per frame, paused or not. `scroll` is the world camera's scroll in screen px (dust parallax). */
  update(nowMs: number, flashes: boolean, scroll: { x: number; y: number }): void {
    const dt = this.lastMs === null ? 0 : nowMs - this.lastMs;
    this.lastMs = nowMs;
    this.bossMix = approachMix(this.bossMix, this.bossTarget, dt);
    const light = airLight(this.themeLight, this.bossMix);

    // Shafts: redrawn only when their colour changes (a room change or the boss easing); alpha every frame.
    if (light.shaftColor !== this.shaftKey) {
      this.shaftKey = light.shaftColor;
      const quads = lightShafts(this.width, this.height);
      quads.forEach((quad, i) => this.drawShaft(this.shafts[i], quad, light.shaftColor));
    }
    this.shafts.forEach((g, i) => g.setAlpha(shaftAlpha(i, nowMs, flashes, light.shaftAlpha)));

    for (const { mote, image } of this.motes) {
      const p = dustPosition(mote, nowMs, this.width, this.height, scroll);
      image.setPosition(p.x, p.y).setTint(light.dustColor).setAlpha(dustAlpha(mote, nowMs, flashes, light.dustAlpha));
    }

    this.vignette.setTint(light.vignetteColor).setAlpha(Math.min(AIR.vignette.maxAlpha, light.vignetteAlpha));
  }

  private drawShaft(g: Phaser.GameObjects.Graphics, quad: { x: number; y: number }[], color: number): void {
    const [tl, tr, br, bl] = quad;
    g.clear();
    for (const layer of SHAFT_LAYERS) {
      // Inset each band toward the shaft's axis: the core is narrowest and brightest.
      const topIn = (tr.x - tl.x) * layer.inset;
      const botIn = (br.x - bl.x) * layer.inset;
      g.fillStyle(color, layer.alpha);
      g.fillPoints(
        [
          { x: tl.x + topIn, y: tl.y },
          { x: tr.x - topIn, y: tr.y },
          { x: br.x - botIn, y: br.y },
          { x: bl.x + botIn, y: bl.y },
        ],
        true,
      );
    }
  }
}
