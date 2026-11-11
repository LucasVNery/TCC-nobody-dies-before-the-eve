import { describe, it, expect } from 'vitest';
import type { LoggedEvent } from '../telemetry/schema';
import { orderEvents } from '../telemetry/replay';
import { CONTEXTS, RESPONSE_CLASSES, ResponseTracker, responseDecisionsOf, type ResponseDecision } from './response';

let seq = 0;
function ev(type: string, extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}): LoggedEvent {
  return {
    v: 2, seq: seq++, t_ms: 100, player_id: 'p1', session_id: 's1',
    run_idx: 0, room_idx: 0, enc_idx: 0, type, ...extra, ...over,
  } as LoggedEvent;
}
const ctx = (dist: number, e_state: string, p_stam = 150) => ({ ctx: { dist, e_state, p_stam } });
const dec = (events: LoggedEvent[], empty: number[] = []) => responseDecisionsOf(events, 'p1', empty);

describe('constants', () => {
  it('classes unique, no cancel; 27 contexts', () => {
    expect(new Set(RESPONSE_CLASSES).size).toBe(RESPONSE_CLASSES.length);
    expect(RESPONSE_CLASSES).not.toContain('cancel' as never);
    expect(RESPONSE_CLASSES.slice(-4)).toEqual(['dodge', 'block', 'parry', 'retreat']);
    expect(CONTEXTS.length).toBe(27);
    expect(new Set(CONTEXTS).size).toBe(27);
    expect(CONTEXTS).toContain('near|telegraph|empty');
  });
});

describe('stamina in context', () => {
  it('uses p_stam band; missing or non-numeric p_stam yields no decision', () => {
    const d = dec([ev('player.action', { actionType: 'light' }, ctx(50, 'idle', 20) as never)]);
    expect(d[0].ctx).toBe('near|neutral|empty');
    expect(dec([ev('player.action', { actionType: 'light' }, { ctx: { dist: 50, e_state: 'idle' } } as never)])).toEqual([]);
    expect(dec([ev('player.action', { actionType: 'light' }, { ctx: { dist: 50, e_state: 'idle', p_stam: 'x' } } as never)])).toEqual([]);
  });
});

