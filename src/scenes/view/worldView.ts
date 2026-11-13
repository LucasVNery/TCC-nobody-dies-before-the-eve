import type Phaser from 'phaser';
import type { Encounter } from '../../combat/encounter';
import type { ProfileSink } from '../../profile/profileSink';
import type { LoggedEvent } from '../../telemetry/schema';
import { ARENA_BOUNDS } from '../../combat/movementDefs';
import { ITEM, type ItemKind } from '../../game/items';
import { ASSET_KEYS } from '../../visual/assetRegistry';
import { ENTITY_VISUAL_WIDTH, ENTITY_VISUAL_HEIGHT } from '../../visual/placeholderTextures';
import { GROUND_PROJECTION, toScreen } from '../../visual/groundProjection';
import { DirectionalSprite } from '../../visual/directionalSprite';
import { SKIRT_TILES } from '../../visual/floor/composeFloor';
import { FloorTracker, type ArenaRoom } from '../../visual/floor/floorFromEvents';
import { FLOOR_TILE_IDS, MEDALLION_KEY, MEDALLION_TEXTURE } from '../../visual/floor/floorAssets';
import type { ArenaTheme } from '../../visual/arena/arenaTheme';
import { FLASH_MS, TELEGRAPH_COLORS, telegraphStrokes } from '../../visual/feedbackDefs';
import { PositionHistory } from '../../visual/stepInterpolation';
import { FLOOR_DEPTH_BASE, FloorView } from './floorView';
import { ArenaPropsView } from './arenaPropsView';
import { rangeEllipseSize } from './debugDraw';
import { BOSS_BASE_TINT, enemyTint } from '../../visual/enemyTint';
import { playerTint } from '../../visual/playerTint';
import { ARCHER } from '../../combat/archerDefs';

const WALK_FRAME_COUNT = 6;
/**
 * Boss aura depth: a fixed ground level, above the floor container (-100000, see floorView) and below every
 * character sprite (depth = world x + y >= 0), so the translucent fill never paints over the player.
 */
export const AURA_DEPTH = -50000;
/** The medallion lies on the floor: just above the floor chunks, below the aura, telegraphs and every sprite. */
const MEDALLION_DEPTH = FLOOR_DEPTH_BASE + 1;
/** The mist lies under the floor: it only shows through void cells and past the arena's edge. */
const MIST_DEPTH = FLOOR_DEPTH_BASE - 10;
/** Medallion display scale: its 640x320 diamond covers 5x5 cells exactly as a 128x64 tile covers one. */
const MEDALLION_SCALE = (5 * GROUND_PROJECTION.tileScreenWidth) / MEDALLION_TEXTURE.width;

/** What the arena tells the sky scene beneath it. */
export interface ArenaSky {
  setTheme(theme: ArenaTheme): void;
}

/** Placeholder item colors by kind. */
const ITEM_COLORS: Record<ItemKind, number> = { heal: 0x4caf50, power: 0x9c27b0, bomb: 0xf44336 };
/** Height of the beam of light over an item on the ground, screen px. */
const ITEM_BEAM_PX = 46;
/** The player flashes red when hurt (the enemy flashes white). */
const PLAYER_HURT_FLASH = 0xff5252;
/** Glow around the enemy during a melee telegraph: the telegraph's own colour (see feedbackView). */
const TELEGRAPH_GLOW = TELEGRAPH_COLORS;
/** Archer aim line during the telegraph: as long as the shot's range, more opaque as the shot nears. */
const AIM_LINE_COLOR = 0xff1744;

/**
 * The arena of each room (floor, medallion, props and mist, rebuilt on room.enter; the sky beneath gets the theme)
 * and the two character sprites, with i-frame / attack tints.
 */
export class WorldView {
  readonly playerSprite: DirectionalSprite;
  readonly assaltanteSprite: DirectionalSprite;
  private readonly floor: FloorView<Phaser.GameObjects.Image, Phaser.Textures.DynamicTexture>;
  private readonly floorTracker: FloorTracker;
  private readonly medallion: Phaser.GameObjects.Image;
  private readonly mist: Phaser.GameObjects.Graphics;
  private readonly props: ArenaPropsView;
  private readonly playerTrail = new PositionHistory();
  private readonly assaltanteTrail = new PositionHistory();
  private readonly projectileGraphics: Phaser.GameObjects.Graphics;
  private readonly itemGraphics: Phaser.GameObjects.Graphics;
  private readonly auraGraphics: Phaser.GameObjects.Graphics;
  private readonly arrivalRing: Phaser.GameObjects.Graphics;
  private frozen = false;
  private heldRoom: ArenaRoom | null = null;
  private stepped = false;
  private playerFlashUntil = 0;
  private enemyFlashUntil = 0;

