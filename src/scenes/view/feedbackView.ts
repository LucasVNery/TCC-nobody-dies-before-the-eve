import type Phaser from 'phaser';
import type { Encounter } from '../../combat/encounter';
import type { ProfileSink } from '../../profile/profileSink';
import type { LoggedEvent } from '../../telemetry/schema';
import type { Vec2 } from '../../combat/types';
import type { AttackSector } from '../../combat/sector';
import type { TelegraphView } from '../../combat/assaltanteController';
import { hitKind } from '../../visual/fx/fxTable';
import { ChargeTracker } from '../../visual/fx/chargeTracker';
import { FX_COLORS } from '../../visual/fx/fxSpecs';
import { ENTITY_SIZE, ENTITY_VISUAL_HEIGHT } from '../../visual/placeholderTextures';
import { GROUND_PROJECTION, toScreen } from '../../visual/groundProjection';
import {
  DAMAGE_NUMBER_MS,
  TELEGRAPH_COLORS,
  TELEGRAPH_FILL_ALPHA,
  TELEGRAPH_OUTLINE_ALPHA,
  shakeFor,
  telegraphFill,
  telegraphStrokes,
} from '../../visual/feedbackDefs';
import { rangeEllipseSize, sectorPoints } from './debugDraw';

const ARC_FADE_MS = 150;
const ARC_ALPHA = 0.35;
const PLAYER_ARC_COLOR = 0xffffff;
const ENEMY_ARC_COLOR = 0xff5252;
const CAP_SAMPLES = 8;
const RING_MS = 350;
const POOL_SIZE = 16;
const ITEM_RING_COLORS = { heal: 0x4caf50, power: 0x9c27b0, bomb: 0xf44336 } as const;
/** The player's strike is drawn as a crescent on the outer part of its reach: from this fraction of the reach out. */
const CRESCENT_INNER = { light: 0.7, heavy: 0.5 } as const;
const CRESCENT_ALPHA = { light: 0.55, heavy: 0.75 } as const;
const CRESCENT_SAMPLES = 10;
/** The closing contour of a telegraph starts this much larger than the strike and lands on it at progress 1. */
const CONTOUR_START = 1.25;
const NUMBER_FONT_PX = { light: 18, heavy: 24 } as const;
const NUMBER_POP_MS = 120;
const NUMBER_POP_SCALE = 1.4;
const DEATH_RING_RADIUS = 110;
const DENIED_ICON_MS = 300;
const DENIED_ICON = { width: 22, height: 6 } as const;

interface Ring {
  pos: Vec2;
  color: number;
  startMs: number;
  maxRadius: number;
}

interface ArcTrack {
  sector: AttackSector | null;
  lastSeenMs: number;
}

/** Points of the outer band of a sector (inner fraction of the reach to the full reach), in screen space. */
function crescentPoints(sector: AttackSector, innerFraction: number): Vec2[] {
  const base = Math.atan2(sector.direction.y, sector.direction.x);
  const at = (radius: number, i: number): Vec2 => {
    const a = base - sector.halfAngleRad + (2 * sector.halfAngleRad * i) / CRESCENT_SAMPLES;
    return toScreen({ x: sector.origin.x + Math.cos(a) * radius, y: sector.origin.y + Math.sin(a) * radius }, GROUND_PROJECTION);
  };
  const pts: Vec2[] = [];
  for (let i = 0; i <= CRESCENT_SAMPLES; i++) pts.push(at(sector.reach, i));
  for (let i = CRESCENT_SAMPLES; i >= 0; i--) pts.push(at(sector.reach * innerFraction, i));
  return pts;
}

/**
 * Strokes one telegraph contour twice: the dark under-stroke, then the coloured line on top (telegraphStrokes), so
 * the contour keeps a dark edge on the light stone floors. Colour, shape and timing are the caller's, unchanged.
 */
