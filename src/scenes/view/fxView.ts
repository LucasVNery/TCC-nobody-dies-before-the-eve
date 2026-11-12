import Phaser from 'phaser';
import type { Encounter } from '../../combat/encounter';
import type { ProfileSink } from '../../profile/profileSink';
import type { LoggedEvent } from '../../telemetry/schema';
import type { Vec2 } from '../../combat/types';
import { ITEM } from '../../game/items';
import { ENTITY_SIZE, ENTITY_VISUAL_HEIGHT } from '../../visual/placeholderTextures';
import { GROUND_PROJECTION, screenDepth, toScreen } from '../../visual/groundProjection';
import type { DirectionalSprite, SpriteSnapshot } from '../../visual/directionalSprite';
import { AfterimageTrail } from '../../visual/fx/afterimage';
import { FX_COLORS, particleSpec } from '../../visual/fx/fxSpecs';
import type { FxCue, FxId } from '../../visual/fx/fxTable';
import { FX_TEXTURES, generateFxTextures } from '../../visual/fx/fxTextures';
import { ParticlePool } from '../../visual/fx/particles';

const PARTICLE_DEPTH = 93000;
const PROJECTILE_DEPTH = 90000;
const GHOST_COUNT = 4;
const ARROW_POOL = 12;
const PLAYER_ARROW_COLOR = 0xffeb3b;
/** Archer shots: red-orange, apart from the player's yellow arrows. */
const ENEMY_ARROW_COLOR = 0xff5722;
const ARROW_TRAIL_PX = 14;
const GOLD_GHOST_MS = 250;
/** Particles are additive and never opaque; while a telegraph shows they stay at half strength so it reads first. */
const PARTICLE_ALPHA = 0.85;
const PARTICLE_ALPHA_UNDER_TELEGRAPH = 0.5;
/** Cues that happen at the feet (dust) rather than on the body. */
const GROUND_CUES: ReadonlySet<FxId> = new Set<FxId>(['dodge', 'perfect_dodge', 'boss_pulse']);

const PLAYER_BODY = { width: ENTITY_SIZE, height: ENTITY_SIZE } as const;

function centre(pos: Vec2, body: { width: number; height: number } = PLAYER_BODY): Vec2 {
  return { x: pos.x + body.width / 2, y: pos.y + body.height / 2 };
}

/**
 * World-space effects driven by cues: particle bursts, dash afterimages and arrow sprites.
 * Every Phaser object is created up front (pools) so CameraRig.attach keeps them off the UI camera.
 */
export class FxView {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly pool = new ParticlePool();
  private readonly trail = new AfterimageTrail<SpriteSnapshot>(GHOST_COUNT);
  private readonly particleGraphics: Phaser.GameObjects.Graphics;
  private readonly arrowTrails: Phaser.GameObjects.Graphics;
  private readonly ghosts: Phaser.GameObjects.Image[] = [];
  private readonly playerArrows: Phaser.GameObjects.Image[] = [];
  private readonly enemyArrows: Phaser.GameObjects.Image[] = [];
  private goldGhostUntil = 0;

  constructor(scene: Phaser.Scene) {
    generateFxTextures(scene);
    this.particleGraphics = scene.add.graphics().setDepth(PARTICLE_DEPTH).setBlendMode(Phaser.BlendModes.ADD);
    this.arrowTrails = scene.add.graphics().setDepth(PROJECTILE_DEPTH);
    for (let i = 0; i < GHOST_COUNT; i++) {
      this.ghosts.push(scene.add.image(0, 0, FX_TEXTURES.soft).setVisible(false));
    }
    const arrow = (color: number) =>
      scene.add.image(0, 0, FX_TEXTURES.arrow).setDepth(PROJECTILE_DEPTH + 1).setTint(color).setVisible(false);
    for (let i = 0; i < ARROW_POOL; i++) {
      this.playerArrows.push(arrow(PLAYER_ARROW_COLOR));
      this.enemyArrows.push(arrow(ENEMY_ARROW_COLOR));
    }
    this.objects = [this.particleGraphics, this.arrowTrails, ...this.ghosts, ...this.playerArrows, ...this.enemyArrows];
  }