  constructor(scene: Phaser.Scene, private readonly sky?: ArenaSky) {
    // The floor container, the medallion, the mist and the prop pool must exist before CameraRig.attach.
    this.floorTracker = new FloorTracker(
      Math.ceil(ARENA_BOUNDS.width / GROUND_PROJECTION.tileWorldSize),
      Math.ceil(ARENA_BOUNDS.height / GROUND_PROJECTION.tileWorldSize),
      SKIRT_TILES,
      ARENA_BOUNDS,
      GROUND_PROJECTION.tileWorldSize,
    );
    this.mist = scene.add.graphics().setDepth(MIST_DEPTH);
    this.floor = new FloorView<Phaser.GameObjects.Image, Phaser.Textures.DynamicTexture>(scene, ARENA_BOUNDS, GROUND_PROJECTION, FLOOR_TILE_IDS);
    this.medallion = scene.add.image(0, 0, MEDALLION_KEY).setOrigin(0.5, 0.5).setScale(MEDALLION_SCALE).setDepth(MEDALLION_DEPTH);
    this.props = new ArenaPropsView(scene, ARENA_BOUNDS);
    this.applyRoom(this.floorTracker.initial());
    this.auraGraphics = scene.add.graphics().setDepth(AURA_DEPTH);
    this.arrivalRing = scene.add.graphics().setDepth(AURA_DEPTH + 1);
    this.projectileGraphics = scene.add.graphics();
    this.projectileGraphics.setDepth(90000);
    this.itemGraphics = scene.add.graphics();
    this.itemGraphics.setDepth(89000);
    this.playerSprite = new DirectionalSprite(
      scene,
      { idleTextureKey: ASSET_KEYS.playerIdle, walkTextureKey: ASSET_KEYS.playerWalk, walkFrameCount: WALK_FRAME_COUNT },
      ENTITY_VISUAL_WIDTH,
      ENTITY_VISUAL_HEIGHT,
      { x: 100, y: 300 },
      GROUND_PROJECTION,
    );
    this.assaltanteSprite = new DirectionalSprite(
      scene,
      { idleTextureKey: ASSET_KEYS.assaltanteIdle, walkTextureKey: ASSET_KEYS.assaltanteWalk, walkFrameCount: WALK_FRAME_COUNT },
      ENTITY_VISUAL_WIDTH,
      ENTITY_VISUAL_HEIGHT,
      { x: 400, y: 300 },
      GROUND_PROJECTION,
    );
  }

  /** Feeds a logged event to the floor tracker; a room change rebuilds the arena. */
  handleEvent(e: LoggedEvent): void {
    try {
      const room = this.floorTracker.apply(e);
      if (room) {
        if (this.frozen) this.heldRoom = room;
        else this.applyRoom(room);
      }
    } catch (err) {
      console.warn('[floor] failed to update', err);
    }
  }

  /** While frozen (death screen) sync and recordStep do nothing and only the last room change is kept; unfreezing applies it. */
  freeze(on: boolean): void {
    this.frozen = on;
    if (on) return;
    const room = this.heldRoom;
    this.heldRoom = null;
    if (!room) return;
    try {
      this.applyRoom(room);
    } catch (err) {
      console.warn('[floor] failed to update', err);
    }
  }

  /** The fallen player: grey and half faded. The next sync restores the normal tint. */
  setPlayerFallen(on: boolean): void {
    if (on) this.playerSprite.setTint(0x7a7f8c);
    this.playerSprite.gameObject.setAlpha(on ? 0.55 : 1);
  }