export function contour(
  g: Pick<Phaser.GameObjects.Graphics, 'lineStyle'>,
  width: number,
  color: number,
  alpha: number,
  stroke: () => void,
): void {
  for (const s of telegraphStrokes(width, color, alpha)) {
    g.lineStyle(s.width, s.color, s.alpha);
    stroke();
  }
}

interface NumberSlot {
  text: Phaser.GameObjects.Text;
  startMs: number;
  x: number;
  y: number;
  active: boolean;
}

export interface FeedbackHooks {
  shake(px: number, decayMs: number): void;
  flash(target: 'player' | 'enemy'): void;
  staminaDenied(): void;
}

const PLAYER_BODY = { width: ENTITY_SIZE, height: ENTITY_SIZE } as const;

function centre(pos: Vec2, body: { width: number; height: number } = PLAYER_BODY): Vec2 {
  // The centre is a half-size offset from the logic position (top-left); the boss body is bigger than ENTITY_SIZE.
  return { x: pos.x + body.width / 2, y: pos.y + body.height / 2 };
}

/**
 * World-space combat feedback: strike arcs, telegraph indicators, damage numbers, rings and the power aura.
 * Every Phaser object is created up front (pools) so CameraRig.attach keeps them off the UI camera.
 */
export class FeedbackView {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly arcGraphics: Phaser.GameObjects.Graphics;
  private readonly telegraphGraphics: Phaser.GameObjects.Graphics;
  private readonly ringGraphics: Phaser.GameObjects.Graphics;
  private readonly charge = new ChargeTracker();
  /** Weight of the player's strike on screen, from the last player.action. */
  private playerStrike: 'light' | 'heavy' = 'light';
  private deniedUntil = 0;
  private readonly numbers: NumberSlot[] = [];
  private readonly rings: Ring[] = [];
  private readonly playerArc: ArcTrack = { sector: null, lastSeenMs: -Infinity };
  private readonly enemyArc: ArcTrack = { sector: null, lastSeenMs: -Infinity };
  private encounter: Encounter<ProfileSink> | null = null;

