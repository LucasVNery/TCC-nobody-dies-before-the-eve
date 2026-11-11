import { describe, it, expect } from 'vitest';
import type { LoggedEvent } from '../telemetry/schema';
import { ALPHABET, DECISION_CLASSES, decisionsOf, staminaBand, STAMINA_BANDS } from './symbols';

let seq = 0;
function ev(type: string, extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}): LoggedEvent {
  return {
    v: 2, seq: seq++, t_ms: 100, player_id: 'p1', session_id: 's1',
    run_idx: 0, room_idx: 0, enc_idx: 0, type, ...extra, ...over,
  } as LoggedEvent;
}
const ctx = (dist: number, e_state: string) => ({ ctx: { dist, e_state } });
const sym = (e: LoggedEvent) => decisionsOf([e], 'p1', [])[0]?.symbol;

describe('ALPHABET', () => {
  it('has 90 unique symbols', () => {
    expect(DECISION_CLASSES.length).toBe(10);
    expect(ALPHABET.length).toBe(90);
    expect(new Set(ALPHABET).size).toBe(90);
  });
});

describe('decisionsOf', () => {
  it('maps action type, band and phase', () => {
    const a = (dist: number, st: string) => sym(ev('player.action', { actionType: 'heavy' }, ctx(dist, st) as never));
    expect(a(50, 'attacking')).toBe('heavy|near|telegraph');
    expect(a(50, 'lunging')).toBe('heavy|near|telegraph');
    expect(a(50, 'recovering')).toBe('heavy|near|recovering');
    expect(a(50, 'idle')).toBe('heavy|near|neutral');
    expect(a(50, 'chasing')).toBe('heavy|near|neutral');
  });

  it('band boundaries', () => {
    const b = (d: number) => sym(ev('player.action', { actionType: 'light' }, ctx(d, 'idle') as never))!.split('|')[1];
    expect(b(79.9)).toBe('near');
    expect(b(80)).toBe('mid');
    expect(b(199.9)).toBe('mid');
    expect(b(200)).toBe('far');
  });

  it('defense and cancel; dodge+defense yields one decision', () => {
    expect(sym(ev('player.defense', { label: 'block' }, ctx(10, 'idle') as never))).toBe('block|near|neutral');
    expect(sym(ev('player.cancel', {}, ctx(10, 'idle') as never))).toBe('cancel|near|neutral');
    const out = decisionsOf(
      [ev('player.dodge', {}, ctx(10, 'idle') as never), ev('player.defense', { label: 'dodge' }, ctx(10, 'idle') as never)],
      'p1', [],
    );
    expect(out.length).toBe(1);
    expect(out[0].symbol).toBe('dodge|near|neutral');
  });

  it('cancel by attack is not a decision (the following action is); cancel by move still is', () => {
    const out = decisionsOf(
      [
        ev('player.cancel', { by: 'attack' }, ctx(10, 'idle') as never),
        ev('player.action', { actionType: 'heavy' }, ctx(10, 'idle') as never),
      ],
      'p1', [],
    );
    expect(out.map((d) => d.symbol)).toEqual(['heavy|near|neutral']);
    expect(sym(ev('player.cancel', { by: 'move' }, ctx(10, 'idle') as never))).toBe('cancel|near|neutral');
    expect(sym(ev('player.cancel', { by: 'dash' }, ctx(10, 'idle') as never))).toBe('cancel|near|neutral');
  });

  it('ignores other players, empty runs and events without ctx', () => {
    const evs = [
      ev('player.action', { actionType: 'light' }, { ...ctx(10, 'idle'), player_id: 'p2' } as never),
      ev('player.action', { actionType: 'light' }, { ...ctx(10, 'idle'), run_idx: 3 } as never),
      ev('player.action', { actionType: 'light' }),
      ev('player.action', { actionType: 'light' }, { ...ctx(10, 'idle'), run_idx: 1, enc_idx: 2, t_ms: 55 } as never),
    ];
    const out = decisionsOf(evs, 'p1', [3]);
    expect(out).toEqual([{ runIdx: 1, encIdx: 2, tMs: 55, symbol: 'light|near|neutral' }]);
  });
});

describe('staminaBand', () => {
  it('thresholds at 30 and 75; NaN and negative are empty', () => {
    expect(staminaBand(29.9)).toBe('empty');
    expect(staminaBand(30)).toBe('low');
    expect(staminaBand(74.9)).toBe('low');
    expect(staminaBand(75)).toBe('ok');
    expect(staminaBand(150)).toBe('ok');
    expect(staminaBand(NaN)).toBe('empty');
    expect(staminaBand(-5)).toBe('empty');
    expect(STAMINA_BANDS).toEqual(['empty', 'low', 'ok']);
  });
});