  /** The enemy's arrival: its alpha and a gold ring expanding on the ground at its feet. null clears both. */
  setArrival(a: { alpha: number; ring: number | null } | null): void {
    const g = this.arrivalRing;
    g.clear();
    if (a === null) {
      this.assaltanteSprite.gameObject.setAlpha(1);
      return;
    }
    this.assaltanteSprite.gameObject.setAlpha(a.alpha);
    if (a.ring === null) return;
    const size = rangeEllipseSize(30 + 80 * a.ring, GROUND_PROJECTION);
    g.lineStyle(3, 0xffd54f, 0.8 * (1 - a.ring));
    g.strokeEllipse(this.assaltanteSprite.gameObject.x, this.assaltanteSprite.gameObject.y, size.width, size.height);
  }

  /** Per-frame motion of the arena's props (flames, banners). Presentation only: also runs while paused. */
  animate(now: number): void {
    this.props.animate(now);
  }

  private applyRoom(room: ArenaRoom): void {
    this.floor.rebuild(room.layout, room.theme);
    const at = toScreen(room.medallion, GROUND_PROJECTION);
    this.medallion.setPosition(at.x, at.y).setTint(room.theme.floorTint);
    this.props.rebuild(room.props, room.theme);
    this.drawMist(room.theme);
    this.sky?.setTheme(room.theme);
  }