  constructor(scene: Phaser.Scene, private readonly hooks: FeedbackHooks) {
    this.telegraphGraphics = scene.add.graphics().setDepth(85000);
    this.arcGraphics = scene.add.graphics().setDepth(91000);
    this.ringGraphics = scene.add.graphics().setDepth(92000);
    for (let i = 0; i < POOL_SIZE; i++) {
      const text = scene.add
        .text(0, 0, '', {
          fontFamily: "'Arial Black', Arial, sans-serif",
          fontSize: `${NUMBER_FONT_PX.light}px`,
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(95000)
        .setVisible(false);
      this.numbers.push({ text, startMs: 0, x: 0, y: 0, active: false });
    }
    this.objects = [this.telegraphGraphics, this.arcGraphics, this.ringGraphics, ...this.numbers.map((n) => n.text)];
  }

  /** Event-driven effects; called for every logged event, live. */
  handleEvent(e: LoggedEvent): void {
    const enc = this.encounter;
    const now = performance.now();
    switch (e.type) {
      case 'enemy.hurt': {
        const kind = hitKind(String(e.actionId ?? ''));
        const s = shakeFor(kind);
        this.hooks.shake(s.px, s.decayMs);
        this.hooks.flash('enemy');
        if (enc) {
          const at = centre(enc.assaltante.position, enc.assaltante.bodySize);
          this.spawnNumber(at, Number(e.dmg), kind === 'heavy' ? '#ffd54f' : '#ffffff', now, kind);
        }
        break;
      }
      case 'enemy.death':
        // Logged before the respawn: the position is still where it fell.
        if (enc) {
          const pos = centre(enc.assaltante.position, enc.assaltante.bodySize);
          this.rings.push({ pos, color: FX_COLORS.gold, startMs: now, maxRadius: DEATH_RING_RADIUS });
        }
        break;
      case 'player.action': {
        const type = e.actionType;
        this.playerStrike = type === 'heavy' || type === 'charged' ? 'heavy' : 'light';
        if (type === 'charged') this.charge.release();
        break;
      }
      case 'player.hurt': {
        const s = shakeFor('heavy');
        this.hooks.shake(s.px, s.decayMs);
        this.hooks.flash('player');
        if (enc) this.spawnNumber(centre(enc.player.position), Number(e.dmg), '#ff5252', now, 'light');
        break;
      }
      case 'player.defense':
        if (e.perfect === true && enc) {
          this.rings.push({ pos: centre(enc.player.position), color: FX_COLORS.gold, startMs: now, maxRadius: 90 });
        } else if (e.label === 'parry' && enc) {
          this.rings.push({ pos: centre(enc.player.position), color: FX_COLORS.parry, startMs: now, maxRadius: 100 });
        }
        break;
      case 'player.stamina_denied':
        this.hooks.staminaDenied();
        this.deniedUntil = now + DENIED_ICON_MS;
        break;
      case 'item.use':
        if (enc) {
          const color = ITEM_RING_COLORS[e.kind as keyof typeof ITEM_RING_COLORS] ?? 0xffffff;
          this.rings.push({ pos: centre(enc.player.position), color, startMs: now, maxRadius: 70 });
        }
        break;
      default:
        break;
    }
  }

  /** Once per frame, after the simulation advanced. */
  /** Back from the pause: the paused wall time is not charge time (see ChargeTracker.resync). */
  resume(nowMs: number): void {
    this.charge.resync(nowMs);
  }

  update(encounter: Encounter<ProfileSink>): void {
    this.encounter = encounter;
    const now = performance.now();
    this.drawArcs(encounter, now);
    this.drawTelegraph(encounter.assaltante.telegraph);
    this.drawRings(encounter, now);
    this.updateNumbers(now);
  }

  private drawArcs(encounter: Encounter<ProfileSink>, now: number): void {
    const g = this.arcGraphics;
    g.clear();
    const tracks: Array<[ArcTrack, AttackSector | null, number]> = [
      [this.playerArc, encounter.player.attackHitbox(), PLAYER_ARC_COLOR],
      [this.enemyArc, encounter.assaltante.attackHitbox(), ENEMY_ARC_COLOR],
    ];
    for (const [track, live, color] of tracks) {
      if (live) {
        track.sector = {
          origin: { ...live.origin },
          direction: { ...live.direction },
          reach: live.reach,
          halfAngleRad: live.halfAngleRad,
        };
        track.lastSeenMs = now;
      }
      if (!track.sector) continue;
      const age = now - track.lastSeenMs;
      if (age >= ARC_FADE_MS) {
        track.sector = null;
        continue;
      }
      const fade = 1 - age / ARC_FADE_MS;
      if (track === this.playerArc) {
        // A crescent on the outer reach: white for a light strike, wider and golden for a heavy or charged one.
        const weight = this.playerStrike;
        g.fillStyle(weight === 'heavy' ? FX_COLORS.gold : color, CRESCENT_ALPHA[weight] * fade);
        g.fillPoints(crescentPoints(track.sector, CRESCENT_INNER[weight]), true);
        g.fillStyle(color, 0.12 * fade);
        g.fillPoints(sectorPoints(track.sector, GROUND_PROJECTION), true);
      } else {
        g.fillStyle(color, ARC_ALPHA * fade);
        g.fillPoints(sectorPoints(track.sector, GROUND_PROJECTION), true);
      }
    }
  }

  private drawTelegraph(t: TelegraphView | null): void {
    const g = this.telegraphGraphics;
    g.clear();
    if (!t) return;
    const color = TELEGRAPH_COLORS[t.kind];
    const fill = telegraphFill(t.progress);
    if (t.kind === 'lunge' && t.travel !== undefined && t.contactDistance !== undefined) {
      // Stadium: the logic hits within contactDistance of the body at any point of the path (and 'travel' is the
      // real path length), so the danger area extends contactDistance sideways and past the end, with a round cap.
      const dir = t.direction;
      const w = t.contactDistance;
      const travel = t.travel;
      const stadium = (len: number): Vec2[] => {
        const base = Math.atan2(dir.y, dir.x);
        const pts: Vec2[] = [];
        // Start side: square at the origin (the cap behind the enemy is not a threat worth drawing).
        pts.push({ x: t.origin.x + dir.y * w, y: t.origin.y - dir.x * w });
        const end = { x: t.origin.x + dir.x * len, y: t.origin.y + dir.y * len };
        for (let i = 0; i <= CAP_SAMPLES; i++) {
          const a = base - Math.PI / 2 + (Math.PI * i) / CAP_SAMPLES;
          pts.push({ x: end.x + Math.cos(a) * w, y: end.y + Math.sin(a) * w });
        }
        pts.push({ x: t.origin.x - dir.y * w, y: t.origin.y + dir.x * w });
        return pts.map((p) => toScreen(p, GROUND_PROJECTION));
      };
      // The path cannot shrink onto itself, so the lunge outline pulses faster as the strike nears.
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / (140 - 80 * fill));
      const path = stadium(travel);
      contour(g, 2 + 2 * fill, color, TELEGRAPH_OUTLINE_ALPHA + 0.35 * pulse * fill, () => g.strokePoints(path, true));
      g.fillStyle(color, TELEGRAPH_FILL_ALPHA);
      g.fillPoints(stadium(travel * fill), true);
      return;
    }
    if (t.kind === 'slam') {
      const c = toScreen(t.origin, GROUND_PROJECTION);
      const full = rangeEllipseSize(t.reach, GROUND_PROJECTION);
      const part = rangeEllipseSize(t.reach * fill, GROUND_PROJECTION);
      contour(g, 2, color, TELEGRAPH_OUTLINE_ALPHA, () => g.strokeEllipse(c.x, c.y, full.width, full.height));
      // Closing contour: lands on the strike's edge exactly when it hits.
      const closing = rangeEllipseSize(t.reach * (CONTOUR_START - (CONTOUR_START - 1) * fill), GROUND_PROJECTION);
      contour(g, 3, color, 0.3 + 0.6 * fill, () => g.strokeEllipse(c.x, c.y, closing.width, closing.height));
      g.fillStyle(color, TELEGRAPH_FILL_ALPHA);
      g.fillEllipse(c.x, c.y, part.width, part.height);
      return;
    }
    const sector = (reach: number): AttackSector => ({
      origin: t.origin,
      direction: t.direction,
      reach,
      halfAngleRad: t.halfAngleRad,
    });
    const outline = sectorPoints(sector(t.reach), GROUND_PROJECTION);
    contour(g, 2, color, TELEGRAPH_OUTLINE_ALPHA, () => g.strokePoints(outline, true));
    // Closing contour: lands on the strike's edge exactly when it hits.
    const closing = sectorPoints(sector(t.reach * (CONTOUR_START - (CONTOUR_START - 1) * fill)), GROUND_PROJECTION);
    contour(g, 3, color, 0.3 + 0.6 * fill, () => g.strokePoints(closing, true));
    g.fillStyle(color, TELEGRAPH_FILL_ALPHA);
    g.fillPoints(sectorPoints(sector(t.reach * fill), GROUND_PROJECTION), true);
  }

  private drawRings(encounter: Encounter<ProfileSink>, now: number): void {
    const g = this.ringGraphics;
    g.clear();
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      const t = (now - r.startMs) / RING_MS;
      if (t >= 1) {
        this.rings.splice(i, 1);
        continue;
      }
      const c = toScreen(r.pos, GROUND_PROJECTION);
      const size = rangeEllipseSize(r.maxRadius * (0.3 + 0.7 * t), GROUND_PROJECTION);
      g.lineStyle(3, r.color, 1 - t);
      g.strokeEllipse(c.x, c.y, size.width, size.height);
    }
    // Charged attack being held: a golden pool of light under the player that fills as the charge builds.
    const player = encounter.player;
    const charging =
      player.state === 'acting' && player.currentActionDef?.actionType === 'charged' && player.attackHitbox() === null;
    // The level follows the logic: the action's own charge window, frozen with the simulation during hit-stop.
    this.charge.observe(now, charging, player.currentActionDef?.charge, encounter.hitStop.active);
    const charge = this.charge.level();
    if (this.charge.holding) {
      const c = toScreen(centre(player.position), GROUND_PROJECTION);
      const size = rangeEllipseSize(22 + 20 * charge, GROUND_PROJECTION);
      g.fillStyle(FX_COLORS.gold, 0.08 + 0.42 * charge);
      g.fillEllipse(c.x, c.y, size.width, size.height);
      g.lineStyle(2, FX_COLORS.gold, 0.3 + 0.6 * charge);
      g.strokeEllipse(c.x, c.y, size.width, size.height);
    }
    // An action was refused for lack of stamina: an empty bar over the player's head.
    if (now < this.deniedUntil) {
      const c = toScreen(centre(player.position), GROUND_PROJECTION);
      const x = c.x - DENIED_ICON.width / 2;
      const y = c.y - ENTITY_VISUAL_HEIGHT - 14;
      const a = (this.deniedUntil - now) / DENIED_ICON_MS;
      g.fillStyle(0x000000, 0.55 * a);
      g.fillRect(x, y, DENIED_ICON.width, DENIED_ICON.height);
      g.lineStyle(1.5, FX_COLORS.hurt, a);
      g.strokeRect(x, y, DENIED_ICON.width, DENIED_ICON.height);
    }
    if (encounter.items.powerActive) {
      const c = toScreen(centre(encounter.player.position), GROUND_PROJECTION);
      const pulse = 0.5 + 0.5 * Math.sin(now / 150);
      const size = rangeEllipseSize(34 + 4 * pulse, GROUND_PROJECTION);
      g.fillStyle(ITEM_RING_COLORS.power, 0.18 + 0.12 * pulse);
      g.fillEllipse(c.x, c.y, size.width, size.height);
      g.lineStyle(2, ITEM_RING_COLORS.power, 0.7);
      g.strokeEllipse(c.x, c.y, size.width, size.height);
    }
  }

