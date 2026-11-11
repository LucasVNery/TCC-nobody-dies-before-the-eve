// src/core/events.ts
import type { OppOpenPayload, OppClosePayload } from '../opportunity/types';
import type { ActionType } from '../combat/actionRegistry';
import type { DefensiveLabel } from '../profile/profileAccumulator';
import type { ProfileSnapshotPayload } from '../profile/types';
import type { ItemKind } from '../game/items';
import type { AttackKind } from '../combat/eliteDefs';
import type { BossAdaptRecord } from '../boss/types';
import type { ResponseClass } from '../predictor/response';
import type { Counter } from '../boss/predictive/policy';
import type { WisdomTierId, EnemyTypeId } from '../enemy/wisdom';

/**
 * Kinds logged in enemy.attack_start: the melee AttackKind (unchanged, the V0 experiments import it) plus the
 * archer's 'shot'.
 */
export type EnemyAttackKind = AttackKind | 'shot';

export interface PlayerActionPayload {
  actionId: string;
  actionType: ActionType;
  weaponId: string;
  opp_id?: string;
}

export interface PlayerDodgePayload {
  cost: number;
}

export interface PlayerCancelPayload {
  /** What ended the recovery early. */
  by: 'move' | 'dash' | 'attack';
  /** The action whose recovery was cancelled. */
  actionId: string;
}

export type PlayerHitUnmitigatedPayload = Record<string, never>;

export type EmptyPayload = Record<string, never>;

export interface PlayerDefensePayload {
  label: DefensiveLabel;
  perfect?: boolean;
  refund?: number;
}

export interface PlayerHurtPayload {
  dmg: number;
  hp_after: number;
}

export interface EnemyHurtPayload {
  dmg: number;
  hp_after: number;
  actionId: string;
}

export interface RunStartPayload {
  run_idx: number;
  seed: number;
}

export interface RunEndPayload {
  run_idx: number;
  /** 'abandoned': closed at the next boot because the tab was closed mid-run; 'victory': the boss was killed. */
  cause: 'death' | 'abandoned' | 'victory';
  duration_ms: number;
  rooms_cleared: number;
  encounters_cleared: number;
}

export interface RoomEnterPayload {
  room_idx: number;
}

export interface EncounterBoundaryPayload {
  enc_idx: number;
}

/** Logged right after encounter.start of a non-boss encounter when enemy wisdom is on: the W frozen for it. */
export interface EncounterEnemyWisdomPayload {
  /** Exact wisdom W in [0,1] (float, not rounded). */
  w: number;
  tier: WisdomTierId;
  enemy_type: EnemyTypeId;
  enc_idx: number;
}

export interface ProfileSnapshotEventPayload {
  /** true when the room was cut short by the player's death. */
  partial: boolean;
  snapshot: ProfileSnapshotPayload;
}

/** One active boss response at boss.entry, with the totals actually applied. */
export type BossAdaptPayload = BossAdaptRecord & { dash_cooldown_ms: number; advance_mult: number };

export interface BossBarragePayload {
  strikes: number;
  chance: number;
  duration_mult: number;
  level: number;
  /** Pause between the barrage's strikes, ms. */
  pause_ms: number;
}

/** One query of the predictive boss layer (6a): what it predicted and what it did about it. */
export interface BossPredictionPayload {
  top1: ResponseClass;
  p1: number;
  entropy: number;
  w: number;
  tau: number;
  acted: boolean;
  move: Counter[];
  deliberate_error: boolean;
  used_class: ResponseClass | null;
}

/**
 * What a predictive counter-measure actually did (6a), as opposed to `boss.prediction.move`, which only lists what was
 * offered. chain_*: the chained lunge (B) armed at a drawn lunge, fired as the second lunge, or dropped unused
 * (out of reach, barrage, stagger, player down). hold_start / hold_end: the guard hold (D); `held_ms` on hold_end.
 */
export interface BossCounterPayload {
  kind: 'chain_armed' | 'chain_fired' | 'chain_dropped' | 'hold_start' | 'hold_end';
  held_ms?: number;
}

export type GameEvents = {
  'opp.open': OppOpenPayload;
  'opp.close': OppClosePayload;
  'player.action': PlayerActionPayload;
  'player.dodge': PlayerDodgePayload;
  'player.cancel': PlayerCancelPayload;
  'player.hit_unmitigated': PlayerHitUnmitigatedPayload;
  'player.defense': PlayerDefensePayload;
  'player.stamina_denied': { action: string };
  'player.guard_break': EmptyPayload;
  'player.hurt': PlayerHurtPayload;
  'enemy.attack_start': { kind: EnemyAttackKind; hit?: 1 | 2 };
  'enemy.hurt': EnemyHurtPayload;
  'projectile.hit': { id: number; dmg: number };
  'projectile.expire': { id: number };
  /** An archer shot that reached its range without hitting the player (ids are per enemy ProjectileSystem). */
  'eprojectile.expire': { id: number };
  'item.spawn': { item_id: string; kind: ItemKind; x: number; y: number };
  'item.pickup': { item_id: string; kind: ItemKind; wait_ms: number };
  'item.expire': { item_id: string; kind: ItemKind; reason: 'timeout' | 'run_end' };
  'item.use': { kind: ItemKind; hp: number; dist_to_enemy: number; held_ms: number; effective: boolean };
  'run.start': RunStartPayload;
  'run.end': RunEndPayload;
  'room.enter': RoomEnterPayload;
  'encounter.start': EncounterBoundaryPayload;
  'encounter.end': EncounterBoundaryPayload;
  'encounter.enemy_wisdom': EncounterEnemyWisdomPayload;
  'profile.snapshot': ProfileSnapshotEventPayload;
  'player.death': EmptyPayload;
  'enemy.death': EmptyPayload;
  'boss.adapt': BossAdaptPayload;
  'boss.barrage': BossBarragePayload;
  'boss.prediction': BossPredictionPayload;
  'boss.counter': BossCounterPayload;
};
