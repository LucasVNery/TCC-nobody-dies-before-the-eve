import type Phaser from 'phaser';
import { FX_COLORS } from '../../visual/fx/fxSpecs';
import { FX_TEXTURES, generateFxTextures } from '../../visual/fx/fxTextures';
import type { ScreenFxState } from '../../visual/fx/screenFxModel';

const EDGE_PX = 6;
/** Below every HUD text, so the effects never hide a number. */
const DEPTH = -10;

/**
 * Full-screen effects on the UI camera: the red vignette, the parry flash and the border mark that replaces the
 * flash when the player turned flashes off. Its objects go into the UI list handed to CameraRig.attach.
 */
export class ScreenFxView {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly vignette: Phaser.GameObjects.Image;
  private readonly flash: Phaser.GameObjects.Rectangle;
  private readonly edge: Phaser.GameObjects.Graphics;
  private readonly width: number;
  private readonly height: number;
  private edgeKey = '';

  constructor(scene: Phaser.Scene) {
    generateFxTextures(scene);
    this.width = scene.scale.width;
    this.height = scene.scale.height;
    this.vignette = scene.add
      .image(this.width / 2, this.height / 2, FX_TEXTURES.vignette)
      .setDisplaySize(this.width, this.height)
      .setTint(FX_COLORS.hurt)
      .setScrollFactor(0)
      .setDepth(DEPTH)
      .setAlpha(0);
    this.flash = scene.add
      .rectangle(this.width / 2, this.height / 2, this.width, this.height, 0xffffff, 1)
      .setScrollFactor(0)
      .setDepth(DEPTH)
      .setAlpha(0);
    this.edge = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH);
    this.objects = [this.vignette, this.flash, this.edge];
  }

  apply(s: ScreenFxState): void {
    this.vignette.setAlpha(s.vignetteAlpha);
    this.flash.setFillStyle(s.flashColor, 1).setAlpha(s.flashAlpha);
    // Redrawn only when it changes: most frames there is no edge mark at all.
    const key = s.edgeAlpha <= 0 ? '' : `${s.edgeColor}:${s.edgeAlpha.toFixed(2)}`;
    if (key === this.edgeKey) return;
    this.edgeKey = key;
    this.edge.clear();
    if (s.edgeAlpha <= 0) return;
    this.edge.lineStyle(EDGE_PX, s.edgeColor, s.edgeAlpha);
    this.edge.strokeRect(EDGE_PX / 2, EDGE_PX / 2, this.width - EDGE_PX, this.height - EDGE_PX);
  }
}