  /**
   * Light mist under the arena: large soft ellipses along the arena's outline, heavier on the screen-bottom side
   * (below the floor) and thin on the top side, so the sky stays visible behind the far edge.
   */
  private drawMist(theme: ArenaTheme): void {
    const g = this.mist;
    g.clear();
    const b = ARENA_BOUNDS;
    const reach = SKIRT_TILES * GROUND_PROJECTION.tileWorldSize;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const centre = toScreen({ x: cx, y: cy }, GROUND_PROJECTION);
    const n = 28;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      // A world ellipse a little inside the skirt's outer edge, wobbling so the blobs do not line up.
      const k = 0.78 + 0.12 * Math.sin(i * 2.7);
      const p = toScreen(
        { x: cx + Math.cos(a) * (b.width / 2 + reach) * k, y: cy + Math.sin(a) * (b.height / 2 + reach) * k },
        GROUND_PROJECTION,
      );
      const front = p.y > centre.y;
      const w = 520 + 160 * Math.sin(i * 1.3) ** 2;
      const h = 190 + 60 * Math.cos(i * 1.9) ** 2;
      for (let layer = 4; layer >= 1; layer--) {
        g.fillStyle(theme.mistColor, front ? 0.075 : 0.035);
        g.fillEllipse(p.x, p.y + (front ? 60 : 0), (w * layer) / 3, (h * layer) / 3);
      }
    }
  }

  /** White flash of FLASH_MS on the entity that was hit; the normal tint logic resumes afterwards. */
  flash(target: 'player' | 'enemy'): void {
    const until = performance.now() + FLASH_MS;
    if (target === 'player') this.playerFlashUntil = until;
    else this.enemyFlashUntil = until;
  }

  /** Records the step positions; called after every simulation step. */
  recordStep(encounter: Encounter<ProfileSink>): void {
    if (this.frozen) return;
    this.playerTrail.push(encounter.player.position);
    this.assaltanteTrail.push(encounter.assaltante.position);
    this.stepped = true;
  }

  /** Boss aura: a pulsing ground ellipse under the boss body, separate from the sprite (cleared outside boss mode). */
  private drawAura(encounter: Encounter<ProfileSink>, alpha: number, isBoss: boolean, now: number): void {
    const g = this.auraGraphics;
    g.clear();
    if (!isBoss) return;
    const body = encounter.assaltante.bodySize;
    const pos = this.assaltanteTrail.at(alpha);
    const centre = toScreen({ x: pos.x + body.width / 2, y: pos.y + body.height / 2 }, GROUND_PROJECTION);
    const pulse = 0.5 + 0.5 * Math.sin(now / 450);
    const size = rangeEllipseSize((Math.max(body.width, body.height) / 2) * (2 + 0.1 * pulse), GROUND_PROJECTION);
    g.fillStyle(BOSS_BASE_TINT, 0.35 + 0.15 * pulse);
    g.fillEllipse(centre.x, centre.y, size.width, size.height);
    g.lineStyle(2, 0xff5a5a, 0.7 + 0.3 * pulse);
    g.strokeEllipse(centre.x, centre.y, size.width, size.height);
  }

  // Sprites are drawn interpolated (up to one step behind) while debug hitboxes and aim use the logic positions,
  // so hitboxes lead the sprite by up to one step (~4 px walking, ~11 px dashing).
  /** Draws the sprites `alpha` of a step past the previous step (presentation only; logic keeps the step positions). */
  sync(encounter: Encounter<ProfileSink>, playerMoving: boolean, alpha: number): void {
    if (this.frozen) return;
    if (!this.stepped) this.recordStep(encounter); // first frame before any step
    this.playerSprite.syncPosition(this.playerTrail.at(alpha));
    this.playerSprite.syncDirection(encounter.player.facing, playerMoving);
    const now = performance.now();
    if (now < this.playerFlashUntil) this.playerSprite.setTintFill(PLAYER_HURT_FLASH);
    else this.playerSprite.setTint(playerTint({ blocking: encounter.player.isBlocking, invulnerable: encounter.player.isInvulnerable }));

    this.assaltanteSprite.syncPosition(this.assaltanteTrail.at(alpha));
    this.assaltanteSprite.syncDirection(
      encounter.assaltante.attackDirection,
      encounter.assaltante.state === 'chasing',
    );
    const bodyScale = encounter.assaltante.bodyScale;
    const isBoss = bodyScale > 1;
    this.assaltanteSprite.setBodyScale(bodyScale);
    const tint = enemyTint({
      lunge: encounter.assaltante.lungePhase,
      // The archer's 'attacking' is its aim telegraph (drawn as the aim line below), not a melee swing.
      attacking: encounter.assaltante.state === 'attacking' && encounter.assaltante.variant !== 'arqueiro',
      boss: isBoss,
    });
    if (now < this.enemyFlashUntil) this.assaltanteSprite.setTintFill(0xffffff);
    else this.assaltanteSprite.setTint(tint);
    this.drawAura(encounter, alpha, isBoss, now);

    // A melee telegraph lights the enemy up in the telegraph's own colour (the arrows themselves are FxView's).
    const telegraph = encounter.assaltante.telegraph;
    this.assaltanteSprite.setGlow(telegraph ? TELEGRAPH_GLOW[telegraph.kind] : null);

    const g = this.projectileGraphics;
    g.clear();
    const aim = encounter.assaltante.shotTelegraph;
    if (aim) {
      const from = toScreen(aim.origin, GROUND_PROJECTION);
      const to = toScreen(
        { x: aim.origin.x + aim.direction.x * ARCHER.shotRange, y: aim.origin.y + aim.direction.y * ARCHER.shotRange },
        GROUND_PROJECTION,
      );
      // Dark under-stroke first (see feedbackDefs.telegraphStrokes), so the red line reads on the light stone.
      for (const s of telegraphStrokes(2, AIM_LINE_COLOR, 0.3 + 0.6 * aim.progress)) {
        g.lineStyle(s.width, s.color, s.alpha);
        g.lineBetween(from.x, from.y, to.x, to.y);
      }
    }

    // Items on the ground (logic positions, box centre): a pulsing halo, a thin beam of light and the item itself.
    const ig = this.itemGraphics;
    ig.clear();
    const pulse = 0.5 + 0.5 * Math.sin(now / 320);
    for (const item of encounter.items.onMap) {
      const at = toScreen({ x: item.pos.x + ITEM.size / 2, y: item.pos.y + ITEM.size / 2 }, GROUND_PROJECTION);
      const color = ITEM_COLORS[item.kind];
      ig.fillStyle(color, 0.1 + 0.08 * pulse);
      ig.fillEllipse(at.x, at.y, 52 + 8 * pulse, 26 + 4 * pulse);
      ig.fillStyle(color, 0.2 + 0.1 * pulse);
      ig.fillEllipse(at.x, at.y, 30, 15);
      ig.fillStyle(color, 0.16 + 0.1 * pulse);
      ig.fillTriangle(at.x - 3, at.y, at.x + 3, at.y, at.x, at.y - ITEM_BEAM_PX);
      ig.fillStyle(color, 1);
      ig.fillCircle(at.x, at.y - 4 - 2 * pulse, 8);
      ig.lineStyle(1.5, 0xffffff, 0.8);
      ig.strokeCircle(at.x, at.y - 4 - 2 * pulse, 8);
    }
  }
}
