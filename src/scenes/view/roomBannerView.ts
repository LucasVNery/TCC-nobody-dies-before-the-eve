// src/scenes/view/roomBannerView.ts
// The "SALA n" strip shown on entering a room: a translucent dusk-blue band with two gold rules and the label.
// UI objects (hand them to CameraRig.attach). Presentation only; roomEntryState decides alpha and rise.
import Phaser from 'phaser';

const SERIF = 'Georgia, "Times New Roman", serif';
const CX = 640;
const BASE_Y = 250;
const BAND_H = 90;
const GOLD = 0xf2c46d;
const DEPTH = 4000;
const BAND_ALPHA = 0.6;

export class RoomBannerView {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly band: Phaser.GameObjects.Rectangle;
  private readonly top: Phaser.GameObjects.Rectangle;
  private readonly bottom: Phaser.GameObjects.Rectangle;
  private readonly text: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene) {
    this.band = scene.add.rectangle(CX, BASE_Y, 1280, BAND_H, 0x141a3c, BAND_ALPHA);
    this.top = scene.add.rectangle(CX, BASE_Y - BAND_H / 2, 1280, 2, GOLD, 0.9);
    this.bottom = scene.add.rectangle(CX, BASE_Y + BAND_H / 2, 1280, 2, GOLD, 0.9);
    this.text = scene.add
      .text(CX, BASE_Y, '', { fontFamily: SERIF, fontSize: '44px', color: '#ffe7a8', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setLetterSpacing(10)
      .setShadow(0, 0, '#f2c46d', 16, false, true);
    this.objects = [this.band, this.top, this.bottom, this.text];
    for (const o of this.objects) {
      (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(DEPTH);
      (o as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor(0);
    }
    this.hide();
  }

  render(label: string, s: { bannerAlpha: number; riseY: number }): void {
    const y = BASE_Y + s.riseY;
    const a = Math.min(1, Math.max(0, s.bannerAlpha));
    this.band.setPosition(CX, y).setAlpha(BAND_ALPHA * a);
    this.top.setPosition(CX, y - BAND_H / 2).setAlpha(a);
    this.bottom.setPosition(CX, y + BAND_H / 2).setAlpha(a);
    this.text.setText(label).setPosition(CX, y).setAlpha(a);
    for (const o of this.objects) (o as unknown as Phaser.GameObjects.Components.Visible).setVisible(true);
  }

  hide(): void {
    for (const o of this.objects) (o as unknown as Phaser.GameObjects.Components.Visible).setVisible(false);
  }
}
