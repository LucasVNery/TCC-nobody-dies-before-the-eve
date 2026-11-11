// src/predictor/response.ts
// Response target: the player's response class given an already-known context (band x enemy phase x stamina band).
// Pure: no I/O, no clocks, no randomness.

import { ACTION_TYPES, type ActionType } from '../combat/actionRegistry';
import { orderEvents } from '../telemetry/replay';
import type { LoggedEvent } from '../telemetry/schema';
import { DIST_BANDS, ENEMY_PHASES, STAMINA_BANDS, distBand, enemyPhase, staminaBand } from './symbols';

export type ResponseClass = ActionType | 'dodge' | 'block' | 'parry' | 'retreat';

export const RESPONSE_CLASSES: readonly ResponseClass[] = [...ACTION_TYPES, 'dodge', 'block', 'parry', 'retreat'];

/** Context string "<band>|<phase>|<stamina>". */
export type ResponseContext = string;

export const CONTEXTS: readonly ResponseContext[] = DIST_BANDS.flatMap((b) =>
  ENEMY_PHASES.flatMap((p) => STAMINA_BANDS.map((s) => `${b}|${p}|${s}`)),
);

export interface ResponseDecision {
  runIdx: number;
  encIdx: number;
  tMs: number;
  cls: ResponseClass;
  ctx: ResponseContext;
}

const DEFENSE_CLASSES: readonly string[] = ['block', 'parry', 'retreat'];

function classOf(e: LoggedEvent): ResponseClass | undefined {
  if (e.type === 'player.action') {
    const t = e.actionType;
    return (ACTION_TYPES as readonly unknown[]).includes(t) ? (t as ActionType) : undefined;
  }
  // A dodge is counted by player.dodge; the player.defense{label:'dodge'} it produces is ignored.
  if (e.type === 'player.dodge') return 'dodge';
  if (e.type === 'player.defense') {
    const l = e.label;
    return typeof l === 'string' && DEFENSE_CLASSES.includes(l) ? (l as ResponseClass) : undefined;
  }
  // player.cancel (any `by`) is never a response decision.
  return undefined;
}

/** The single context function: used by training (ResponseTracker) and by the live query. */
export function contextString(dist: number, eState: string, pStam: number): ResponseContext {
  return `${distBand(dist)}|${enemyPhase(eState)}|${staminaBand(pStam)}`;
}

function contextOf(e: LoggedEvent): ResponseContext | undefined {
  const ctx = e.ctx as { dist?: unknown; e_state?: unknown; p_stam?: unknown } | undefined;
  if (!ctx || typeof ctx.dist !== 'number' || typeof ctx.e_state !== 'string' || typeof ctx.p_stam !== 'number') {
    return undefined;
  }
  return contextString(ctx.dist, ctx.e_state, ctx.p_stam);
}

/**
 * Incremental extraction of the player's response decisions. Events must be pushed already in log order,
 * one at a time; each push yields at most one decision (null when the event is not a decision).
 * Excludes other players, empty runs and events without combat context.
 *
 * block/parry/retreat only exist as outcomes (player.defense), stamped after the enemy already reacted
 * (a parry leaves the enemy `recovering`). So their context is taken from the enemy.attack_start that
 * triggered them (decision-time context); when no attack_start is pending (e.g. a projectile), the
 * outcome's own context is the fallback. A retreat whose attack window already holds a player.dodge is
 * the same reaction counted twice and is dropped.
 */
export class ResponseTracker {
  private readonly skip: ReadonlySet<number>;
  private scope = '';
  private attackCtx: ResponseContext | undefined; // context of the attack_start not yet answered
  private dodgedInWindow = false; // a player.dodge happened since that attack_start

  constructor(
    private readonly playerId: string,
    emptyRuns: readonly number[] = [],
  ) {
    this.skip = new Set(emptyRuns);
  }

  push(e: LoggedEvent): ResponseDecision | null {
    if (e.player_id !== this.playerId || this.skip.has(e.run_idx)) return null;
    const key = `${e.run_idx}|${e.enc_idx}`;
    if (key !== this.scope) {
      this.scope = key;
      this.attackCtx = undefined;
      this.dodgedInWindow = false;
    }
    if (e.type === 'enemy.attack_start') {
      this.attackCtx = contextOf(e);
      this.dodgedInWindow = false;
      return null;
    }
    // A denied dash is the player's intent to dash: a dodge decision. It leaves the attack window untouched
    // (attackCtx / dodgedInWindow), so a later retreat keeps the attack_start context; only a real dodge drops it.
    if (e.type === 'player.stamina_denied') {
      if (e.action !== 'dodge') return null;
      const ctx = contextOf(e);
      if (ctx === undefined) return null;
      return { runIdx: e.run_idx, encIdx: e.enc_idx, tMs: e.t_ms, cls: 'dodge', ctx };
    }
    const cls = classOf(e);
    if (e.type === 'player.defense') {
      // Any defense outcome (dodge included) closes the attack window.
      const pending = this.attackCtx;
      const dodged = this.dodgedInWindow;
      this.attackCtx = undefined;
      this.dodgedInWindow = false;
      if (cls === undefined) return null;
      if (cls === 'retreat' && dodged) return null;
      const ctx = pending ?? contextOf(e);
      if (ctx === undefined) return null;
      return { runIdx: e.run_idx, encIdx: e.enc_idx, tMs: e.t_ms, cls, ctx };
    }
    if (cls === undefined) return null;
    const ctx = contextOf(e);
    if (ctx === undefined) return null;
    if (cls === 'dodge') this.dodgedInWindow = true;
    return { runIdx: e.run_idx, encIdx: e.enc_idx, tMs: e.t_ms, cls, ctx };
  }
}

/** The player's response decisions in log order (orders the events, then feeds a ResponseTracker). */
export function responseDecisionsOf(
  events: readonly LoggedEvent[],
  playerId: string,
  emptyRuns: readonly number[],
): ResponseDecision[] {
  const tracker = new ResponseTracker(playerId, emptyRuns);
  const out: ResponseDecision[] = [];
  for (const e of orderEvents(events)) {
    const d = tracker.push(e);
    if (d !== null) out.push(d);
  }
  return out;
}
