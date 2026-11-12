// src/visual/fx/fxTable.ts
// The single place that says which logged event asks for which presentation cue (spec rework-visual-epico §5.1).
// Pure: the world effects, the screen effects and the audio all read the same cues, so they never drift apart.
import { ACTION_REGISTRY } from '../../combat/actionRegistry';
import type { LoggedEvent } from '../../telemetry/schema';

export const FX_IDS = [
  'slash_light', 'slash_heavy', 'slash_charged', 'shot',
  'hit_light', 'hit_heavy', 'enemy_death',
  'player_hurt', 'player_death',
  'block', 'parry', 'dodge', 'perfect_dodge', 'guard_break', 'stamina_denied',
  'telegraph_swing', 'telegraph_combo', 'telegraph_slam', 'telegraph_lunge',
  'item_spawn', 'item_pickup', 'item_use_heal', 'item_use_power', 'item_use_bomb',
  'boss_pulse',
] as const;

export type FxId = (typeof FX_IDS)[number];

export interface FxCue {
  id: FxId;
  /** Where it happens: on the player, on the enemy, or at the `x`/`y` of the event itself. */
  at: 'player' | 'enemy' | 'payload';
  /** Importance of the moment; effects and sounds scale with it. */
  level: 1 | 2 | 3;
}

/** Everything that is not heavy/charged (bow.shot is a 'throw'; item.bomb is not in the registry) lands as light. */
export function hitKind(actionId: string): 'light' | 'heavy' {
  const type = ACTION_REGISTRY.get(actionId)?.actionType;
  return type === 'heavy' || type === 'charged' ? 'heavy' : 'light';
}

const ACTION_CUES: Record<string, FxCue> = {
  light: { id: 'slash_light', at: 'player', level: 1 },
  heavy: { id: 'slash_heavy', at: 'player', level: 2 },
  charged: { id: 'slash_charged', at: 'player', level: 3 },
  throw: { id: 'shot', at: 'player', level: 1 },
};

const TELEGRAPH_CUES: Record<string, FxId> = {
  swing: 'telegraph_swing',
  combo: 'telegraph_combo',
  slam: 'telegraph_slam',
  lunge: 'telegraph_lunge',
};

const ITEM_USE_CUES: Record<string, FxId> = {
  heal: 'item_use_heal',
  power: 'item_use_power',
  bomb: 'item_use_bomb',
};

const own = <T>(table: Record<string, T>, key: unknown): T | undefined =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;

/** The cues one logged event asks for; unknown events and malformed payloads ask for none. */
export function cuesFor(e: LoggedEvent): FxCue[] {
  switch (e.type) {
    case 'player.action': {
      const cue = own(ACTION_CUES, e.actionType);
      return cue ? [{ ...cue }] : [];
    }
    case 'enemy.hurt': {
      const heavy = hitKind(typeof e.actionId === 'string' ? e.actionId : '') === 'heavy';
      return [{ id: heavy ? 'hit_heavy' : 'hit_light', at: 'enemy', level: heavy ? 2 : 1 }];
    }
    case 'enemy.death':
      return [{ id: 'enemy_death', at: 'enemy', level: 2 }];
    case 'player.hurt':
      return [{ id: 'player_hurt', at: 'player', level: 2 }];
    case 'player.death':
      return [{ id: 'player_death', at: 'player', level: 3 }];
    case 'player.defense':
      if (e.label === 'block') return [{ id: 'block', at: 'player', level: 1 }];
      if (e.label === 'parry') return [{ id: 'parry', at: 'player', level: 3 }];
      // A plain dodge already has its cue from player.dodge; only the perfect one adds a reward on top.
      if (e.label === 'dodge' && e.perfect === true) return [{ id: 'perfect_dodge', at: 'player', level: 2 }];
      return [];
    case 'player.dodge':
      return [{ id: 'dodge', at: 'player', level: 1 }];
    case 'player.guard_break':
      return [{ id: 'guard_break', at: 'player', level: 2 }];
    case 'player.stamina_denied':
      return [{ id: 'stamina_denied', at: 'player', level: 1 }];
    case 'enemy.attack_start':
      return [{ id: own(TELEGRAPH_CUES, e.kind) ?? 'telegraph_swing', at: 'enemy', level: 1 }];
    case 'item.spawn':
      return [{ id: 'item_spawn', at: 'payload', level: 1 }];
    case 'item.pickup':
      return [{ id: 'item_pickup', at: 'player', level: 1 }];
    case 'item.use': {
      const id = own(ITEM_USE_CUES, e.kind);
      return id ? [{ id, at: 'player', level: 2 }] : [];
    }
    case 'boss.adapt':
    case 'boss.counter':
      return [{ id: 'boss_pulse', at: 'enemy', level: 1 }];
    case 'boss.barrage':
      return [{ id: 'boss_pulse', at: 'enemy', level: 2 }];
    default:
      return [];
  }
}
