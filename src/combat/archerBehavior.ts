// src/combat/archerBehavior.ts
// Pure decisions of the Archer variant (spec 2026-11-08 §6 / §8b-9). The controller keeps the state
// (cooldown, strafe side, cornered flag, measured player velocity) and calls these.
import type { Vec2 } from './types';
import { ARCHER } from './archerDefs';

export type ArcherMoveMode = 'retreat' | 'approach' | 'strafe';

export interface ArcherMove {
  mode: ArcherMoveMode;
  /** Unit vector (never NaN, never zero). */
  dir: Vec2;
  speed: number;
}

const clamp01 = (w: number): number => (Number.isNaN(w) ? 0 : Math.min(1, Math.max(0, w)));

/** `v` normalised, or the normalised `fallback` when `v` is zero, or +x when both are zero. */
function unitOr(v: Vec2, fallback: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len > 0) return { x: v.x / len, y: v.y / len };
  const f = Math.hypot(fallback.x, fallback.y);
  return f > 0 ? { x: fallback.x / f, y: fallback.y / f } : { x: 1, y: 0 };
}

/**
 * Movement for one step. `toPlayer` = player − archer (same-size top-lefts, so centre to centre).
 * Closer than ARCHER.preferredMin: back away at retreatSpeed (with the player on the same spot, along
 * `fallbackAway`); farther than preferredMax: close in at retreatSpeed; inside the band: strafe sideways
 * at strafeSpeed on the `strafeSign` side.
 */
export function archerMove(toPlayer: Vec2, strafeSign: 1 | -1, fallbackAway: Vec2): ArcherMove {
  const d = Math.hypot(toPlayer.x, toPlayer.y);
  if (d < ARCHER.preferredMin) {
    return { mode: 'retreat', dir: unitOr({ x: -toPlayer.x, y: -toPlayer.y }, fallbackAway), speed: ARCHER.retreatSpeed };
  }
  const u = { x: toPlayer.x / d, y: toPlayer.y / d }; // d >= preferredMin > 0
  if (d > ARCHER.preferredMax) return { mode: 'approach', dir: u, speed: ARCHER.retreatSpeed };
  return { mode: 'strafe', dir: { x: -u.y * strafeSign, y: u.x * strafeSign }, speed: ARCHER.strafeSpeed };
}

/** Shot cooldown at wisdom `w` (clamped to [0,1]): 1800 ms at W = 0, 25% shorter at W = 1. */
export function archerCooldownMs(w: number): number {
  const c = clamp01(w);
  return c === 0 ? ARCHER.cooldownMs : ARCHER.cooldownMs * (1 - (1 - ARCHER.wisdomCooldownMin) * c);
}

/** Shot speed (px/s) at wisdom `w` (clamped to [0,1]): 300 at W = 0, rising linearly to the ceiling (600) at W = 1. */
export function archerShotSpeed(w: number): number {
  const c = clamp01(w);
  return ARCHER.shotSpeed * (1 + (ARCHER.wisdomShotSpeedMax - 1) * c);
}

/**
 * Aim from `origin` at a target at `target` moving at `targetVel` (px/s). The lead is `w` (clamped) times
 * the target's travel during the straight-line flight time, so W = 0 aims at where the target is now and
 * W = 1 at where it will be if it keeps going. `flightMs` is the time to reach the aim point.
 * With the target on the origin the direction falls back to `fallbackDir` (never NaN).
 */
export function aimShot(
  origin: Vec2,
  target: Vec2,
  targetVel: Vec2,
  w: number,
  fallbackDir: Vec2,
): { dir: Vec2; flightMs: number } {
  const lead = clamp01(w);
  let aim = target;
  if (lead > 0) {
    const t = Math.hypot(target.x - origin.x, target.y - origin.y) / archerShotSpeed(w);
    aim = { x: target.x + targetVel.x * t * lead, y: target.y + targetVel.y * t * lead };
  }
  const v = { x: aim.x - origin.x, y: aim.y - origin.y };
  return { dir: unitOr(v, fallbackDir), flightMs: (Math.hypot(v.x, v.y) / archerShotSpeed(w)) * 1000 };
}

/** Dodge window of a shot: its flight time, clamped to [dodgeWindowMinMs, dodgeWindowMaxMs]. */
export function shotWindowMs(flightMs: number): number {
  return Math.min(ARCHER.dodgeWindowMaxMs, Math.max(ARCHER.dodgeWindowMinMs, flightMs));
}

/**
 * The archer starts a shot when the cooldown is over and the player is within range; a player closer than
 * retreatBelow is fled instead, unless the archer is cornered (then it shoots on the next cooldown).
 */
export function canShoot(s: { cooldownMs: number; distance: number; cornered: boolean }): boolean {
  if (s.cooldownMs > 0 || s.distance > ARCHER.shotRange) return false;
  return s.distance >= ARCHER.retreatBelow || s.cornered;
}