  private spawnNumber(entityCentre: Vec2, dmg: number, color: string, now: number, weight: 'light' | 'heavy'): void {
    const slot = this.numbers.find((n) => !n.active) ?? this.numbers[0];
    const at = toScreen(entityCentre, GROUND_PROJECTION);
    slot.active = true;
    slot.startMs = now;
    slot.x = at.x + (Math.random() - 0.5) * 16;
    slot.y = at.y - ENTITY_VISUAL_HEIGHT * 0.6;
    slot.text.setText(String(Math.round(dmg))).setColor(color).setFontSize(NUMBER_FONT_PX[weight]).setVisible(true);
  }

  private updateNumbers(now: number): void {
    for (const n of this.numbers) {
      if (!n.active) continue;
      const t = (now - n.startMs) / DAMAGE_NUMBER_MS;
      if (t >= 1) {
        n.active = false;
        n.text.setVisible(false);
        continue;
      }
      // Pop: starts larger and settles in NUMBER_POP_MS, then drifts up and fades.
      const pop = Math.max(0, 1 - (now - n.startMs) / NUMBER_POP_MS);
      n.text.setPosition(n.x, n.y - 36 * t).setAlpha(1 - t * t).setScale(1 + (NUMBER_POP_SCALE - 1) * pop);
    }
  }
}
