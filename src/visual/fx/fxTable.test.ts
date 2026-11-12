import { describe, expect, it } from 'vitest';
import type { LoggedEvent } from '../../telemetry/schema';
import { FX_IDS, cuesFor, hitKind, type FxCue, type FxId } from './fxTable';

const ev = (type: string, payload: Record<string, unknown> = {}): LoggedEvent =>
  ({ v: 2, seq: 0, t_ms: 0, player_id: 'p', session_id: 's', run_idx: 0, room_idx: 0, enc_idx: 0, type, ...payload }) as LoggedEvent;

const cue = (id: FxId, at: FxCue['at'], level: FxCue['level']): FxCue => ({ id, at, level });

const CASES: Array<[string, LoggedEvent, FxCue[]]> = [
  ['light action', ev('player.action', { actionId: 'sword_shield.light', actionType: 'light' }), [cue('slash_light', 'player', 1)]],
  ['heavy action', ev('player.action', { actionType: 'heavy' }), [cue('slash_heavy', 'player', 2)]],
  ['charged action', ev('player.action', { actionType: 'charged' }), [cue('slash_charged', 'player', 3)]],
  ['throw action', ev('player.action', { actionType: 'throw' }), [cue('shot', 'player', 1)]],
  ['utility action', ev('player.action', { actionType: 'utility' }), []],
  ['heavy hit', ev('enemy.hurt', { dmg: 30, actionId: 'sword_shield.heavy' }), [cue('hit_heavy', 'enemy', 2)]],
  ['charged hit', ev('enemy.hurt', { dmg: 30, actionId: 'heavy_weapon.charged' }), [cue('hit_heavy', 'enemy', 2)]],
  ['light hit', ev('enemy.hurt', { dmg: 10, actionId: 'sword_shield.light' }), [cue('hit_light', 'enemy', 1)]],
  ['arrow hit', ev('enemy.hurt', { dmg: 10, actionId: 'bow.shot' }), [cue('hit_light', 'enemy', 1)]],
  ['bomb hit', ev('enemy.hurt', { dmg: 10, actionId: 'item.bomb' }), [cue('hit_light', 'enemy', 1)]],
  ['hit without an action id', ev('enemy.hurt', { dmg: 10 }), [cue('hit_light', 'enemy', 1)]],
  ['enemy death', ev('enemy.death'), [cue('enemy_death', 'enemy', 2)]],
  ['player hurt', ev('player.hurt', { dmg: 12 }), [cue('player_hurt', 'player', 2)]],
  ['player death', ev('player.death'), [cue('player_death', 'player', 3)]],
  ['block', ev('player.defense', { label: 'block' }), [cue('block', 'player', 1)]],
  ['parry', ev('player.defense', { label: 'parry' }), [cue('parry', 'player', 3)]],
  ['perfect dodge', ev('player.defense', { label: 'dodge', perfect: true }), [cue('perfect_dodge', 'player', 2)]],
  ['plain dodge label', ev('player.defense', { label: 'dodge' }), []],
  ['retreat label', ev('player.defense', { label: 'retreat' }), []],
  ['dash', ev('player.dodge', { cost: 25 }), [cue('dodge', 'player', 1)]],
  ['guard break', ev('player.guard_break'), [cue('guard_break', 'player', 2)]],
  ['stamina denied', ev('player.stamina_denied', { action: 'dodge' }), [cue('stamina_denied', 'player', 1)]],
  ['swing telegraph', ev('enemy.attack_start', { kind: 'swing' }), [cue('telegraph_swing', 'enemy', 1)]],
  ['combo telegraph', ev('enemy.attack_start', { kind: 'combo', hit: 1 }), [cue('telegraph_combo', 'enemy', 1)]],
  ['slam telegraph', ev('enemy.attack_start', { kind: 'slam' }), [cue('telegraph_slam', 'enemy', 1)]],
  ['lunge telegraph', ev('enemy.attack_start', { kind: 'lunge' }), [cue('telegraph_lunge', 'enemy', 1)]],
  ['unknown telegraph', ev('enemy.attack_start', { kind: 'shot' }), [cue('telegraph_swing', 'enemy', 1)]],
  ['item spawn', ev('item.spawn', { kind: 'heal', x: 10, y: 20 }), [cue('item_spawn', 'payload', 1)]],
  ['item pickup', ev('item.pickup', { kind: 'heal' }), [cue('item_pickup', 'player', 1)]],
  ['heal use', ev('item.use', { kind: 'heal' }), [cue('item_use_heal', 'player', 2)]],
  ['power use', ev('item.use', { kind: 'power' }), [cue('item_use_power', 'player', 2)]],
  ['bomb use', ev('item.use', { kind: 'bomb' }), [cue('item_use_bomb', 'player', 2)]],
  ['unknown item use', ev('item.use', { kind: 'wat' }), []],
  ['boss adapt', ev('boss.adapt', { habit: 'dodge_abuse' }), [cue('boss_pulse', 'enemy', 1)]],
  ['boss counter', ev('boss.counter', { kind: 'hold_end' }), [cue('boss_pulse', 'enemy', 1)]],
  ['boss barrage', ev('boss.barrage', { strikes: 3 }), [cue('boss_pulse', 'enemy', 2)]],
  ['ping', ev('ping'), []],
  ['obs.record', ev('obs.record', { skill: 'distance', num: 1, den: 2 }), []],
  ['run.start', ev('run.start'), []],
];

describe('cuesFor', () => {
  it.each(CASES)('%s', (_name, event, expected) => {
    expect(cuesFor(event)).toEqual(expected);
  });

  it('produces every FxId from at least one event of the table', () => {
    const produced = new Set(CASES.flatMap(([, e]) => cuesFor(e).map((c) => c.id)));
    expect([...FX_IDS].filter((id) => !produced.has(id))).toEqual([]);
    expect(new Set(FX_IDS).size).toBe(FX_IDS.length);
  });

  it('never throws on a malformed payload', () => {
    const junk = [undefined, null, 7, {}, [], 'x'];
    for (const type of ['player.action', 'enemy.hurt', 'player.defense', 'enemy.attack_start', 'item.use', 'item.spawn']) {
      for (const j of junk) {
        expect(() => cuesFor(ev(type, { actionType: j, actionId: j, label: j, perfect: j, kind: j }))).not.toThrow();
      }
    }
  });
});

describe('hitKind', () => {
  it('is heavy only for heavy and charged registry actions', () => {
    expect(hitKind('sword_shield.heavy')).toBe('heavy');
    expect(hitKind('sword_shield.charged')).toBe('heavy');
    expect(hitKind('sword_shield.light')).toBe('light');
    expect(hitKind('bow.shot')).toBe('light');
    expect(hitKind('item.bomb')).toBe('light');
    expect(hitKind('')).toBe('light');
  });
});
