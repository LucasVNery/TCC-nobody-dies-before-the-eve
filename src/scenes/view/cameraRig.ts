import Phaser from 'phaser';
import { ARENA_BOUNDS } from '../../combat/movementDefs';
import { GROUND_PROJECTION } from '../../visual/groundProjection';
import { CAMERA_FOLLOW_LERP, voidBackground, worldCameraBounds } from '../../visual/cameraDefaults';
import { DEFAULT_ZOOM, zoomAfterWheel } from '../../visual/cameraZoom';
import { SKIRT_TILES } from '../../visual/floor/composeFloor';
import { followLerp } from '../../visual/stepInterpolation';

/**
 * Main camera draws only the world (bounded, following the player, wheel zoom);
 * a separate unzoomed UI camera draws only the UI objects.
 */
export class CameraRig {
  private shakeAmplitude = 0;
  private shakeScale = 1;
  private activePunch: { base: number; amount: number; ms: number; startMs: number } | null = null;

  private follow: Phaser.GameObjects.Container | null = null;
  private zoomBase: number | null = null;

  constructor(private readonly scene: Phaser.Scene) {}

  /** Death-screen zoom: the zoom at the first call times `k`. Ignores the wheel; no effect with the shake off. */
  holdZoom(k: number): void {
    if (this.shakeScale <= 0) return;
    const main = this.scene.cameras.main;
    if (this.zoomBase === null) {
      // A parry punch in progress is dropped: the hold starts from the zoom the punch began at.
      this.zoomBase = this.activePunch?.base ?? main.zoom;
      this.activePunch = null;
    }
    main.setZoom(this.zoomBase * k);
  }

  releaseZoom(): void {
    if (this.zoomBase === null) return;
    const base = this.zoomBase;
    this.zoomBase = null;
    // On scene shutdown Phaser's camera manager may already have dropped the main camera.
    this.scene.cameras?.main?.setZoom(base);
  }

  /** Centres the camera on the followed container now, without gliding. */
  snap(): void {
    if (this.follow) this.scene.cameras.main.centerOn(this.follow.x, this.follow.y);
  }

  /** All world objects must already exist when this is called. */
  attach(follow: Phaser.GameObjects.Container, uiObjects: Phaser.GameObjects.GameObject[]): void {
    const scene = this.scene;
    this.follow = follow;
    const bounds = worldCameraBounds(ARENA_BOUNDS, GROUND_PROJECTION, SKIRT_TILES);

    const main = scene.cameras.main;
    main.setBounds(bounds.x, bounds.y, bounds.width, bounds.height);
    main.startFollow(follow, false, CAMERA_FOLLOW_LERP, CAMERA_FOLLOW_LERP);
    main.setBackgroundColor(voidBackground());
    main.setZoom(DEFAULT_ZOOM);
    scene.input.on('wheel', (_pointer: Phaser.Input.Pointer, _objects: unknown[], _dx: number, dy: number) => {
      if (this.zoomBase !== null) return; // a zoom hold (death screen) ignores the wheel
      // The player's own zoom wins: a punch in progress is dropped and the wheel starts from the zoom it began at.
      const from = this.activePunch ? this.activePunch.base : main.zoom;
      this.activePunch = null;
      main.setZoom(zoomAfterWheel(from, dy));
    });

    main.ignore(uiObjects);
    const uiCamera = scene.cameras.add(0, 0, scene.scale.width, scene.scale.height);
    uiCamera.ignore(scene.children.list.filter((obj) => !uiObjects.includes(obj)));
  }

  /**
   * Camera shake on the main (world) camera only, so the UI camera stays still. Amplitude `px` is in screen px
   * and decays linearly to 0 over `decayMs`; a weaker request never cuts a stronger shake short.
   */
  shake(px: number, decayMs: number): void {
    px *= this.shakeScale;
    if (px <= 0) return;
    const main = this.scene.cameras.main;
    const effect = main.shakeEffect;
    if (effect.isRunning && px < this.shakeAmplitude * (1 - effect.progress)) return;
    this.shakeAmplitude = px;
    main.shake(decayMs, 0, true, (cam: Phaser.Cameras.Scene2D.Camera, progress: number) => {
      // Phaser's offset is intensity * viewport * zoom; scale so the peak offset is `px` on screen at any zoom.
      cam.shakeEffect.intensity.set((this.shakeAmplitude * (1 - progress)) / (cam.width * cam.zoom));
    });
  }

  /** Once per frame: scales the follow lerp by the frame time so the camera converges at the same rate at any frame rate. */
  update(deltaMs: number): void {
    const main = this.scene.cameras.main;
    const lerp = followLerp(CAMERA_FOLLOW_LERP, deltaMs);
    main.setLerp(lerp, lerp);
    const p = this.activePunch;
    if (!p) return;
    const t = (performance.now() - p.startMs) / p.ms;
    if (t >= 1) {
      main.setZoom(p.base);
      this.activePunch = null;
      return;
    }
    main.setZoom(p.base * (1 + p.amount * Math.sin(Math.PI * t)));
  }

  /** Comfort option: every shake is multiplied by `k` (0 turns the shake off). */
  setShakeScale(k: number): void {
    this.shakeScale = Math.max(0, k);
  }

  /**
   * A short zoom in and back on the world camera (the parry). Ignored while one runs, and skipped with the shake
   * turned off, since it is the same kind of screen motion.
   */
  punch(amount = 0.04, ms = 140): void {
    if (this.activePunch || this.shakeScale <= 0) return;
    this.activePunch = { base: this.scene.cameras.main.zoom, amount: amount * this.shakeScale, ms, startMs: performance.now() };
  }
}
