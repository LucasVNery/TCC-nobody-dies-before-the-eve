// src/predictor/response.ts
// Response target: the player's response class given an already-known context (band x enemy phase).
// Pure: no I/O, no clocks, no randomness.

import { ACTION_TYPES, type ActionType } from '../combat/actionRegistry';
import { orderEvents } from '../telemetry/replay';
import type { LoggedEvent } from '../telemetry/schema';
import { DIST_BANDS, ENEMY_PHASES, distBand, enemyPhase } from './symbols';

export type ResponseClass = ActionType | 'dodge' | 'block' | 'parry' | 'retreat';

export const RESPONSE_CLASSES: readonly ResponseClass[] = [...ACTION_TYPES, 'dodge', 'block', 'parry', 'retreat'];

/** Context string "<band>|<phase>". */
export type ResponseContext = string;

export const CONTEXTS: readonly ResponseContext[] = DIST_BANDS.flatMap((b) => ENEMY_PHASES.map((p) => `${b}|${p}`));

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

/** The player's response decisions in log order, excluding empty runs and events without combat context. */
export function responseDecisionsOf(
  events: readonly LoggedEvent[],
  playerId: string,
  emptyRuns: readonly number[],
): ResponseDecision[] {
  const skip = new Set(emptyRuns);
  const out: ResponseDecision[] = [];
  for (const e of orderEvents(events)) {
    if (e.player_id !== playerId || skip.has(e.run_idx)) continue;
    const cls = classOf(e);
    if (cls === undefined) continue;
    const ctx = e.ctx as { dist?: unknown; e_state?: unknown } | undefined;
    if (!ctx || typeof ctx.dist !== 'number' || typeof ctx.e_state !== 'string') continue;
    out.push({
      runIdx: e.run_idx,
      encIdx: e.enc_idx,
      tMs: e.t_ms,
      cls,
      ctx: `${distBand(ctx.dist)}|${enemyPhase(ctx.e_state)}`,
    });
  }
  return out;
}
