import { describe, expect, it } from 'vitest';
import type { LoggedEvent } from '../../telemetry/schema';
import { createContextNgram } from '../../predictor/contextual';
import { RESPONSE_CLASSES } from '../../predictor/response';
import { LivePredictor } from './livePredictor';

const V = '0.0.10';
let seq = 0;
function ev(type: string, extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}): LoggedEvent {
  return {
    v: 2, seq: seq++, t_ms: 100, player_id: 'p1', session_id: 's1',
    run_idx: 0, room_idx: 0, enc_idx: 0, type, ...extra, ...over,
  } as LoggedEvent;
}
const session = (over: Record<string, unknown> = {}) => ev('session.start', { game_version: V }, over);
const ctxNear = { ctx: { dist: 50, e_state: 'idle', p_stam: 150 } }; // near|neutral|ok
const dodge = (over: Record<string, unknown> = {}) => ev('player.dodge', {}, { ...ctxNear, ...over });
const action = (t: string, over: Record<string, unknown> = {}) => ev('player.action', { actionType: t }, { ...ctxNear, ...over });
const make = () => new LivePredictor({ playerId: 'p1', gameVersion: V });
const CTX = 'near|neutral|ok';

describe('LivePredictor', () => {
  it('empty model: uniform, p1 = 1/9, entropy log2(9), no NaN', () => {
    const r = make().predict(CTX);
    expect(r.p1).toBeCloseTo(1 / 9, 12);
    expect(r.entropy).toBeCloseTo(Math.log2(9), 12);
    expect(r.top1).toBe(RESPONSE_CLASSES[0]);
    expect(Number.isNaN(r.entropy)).toBe(false);
  });

  it('periodic dodges in a context: top1 dodge, high p1, predict does not mutate', () => {
    const p = make();
    p.apply(session());
    for (let i = 0; i < 12; i++) p.apply(dodge({ t_ms: 100 + i }));
    const a = p.predict(CTX);
    const b = p.predict(CTX);
    expect(a).toEqual(b);
    expect(a.top1).toBe('dodge');
    expect(a.p1).toBeGreaterThan(0.6);
    expect(a.entropy).toBeLessThan(Math.log2(9));
  });

  it('ignores another player and another game version', () => {
    const p = make();
    p.apply(session());
    p.apply(session({ session_id: 's2', game_version: '0.0.1' }));
    p.apply(ev('session.start', { game_version: V }, { player_id: 'p2', session_id: 's3' }));
    for (let i = 0; i < 5; i++) {
      p.apply(dodge({ player_id: 'p2', session_id: 's3' }));
      p.apply(dodge({ session_id: 's2' }));
    }
    p.apply(dodge({ session_id: 'nosession' }));
    expect(p.predict(CTX)).toEqual(make().predict(CTX));
  });

  it('applyAll(history) then live apply equals feeding the same events one by one', () => {
    const evs: LoggedEvent[] = [session()];
    for (let i = 0; i < 6; i++) evs.push(dodge(), action('light'));
    const a = make();
    a.applyAll(evs.slice(0, 7));
    for (const e of evs.slice(7)) a.apply(e);
    const b = make();
    for (const e of evs) b.apply(e);
    expect(a.predict(CTX)).toEqual(b.predict(CTX));
    expect(a.predict('far|telegraph|ok')).toEqual(b.predict('far|telegraph|ok'));
  });

  it('applyAll sorts a shuffled history (cloud merged with local) into log order', () => {
    const evs: LoggedEvent[] = [session()];
    for (let i = 0; i < 8; i++) evs.push(dodge(), action('light'));
    const shuffled = [...evs].sort((a, b) => ((a.seq as number) * 7919) % 13 - ((b.seq as number) * 7919) % 13);
    const a = make();
    a.applyAll(shuffled);
    const b = make();
    for (const e of evs) b.apply(e);
    expect(a.predict(CTX)).toEqual(b.predict(CTX));
  });

  it('a new run index restarts the model run history', () => {
    const evs = [
      session(),
      action('light'), dodge(), action('light'),
      action('heavy', { run_idx: 1 }), dodge({ run_idx: 1 }), action('light', { run_idx: 1 }),
    ];
    const p = make();
    p.applyAll(evs);
    const ref = createContextNgram();
    ref.startRun();
    ref.observe(CTX, 'light'); ref.observe(CTX, 'dodge'); ref.observe(CTX, 'light');
    ref.startRun();
    ref.observe(CTX, 'heavy'); ref.observe(CTX, 'dodge'); ref.observe(CTX, 'light');
    // Both predict after ending on 'light' in run 1, so the histories match only if startRun fired.
    const d = ref.predict(CTX);
    const best = RESPONSE_CLASSES.reduce((x, y) => ((d[y] ?? 0) > (d[x] ?? 0) ? y : x));
    const got = p.predict(CTX);
    expect(got.p1).toBeCloseTo(d[got.top1]!, 12);
    expect(got.top1).toBe(best);
    // Control: without the restart the history would differ and so would the distribution.
    const noReset = createContextNgram();
    noReset.startRun();
    for (const c of ['light', 'dodge', 'light', 'heavy', 'dodge', 'light'] as const) noReset.observe(CTX, c);
    expect(noReset.predict(CTX)[got.top1]).not.toBeCloseTo(got.p1, 6);
  });

  it('accepts every version of a set and ignores the others (0.0.7 data feeds the current version)', () => {
    const train = (versions: readonly string[], sessionVersion: string) => {
      const p = new LivePredictor({ playerId: 'p1', gameVersion: versions });
      p.apply(ev('session.start', { game_version: sessionVersion }));
      for (let i = 0; i < 6; i++) p.apply(dodge());
      return p.predict(CTX).p1;
    };
    const uniform = 1 / 9;
    expect(train(['0.0.7', '0.0.10'], '0.0.7')).toBeGreaterThan(uniform);
    expect(train(['0.0.7', '0.0.10'], '0.0.5')).toBeCloseTo(uniform, 12);
  });
});