describe('responseDecisionsOf', () => {
  it('maps action to class and context', () => {
    const d = dec([ev('player.action', { actionType: 'light' }, ctx(50, 'attacking') as never)]);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ cls: 'light', ctx: 'near|telegraph|ok', runIdx: 0, encIdx: 0, tMs: 100 });
  });

  it('dodge counted once via player.dodge', () => {
    const d = dec([
      ev('player.dodge', {}, ctx(100, 'idle') as never),
      ev('player.defense', { label: 'dodge' }, ctx(100, 'idle') as never),
    ]);
    expect(d.map((x) => x.cls)).toEqual(['dodge']);
    expect(d[0].ctx).toBe('mid|neutral|ok');
  });

  it('block, parry, retreat from player.defense', () => {
    for (const label of ['block', 'parry', 'retreat']) {
      const d = dec([ev('player.defense', { label }, ctx(300, 'recovering') as never)]);
      expect(d.map((x) => x.cls)).toEqual([label]);
      expect(d[0].ctx).toBe('far|recovering|ok');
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

  it('D1: block/parry/retreat take the context of the triggering enemy.attack_start', () => {
    for (const label of ['block', 'parry', 'retreat']) {
      const d = dec([
        ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking') as never),
        ev('player.defense', { label }, ctx(50, 'recovering') as never),
      ]);
      expect(d.map((x) => x.cls)).toEqual([label]);
      expect(d[0].ctx).toBe('near|telegraph|ok');
    }
  });

  it('D1: an answered attack does not leak its context into a later defense', () => {
    const d = dec([
      ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking') as never),
      ev('player.defense', { label: 'block' }, ctx(50, 'recovering') as never),
      ev('player.defense', { label: 'block' }, ctx(300, 'recovering') as never),
    ]);
    expect(d.map((x) => x.ctx)).toEqual(['near|telegraph|ok', 'far|recovering|ok']);
  });

  it('D1: a combo with two attack_start events gives each defense its own context', () => {
    const d = dec([
      ev('enemy.attack_start', { kind: 'combo', hit: 1 }, ctx(50, 'attacking') as never),
      ev('player.defense', { label: 'block' }, ctx(50, 'recovering') as never),
      ev('enemy.attack_start', { kind: 'combo', hit: 2 }, ctx(100, 'attacking') as never),
      ev('player.defense', { label: 'parry' }, ctx(100, 'recovering') as never),
    ]);
    expect(d.map((x) => x.ctx)).toEqual(['near|telegraph|ok', 'mid|telegraph|ok']);
  });

  it('D1: the pending attack context does not cross an encounter or run boundary', () => {
    const d = dec([
      ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking') as never),
      ev('player.defense', { label: 'block' }, { ...ctx(300, 'recovering'), enc_idx: 1 } as never),
    ]);
    expect(d[0].ctx).toBe('far|recovering|ok');
  });

  it('D2: a retreat in a window that already holds a dodge is dropped; the dodge stays', () => {
    const d = dec([
      ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking') as never),
      ev('player.dodge', {}, ctx(50, 'attacking') as never),
      ev('player.defense', { label: 'retreat' }, ctx(50, 'recovering') as never),
    ]);
    expect(d.map((x) => x.cls)).toEqual(['dodge']);
  });

  it('D2: a retreat without a dodge in its window is kept, and a dodge from an earlier window does not drop it', () => {
    const d = dec([
      ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking') as never),
      ev('player.dodge', {}, ctx(50, 'attacking') as never),
      ev('player.defense', { label: 'dodge' }, ctx(50, 'attacking') as never),
      ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking') as never),
      ev('player.defense', { label: 'retreat' }, ctx(50, 'recovering') as never),
    ]);
    expect(d.map((x) => x.cls)).toEqual(['dodge', 'retreat']);
  });
});

describe('ResponseTracker', () => {
  const run = (events: LoggedEvent[], empty: number[] = []): ResponseDecision[] => {
    const t = new ResponseTracker('p1', empty);
    return events.map((e) => t.push(e)).filter((d): d is ResponseDecision => d !== null);
  };

  it('D1: defense takes the context of the pending attack_start', () => {
    const d = run([
      ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking') as never),
      ev('player.defense', { label: 'block' }, ctx(50, 'recovering') as never),
    ]);
    expect(d.map((x) => x.ctx)).toEqual(['near|telegraph|ok']);
  });

  it('push returns null for attack_start, other players and empty runs', () => {
    const t = new ResponseTracker('p1', [3]);
    expect(t.push(ev('enemy.attack_start', {}, ctx(50, 'attacking') as never))).toBeNull();
    expect(t.push(ev('player.action', { actionType: 'light' }, { ...ctx(50, 'idle'), player_id: 'p2' } as never))).toBeNull();
    expect(t.push(ev('player.action', { actionType: 'light' }, { ...ctx(50, 'idle'), run_idx: 3 } as never))).toBeNull();
  });

  it('D2: retreat in a window with a dodge is dropped', () => {
    const d = run([
      ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking') as never),
      ev('player.dodge', {}, ctx(50, 'attacking') as never),
      ev('player.defense', { label: 'retreat' }, ctx(50, 'recovering') as never),
    ]);
    expect(d.map((x) => x.cls)).toEqual(['dodge']);
  });

  it('denied dash is a dodge decision with the event context', () => {
    const d = run([ev('player.stamina_denied', { action: 'dodge' }, ctx(50, 'attacking', 10) as never)]);
    expect(d.map((x) => [x.cls, x.ctx])).toEqual([['dodge', 'near|telegraph|empty']]);
  });

  it('denied block and denied attacks are not decisions', () => {
    const d = run([
      ev('player.stamina_denied', { action: 'block' }, ctx(50, 'attacking', 10) as never),
      ev('player.stamina_denied', { action: 'light_1' }, ctx(50, 'attacking', 10) as never),
    ]);
    expect(d).toEqual([]);
  });

  it('denied dash without p_stam is ignored', () => {
    const t = new ResponseTracker('p1');
    expect(t.push(ev('player.stamina_denied', { action: 'dodge' }, { ctx: { dist: 50, e_state: 'attacking' } } as never))).toBeNull();
  });

  it('denied dash keeps the attack window: retreat still emitted with attack_start ctx', () => {
    const d = run([
      ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking', 150) as never),
      ev('player.stamina_denied', { action: 'dodge' }, ctx(50, 'attacking', 10) as never),
      ev('player.defense', { label: 'retreat' }, ctx(300, 'recovering', 10) as never),
    ]);
    expect(d.map((x) => [x.cls, x.ctx])).toEqual([
      ['dodge', 'near|telegraph|empty'],
      ['retreat', 'near|telegraph|ok'],
    ]);
  });

  it('encounter or run change resets the state', () => {
    const d = run([
      ev('enemy.attack_start', { kind: 'swing' }, ctx(50, 'attacking') as never),
      ev('player.defense', { label: 'block' }, { ...ctx(300, 'recovering'), run_idx: 1 } as never),
    ]);
    expect(d[0].ctx).toBe('far|recovering|ok');
  });

  it('matches responseDecisionsOf on a pseudo-random stream', () => {
    let s = 12345;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
    const states = ['idle', 'attacking', 'recovering', 'chasing'];
    const events: LoggedEvent[] = [];
    let runIdx = 0;
    let t = 0;
    for (let i = 0; i < 300; i++) {
      if (rnd() < 0.05) runIdx++;
      t += 10;
      const c = ctx(pick([30, 100, 300]), pick(states));
      const over = { run_idx: runIdx, enc_idx: rnd() < 0.1 ? 1 : 0, t_ms: t, player_id: rnd() < 0.1 ? 'p2' : 'p1' };
      const kind = Math.floor(rnd() * 5);
      if (kind === 0) events.push(ev('player.action', { actionType: pick(['light', 'heavy']) }, { ...c, ...over } as never));
      else if (kind === 1) events.push(ev('player.dodge', {}, { ...c, ...over } as never));
      else if (kind === 2) events.push(ev('player.defense', { label: pick(['block', 'parry', 'retreat', 'dodge']) }, { ...c, ...over } as never));
      else if (kind === 3) events.push(ev('enemy.attack_start', { kind: 'swing' }, { ...c, ...over } as never));
      else events.push(ev('player.cancel', { by: 'move' }, { ...c, ...over } as never));
    }
    const t1 = new ResponseTracker('p1', [2]);
    const live = orderEvents(events).map((e) => t1.push(e)).filter((d): d is ResponseDecision => d !== null);
    expect(live.length).toBeGreaterThan(20);
    expect(live).toEqual(responseDecisionsOf(events, 'p1', [2]));
  });
});
