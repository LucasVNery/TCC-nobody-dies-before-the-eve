import { describe, it, expect } from 'vitest';
import type { LoggedEvent } from '../telemetry/schema';
import { CONTEXTS, RESPONSE_CLASSES, responseDecisionsOf } from './response';

let seq = 0;
function ev(type: string, extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}): LoggedEvent {
  return {
    v: 2, seq: seq++, t_ms: 100, player_id: 'p1', session_id: 's1',
    run_idx: 0, room_idx: 0, enc_idx: 0, type, ...extra, ...over,
  } as LoggedEvent;
}
const ctx = (dist: number, e_state: string) => ({ ctx: { dist, e_state } });
const dec = (events: LoggedEvent[], empty: number[] = []) => responseDecisionsOf(events, 'p1', empty);

describe('constants', () => {
  it('classes unique, no cancel; 9 contexts', () => {
    expect(new Set(RESPONSE_CLASSES).size).toBe(RESPONSE_CLASSES.length);
    expect(RESPONSE_CLASSES).not.toContain('cancel' as never);
    expect(RESPONSE_CLASSES.slice(-4)).toEqual(['dodge', 'block', 'parry', 'retreat']);
    expect(CONTEXTS.length).toBe(9);
    expect(new Set(CONTEXTS).size).toBe(9);
  });
});

describe('responseDecisionsOf', () => {
  it('maps action to class and context', () => {
    const d = dec([ev('player.action', { actionType: 'light' }, ctx(50, 'attacking') as never)]);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ cls: 'light', ctx: 'near|telegraph', runIdx: 0, encIdx: 0, tMs: 100 });
  });

  it('dodge counted once via player.dodge', () => {
    const d = dec([
      ev('player.dodge', {}, ctx(100, 'idle') as never),
      ev('player.defense', { label: 'dodge' }, ctx(100, 'idle') as never),
    ]);
    expect(d.map((x) => x.cls)).toEqual(['dodge']);
    expect(d[0].ctx).toBe('mid|neutral');
  });

  it('block, parry, retreat from player.defense', () => {
    for (const label of ['block', 'parry', 'retreat']) {
      const d = dec([ev('player.defense', { label }, ctx(300, 'recovering') as never)]);
      expect(d.map((x) => x.cls)).toEqual([label]);
      expect(d[0].ctx).toBe('far|recovering');
    }
  });

  it('cancel is never a decision', () => {
    for (const by of ['move', 'dash', 'attack']) {
      expect(dec([ev('player.cancel', { by }, ctx(50, 'idle') as never)])).toEqual([]);
    }
  });

  it('ignores other player, empty runs and invalid ctx without throwing', () => {
    const base = { actionType: 'light' };
    expect(dec([ev('player.action', base, { ...ctx(50, 'idle'), player_id: 'p2' } as never)])).toEqual([]);
    expect(dec([ev('player.action', base, { ...ctx(50, 'idle'), run_idx: 3 } as never)], [3])).toEqual([]);
    expect(dec([ev('player.action', base)])).toEqual([]);
    expect(dec([ev('player.action', base, { ctx: { dist: 'x', e_state: 'idle' } } as never)])).toEqual([]);
    expect(dec([ev('player.action', base, { ctx: { dist: 5, e_state: 1 } } as never)])).toEqual([]);
  });
});
