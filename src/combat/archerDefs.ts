// src/combat/archerDefs.ts
// Archer (ranged enemy) tuning, spec 2026-11-08 §6 / §8b-9. Initial values, to calibrate in playtest.

/** Enemy kinds the controller can play: the melee Assaltante (default) or the ranged Archer. */
export type EnemyVariant = 'assaltante' | 'arqueiro';

/**
 * Distances and ranges in px, speeds in px/s, times in ms. The shot is slower than the player's bow
 * (PROJECTILE.speed 500) and than the dash (DASH_DISTANCE / DODGE.durationMs ≈ 545 px/s), so it can be outrun.
 */
export const ARCHER = {
  maxHp: 80,
  /** Preferred distance band: inside it the archer strafes, outside it closes or opens the gap. */
  preferredMin: 220,
  preferredMax: 320,
  /** Closer than this the archer flees instead of shooting (unless cornered). */
  retreatBelow: 100,
  strafeSpeed: 60,
  /** Same as the Assaltante's chase speed (ASSALTANTE_CHASE_SPEED). */
  retreatSpeed: 150,
  /** Aim line shown before the shot; no hitbox, no window during it. */
  telegraphMs: 600,
  shotSpeed: 300,
  shotDamage: 12,
  shotRange: 400,
  /** From the start of one telegraph to the start of the next, at W = 0. */
  cooldownMs: 1800,
  /** The dodge window is the flight time to the player, clamped to this band. */
  dodgeWindowMinMs: 350,
  dodgeWindowMaxMs: 800,
  /** Cooldown multiplier at W = 1 (−25%): cooldown = cooldownMs · (1 − (1 − wisdomCooldownMin) · W). */
  wisdomCooldownMin: 0.75,
  /** Shot speed multiplier at W = 1 (ceiling): speed = shotSpeed · (1 + (wisdomShotSpeedMax − 1) · W); 600 px/s at W = 1. */
  wisdomShotSpeedMax: 2,
} as const;

/** Short pause after the shot (no punish window: the archer is not a melee target to punish). */
export const ARCHER_RECOVERY_MS = 300;

/** Below this fraction of the intended step the archer made no progress (cornered against the arena edge). */
export const ARCHER_PROGRESS_EPSILON = 0.1;

/**
 * Sidestep band (px, beyond the shot radius): an archer shot passing within this gap of the player's hurtbox while
 * the player is invulnerable (dashing) credits a dodge, like a melee strike landing during i-frames.
 */
export const ARCHER_SIDESTEP_BAND_PX = 40;