  /** One cue of a logged event, live. `enemy.death` is logged before the respawn, so positions are still the old ones. */
  handleCue(cue: FxCue, encounter: Encounter<ProfileSink>, e: LoggedEvent, nowMs: number): void {
    if (cue.id === 'perfect_dodge') this.goldGhostUntil = nowMs + GOLD_GHOST_MS;
    const spec = particleSpec(cue.id, cue.level);
    if (!spec) return;

    const player = toScreen(centre(encounter.player.position), GROUND_PROJECTION);
    const enemy = toScreen(centre(encounter.assaltante.position, encounter.assaltante.bodySize), GROUND_PROJECTION);
    let at = cue.at === 'enemy' ? enemy : player;
    if (cue.at === 'payload') {
      if (typeof e.x !== 'number' || typeof e.y !== 'number') return;
      at = toScreen({ x: e.x + ITEM.size / 2, y: e.y + ITEM.size / 2 }, GROUND_PROJECTION);
    }
    // Sparks fly away from whoever struck: from the player on an enemy cue, from the enemy on a player cue.
    const from = cue.at === 'enemy' ? player : enemy;
    const away = cue.at === 'payload' ? -Math.PI / 2 : Math.atan2(at.y - from.y, at.x - from.x);
    const lift = GROUND_CUES.has(cue.id) || cue.at === 'payload' ? 0 : ENTITY_VISUAL_HEIGHT * 0.35;
    this.pool.burst(spec, at.x, at.y - lift, away, nowMs);
  }

  /** Once per frame, after the simulation advanced. */
  update(encounter: Encounter<ProfileSink>, playerSprite: DirectionalSprite, nowMs: number): void {
    this.drawParticles(encounter, nowMs);
    this.drawGhosts(encounter, playerSprite, nowMs);
    this.drawArrows(encounter);
  }

  private drawParticles(encounter: Encounter<ProfileSink>, nowMs: number): void {
    const g = this.particleGraphics;
    g.clear();
    this.pool.update(nowMs);
    const strength = encounter.assaltante.telegraph ? PARTICLE_ALPHA_UNDER_TELEGRAPH : PARTICLE_ALPHA;
    this.pool.forEachLive((p) => {
      g.fillStyle(p.color, p.alpha * strength);
      g.fillCircle(p.x, p.y, p.size * (0.5 + 0.5 * p.alpha));
    });
  }

  private drawGhosts(encounter: Encounter<ProfileSink>, playerSprite: DirectionalSprite, nowMs: number): void {
    const player = encounter.player;
    this.trail.tick(nowMs, player.state === 'dodging', player.position, playerSprite.snapshotFrame());
    const live = this.trail.ghosts(nowMs);
    const tint = nowMs < this.goldGhostUntil ? FX_COLORS.gold : 0xffffff;
    this.ghosts.forEach((image, i) => {
      const ghost = live[i];
      if (!ghost) {
        image.setVisible(false);
        return;
      }
      const at = toScreen(ghost.pos, GROUND_PROJECTION);
      image
        .setTexture(ghost.frame.textureKey, ghost.frame.frame)
        .setPosition(at.x + ghost.frame.offsetX, at.y + ghost.frame.offsetY)
        .setScale(ghost.frame.scale)
        .setDepth(screenDepth(ghost.pos, GROUND_PROJECTION) - 1)
        .setTintFill(tint)
        .setAlpha(ghost.alpha)
        .setVisible(true);
    });
  }

  private drawArrows(encounter: Encounter<ProfileSink>): void {
    const trails = this.arrowTrails;
    trails.clear();
    const place = (pool: Phaser.GameObjects.Image[], shots: readonly { pos: Vec2; dir: Vec2 }[], color: number) => {
      pool.forEach((image, i) => {
        const shot = shots[i];
        if (!shot) {
          image.setVisible(false);
          return;
        }
        const at = toScreen(shot.pos, GROUND_PROJECTION);
        // toScreen is linear, so projecting the direction gives the on-screen heading.
        const heading = toScreen(shot.dir, GROUND_PROJECTION);
        const angle = Math.atan2(heading.y, heading.x);
        image.setPosition(at.x, at.y).setRotation(angle).setVisible(true);
        trails.lineStyle(2, color, 0.4);
        trails.lineBetween(at.x, at.y, at.x - Math.cos(angle) * ARROW_TRAIL_PX, at.y - Math.sin(angle) * ARROW_TRAIL_PX);
      });
    };
    place(this.playerArrows, encounter.projectiles.active, PLAYER_ARROW_COLOR);
    place(this.enemyArrows, encounter.enemyProjectiles.active, ENEMY_ARROW_COLOR);
  }
}
