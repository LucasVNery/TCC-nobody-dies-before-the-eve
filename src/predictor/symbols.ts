// src/predictor/symbols.ts
// Discretisation of player decisions into a finite alphabet (class x distance band x enemy phase).
// Pure: no I/O, no clocks, no randomness.

import { ACTION_TYPES, type ActionType } from '../combat/actionRegistry';
import { STAMINA_COST, STAMINA_MAX } from '../combat/stamina';
import { DEFENSIVE_LABELS, type DefensiveLabel } from '../profile/profileAccumulator';
import { orderEvents } from '../telemetry/replay';
import type { LoggedEvent } from '../telemetry/schema';

export type DistBand = 'near' | 'mid' | 'far';
export type EnemyPhase = 'neutral' | 'telegraph' | 'recovering';
export type StaminaBand = 'empty' | 'low' | 'ok';
export type DecisionClass = ActionType | DefensiveLabel | 'cancel';

export const DECISION_CLASSES: readonly DecisionClass[] = [...ACTION_TYPES, ...DEFENSIVE_LABELS, 'cancel'];
export const DIST_BANDS: readonly DistBand[] = ['near', 'mid', 'far'];
export const ENEMY_PHASES: readonly EnemyPhase[] = ['neutral', 'telegraph', 'recovering'];

/** Symbol string "<class>|<band>|<phase>". Named DecisionSymbol to avoid the JS global `Symbol`. */
export type DecisionSymbol = string;

export const ALPHABET: readonly DecisionSymbol[] = DECISION_CLASSES.flatMap((c) =>
  DIST_BANDS.flatMap((b) => ENEMY_PHASES.map((p) => `${c}|${b}|${p}`)),
);

export const STAMINA_BANDS: readonly StaminaBand[] = ['empty', 'low', 'ok'];

export const DIST_BANDS_PX = { near: 80, mid: 200 } as const;

export interface Decision {
  runIdx: number;
  encIdx: number;
  tMs: number;
  symbol: DecisionSymbol;
}

export function distBand(dist: number): DistBand {
  if (dist < DIST_BANDS_PX.near) return 'near';
  if (dist < DIST_BANDS_PX.mid) return 'mid';
  return 'far';
}

/** empty: cannot afford a dodge; low: below half the bar; ok otherwise. NaN and negative count as empty. */
export function staminaBand(pStam: number): StaminaBand {
  if (!(pStam >= STAMINA_COST.dodge)) return 'empty';
  if (pStam < STAMINA_MAX / 2) return 'low';
  return 'ok';
}

export function enemyPhase(eState: string): EnemyPhase {
  if (eState === 'attacking' || eState === 'lunging') return 'telegraph';
  if (eState === 'recovering') return 'recovering';
  return 'neutral';
}

function classOf(e: LoggedEvent): DecisionClass | undefined {
  if (e.type === 'player.action') {
    const t = e.actionType;
    return (ACTION_TYPES as readonly unknown[]).includes(t) ? (t as ActionType) : undefined;
  }
  if (e.type === 'player.defense') {
    const l = e.label;
    return (DEFENSIVE_LABELS as readonly unknown[]).includes(l) ? (l as DefensiveLabel) : undefined;
  }
  if (e.type === 'player.cancel') {
    // A cancel is a symbol only when no player.action follows it. Cancel-by-attack is always emitted right
    // before the player.action it cancels into, so counting it would duplicate that action and inject a
    // deterministic attack->cancel pair. Cancels by 'move' / 'dash' stay as decisions (author decides later).
    return (e as { by?: unknown }).by === 'attack' ? undefined : 'cancel';
  }
  // player.dodge is ignored: the dodge is counted by player.defense with label 'dodge'.
  return undefined;
}

/** The player's decisions in log order, excluding empty runs and events without combat context. */
export function decisionsOf(
  events: readonly LoggedEvent[],
  playerId: string,
  emptyRuns: readonly number[],
): Decision[] {
  const skip = new Set(emptyRuns);
  const out: Decision[] = [];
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
      symbol: `${cls}|${distBand(ctx.dist)}|${enemyPhase(ctx.e_state)}`,
    });
  }
  return out;
}
