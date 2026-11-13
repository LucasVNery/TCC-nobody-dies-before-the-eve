// src/telemetry/schema.ts
// Event-log schema v2 (spec 2026-09-30 §4). One LoggedEvent per NDJSON line.

import { DODGE, PERFECT_DODGE_MS, PARRY_WINDOW_MS, INPUT_BUFFER_MS } from '../combat/actionDefs';
import { LUNGE, LONG_LUNGE } from '../combat/movementDefs';
import { ELITE_TELEGRAPH_MS } from '../combat/eliteDefs';
import { WISDOM_TIERS } from '../enemy/wisdom';
import { PRESSURE_CONFIG } from '../enemy/pressure';
import { ARCHER, ARCHER_RECOVERY_MS, ARCHER_PROGRESS_EPSILON, ARCHER_SIDESTEP_BAND_PX } from '../combat/archerDefs';

export const SCHEMA_VERSION = 2 as const;

/**
 * Bump whenever gameplay/balance changes make older logs non-comparable
 * (hp, damage, timings, hitbox geometry). Written into every session.start.
 */
export const GAME_VERSION = '0.0.11';

/**
 * Game versions whose logs feed the player's profile, habit evidence and predictor in the current version. The player
 * side (hp, stamina, weapons, dash, defense, hitboxes) is identical from 0.0.7 on; later versions only changed the
 * enemy side (archer, wisdom tuning, predictive boss), which the profile reads as the player's own behaviour. Older
 * versions (0.0.1+5a, 0.0.5, 0.0.6) had other player mechanics and stay in the log without feeding anything.
 */
export const ACCEPTED_GAME_VERSIONS: readonly string[] = ['0.0.7', '0.0.8', '0.0.9', '0.0.10', '0.0.11'];

/** True when `actual` (a session's game_version, possibly missing) is `accepted` (one version or a set). */
export function versionAccepted(actual: unknown, accepted: string | readonly string[]): boolean {
  return typeof accepted === 'string' ? actual === accepted : typeof actual === 'string' && accepted.includes(actual);
}

/**
 * Configuration revision, written into every session.start next to windows_ms and enemy_config
 * (0.0.8-c1: enemy wisdom — WISDOM_TIERS and PRESSURE_CONFIG; 0.0.9-c1: predictive boss — PREDICTIVE curves;
 * 0.0.10-c1: boss in run 1 — 27-context predictor, provisional habits, W floor, faster barrage;
 * 0.0.11-c1: defense per weapon — blocked hit costs 15 stamina (sword+shield) or 35 (bow, war hammer), guard held standing still).
 */
export const CONFIG_VERSION = '0.0.11-c1';

/** Enemy wisdom configuration in force (tier thresholds and the pressure curve), logged in session.start. */
export interface EnemyConfig {
  wisdom_tiers: { id: string; min: number }[];
  pressure: Record<string, number>;
  /** Archer constants in force; `chance` (spawn probability per encounter) only when the stack configures it. */
  archer: Record<string, number>;
}

export function enemyConfig(archerChance?: number): EnemyConfig {
  return {
    wisdom_tiers: WISDOM_TIERS.map((t) => ({ id: t.id, min: t.min })),
    pressure: { ...PRESSURE_CONFIG },
    archer: {
      ...ARCHER,
      recovery_ms: ARCHER_RECOVERY_MS,
      progress_epsilon: ARCHER_PROGRESS_EPSILON,
      sidestep_band_px: ARCHER_SIDESTEP_BAND_PX,
      ...(archerChance !== undefined ? { chance: archerChance } : {}),
    },
  };
}

/** The timing windows (ms) in force, logged so analyses can tell configurations apart. */
export interface WindowsMs {
  iframes: number;
  perfect: number;
  parry: number;
  buffer: number;
  dodge_cooldown: number;
  telegraph_swing: number;
  telegraph_combo: number;
  telegraph_lunge: number;
  telegraph_charge: number;
  telegraph_slam: number;
}

export function windowsMs(): WindowsMs {
  return {
    iframes: DODGE.iframesMs,
    perfect: PERFECT_DODGE_MS,
    parry: PARRY_WINDOW_MS,
    buffer: INPUT_BUFFER_MS,
    dodge_cooldown: DODGE.cooldownMs,
    telegraph_swing: ELITE_TELEGRAPH_MS.swing,
    telegraph_combo: ELITE_TELEGRAPH_MS.combo,
    telegraph_lunge: LUNGE.telegraphMs,
    telegraph_charge: LONG_LUNGE.telegraphMs,
    telegraph_slam: ELITE_TELEGRAPH_MS.slam,
  };
}

/**
 * Presentation revision (rework visual épico, spec 2026-11-11 §9). Not a game rule: GAME_VERSION and CONFIG_VERSION do
 * not move with it. Feedback changes how people play, so the analysis can tell sessions before and after apart.
 * The suffix follows the latest delivered stage of spec §6, on top of everything delivered before it. e1: combat
 * effects, sound and comfort options. e4: the arena of §5.6, i.e. per-room stone themes, silhouettes, props, the
 * medallion, the dusk sky and mist, the light and air layer (dust, light shafts, vignette, warmer boss room) and the
 * dark under-stroke under every telegraph contour. "-hud" adds the stage-1 effects and sound, the pause,
 * loading and menu work, the stage-4 arena and the §5.3 player HUD. "-fluxo" (current) adds the §5.4 transitions: the
 * death screen, the room banner with its gold flash, and the enemy arrival between encounters. Sessions without the field were played on the
 * first presentation ("v1").
 */
export const VISUAL_VERSION = 'v2-epico-e4-hud-fluxo';

/** What the player actually saw and heard: the presentation revision and the comfort options in force. */
export interface VisualInfo {
  version: string;
  options: { shake: string; flashes: boolean; sound: boolean };
}

/**
 * The session.start payload; shared by the live session controller and the V0 agent runner. `visual` is given only
 * by the game (agents have no presentation), and adds `visual_version` and `visual_options`.
 */
export function sessionStartPayload(
  wallClockIso: string,
  persistent: boolean,
  archerChance?: number,
  visual?: VisualInfo,
): Record<string, unknown> {
  return {
    ...(visual ? { visual_version: visual.version, visual_options: { ...visual.options } } : {}),
    wall_clock_iso: wallClockIso,
    game_version: GAME_VERSION,
    config_version: CONFIG_VERSION,
    schema_v: SCHEMA_VERSION,
    windows_ms: windowsMs(),
    enemy_config: enemyConfig(archerChance),
    persistent,
  };
}

export interface Envelope {
  v: typeof SCHEMA_VERSION;
  /** Monotonic per session, from 0. (session_id, seq) is the unique key. */
  seq: number;
  /** Simulation time in ms (sum of fixed steps), rounded to 0.1. */
  t_ms: number;
  player_id: string;
  session_id: string;
  run_idx: number;
  room_idx: number;
  enc_idx: number;
  type: string;
}

export type LoggedEvent = Envelope & Record<string, unknown>;

export type LogFn = (type: string, payload: Record<string, unknown>) => void;

/** Combat context attached to every combat event (spec §4.3). */
export interface Ctx {
  dist: number;
  p_pos: [number, number];
  e_pos: [number, number];
  aim: [number, number];
  p_state: string;
  e_state: string;
  p_hp: number;
  e_hp: number;
  p_stam: number;
  weapon: string;
  ms_since_last_action: number | null;
}
