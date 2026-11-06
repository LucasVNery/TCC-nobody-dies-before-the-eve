import { describe, it, expect } from 'vitest';
import { DEFAULT_EXPERIMENT, playAgent } from '../v0/agentRunner';
import { orderEvents, rebuildProfileWithStats } from '../../telemetry/replay';
import { readProfile } from '../../profile/profileReading';
import { PROFILE_SKILLS } from '../../profile/profileView';
import { SCHEMA_VERSION, type LoggedEvent } from '../../telemetry/schema';
import { cumulativeReadings, evidenceRuns } from './cumulative';

const EVIDENCE = new Set(['obs.record', 'obs.outcome', 'obs.action', 'obs.defense']);

/** The test's own final fold: one synthetic room boundary when evidence follows the last room boundary. */
function withFold(events: readonly LoggedEvent[]): LoggedEvent[] {
  const ordered = orderEvents(events);
  const obs = ordered.filter((e) => e.type.startsWith('obs.'));
  let pending = false;
  for (let i = obs.length - 1; i >= 0; i--) {
    if (obs[i].type === 'obs.boundary' && obs[i].kind === 'room') break;
    if (EVIDENCE.has(obs[i].type)) {
      pending = true;
      break;
    }
  }
  if (!pending) return ordered;
  const last = obs[obs.length - 1];
  return [...ordered, { ...last, seq: last.seq + 1, type: 'obs.boundary', kind: 'room' } as LoggedEvent];
}

describe('cumulativeReadings (agent log)', () => {
  const cfg = { ...DEFAULT_EXPERIMENT, seed: 4242, agents: ['variado' as const], runsPerAgent: 4, runsPerSession: 2, runCapMs: 60_000 };
  const log = playAgent('variado', cfg, 0);

  it('k = 4 gives 4 entries of 6 readings in PROFILE_SKILLS order, trait clock', () => {
    const rs = cumulativeReadings(log.events, log.playerId, log.emptyRuns, 4);
    expect(rs).toHaveLength(4);
    for (const r of rs) {
      expect(r.map((x) => x.skill)).toEqual([...PROFILE_SKILLS]);
      expect(r.every((x) => x.clock === 'trait')).toBe(true);
    }
  });

  it('the k = 4 entry equals the profile rebuilt from the whole log plus one final fold', () => {
    // Exact equivalence holds here because, in this log, no obs.* is logged under a run_idx after the 4th
    // evidence run (the trailing empty run has none), so the k = 4 prefix IS the whole obs.* log; the empty
    // run in the middle (run 2) is inside both. Asserted as a precondition below.
    const ev = evidenceRuns(log.events, log.playerId, log.emptyRuns);
    expect(ev).toHaveLength(4);
    expect(log.events.filter((e) => e.type.startsWith('obs.') && e.run_idx > ev[3])).toEqual([]);
    const rs = cumulativeReadings(log.events, log.playerId, log.emptyRuns, 4);
    const full = readProfile(rebuildProfileWithStats(withFold(log.events), log.playerId).accumulator, 'trait');
    expect(rs[3].map((x) => x.domain)).toEqual(full.map((x) => x.domain));
    expect(rs[3].map((x) => x.status)).toEqual(full.map((x) => x.status));
  });

  it('k larger than the available evidence runs returns only the available ones', () => {
    expect(cumulativeReadings(log.events, log.playerId, log.emptyRuns, 50)).toHaveLength(4);
  });

  it('empty runs of the agent log are not evidence runs', () => {
    expect(log.emptyRuns.length).toBeGreaterThan(0);
    const ev = evidenceRuns(log.events, log.playerId, log.emptyRuns);
    for (const r of log.emptyRuns) expect(ev).not.toContain(r);
  });

  it('truncated runs (hit runCapMs) count as evidence runs', () => {
    const ev = playAgent('evasivo', { ...cfg, agents: ['evasivo'], runsPerAgent: 3, runsPerSession: 3 }, 0);
    expect(ev.truncatedRuns).toBeGreaterThan(0);
    expect(cumulativeReadings(ev.events, ev.playerId, ev.emptyRuns, 10)).toHaveLength(ev.completedRuns + ev.truncatedRuns);
  });

  it('total exposure grows from k = 1 to k = 4 (evidence accumulates)', () => {
    const rs = cumulativeReadings(log.events, log.playerId, log.emptyRuns, 4);
    const total = rs.map((r) => r.reduce((a, x) => a + x.exposure, 0));
    expect(total[3]).toBeGreaterThan(total[0]);
  });
});

/** Minimal hand-built log in the real envelope shape. */
function builder(playerId = 'p') {
  const events: LoggedEvent[] = [];
  let seq = 0;
  let run = 0;
  let session = 's0';
  const log = (type: string, payload: Record<string, unknown> = {}): void => {
    events.push({
      ...payload,
      v: SCHEMA_VERSION,
      seq: seq++,
      t_ms: seq * 10,
      player_id: playerId,
      session_id: session,
      run_idx: run,
      room_idx: 0,
      enc_idx: 0,
      type,
    });
  };
  return {
    events,
    session(id: string, n: number) {
      session = id;
      seq = 0;
      const saved = run;
      run = 0;
      log('session.start', { wall_clock_iso: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString() });
      run = saved;
    },
    run(idx: number) {
      run = idx;
      log('run.start', { seed: 1 });
    },
    actions(n: number, types: readonly string[] = ['light', 'heavy']) {
      for (let i = 0; i < n; i++) log('obs.action', { actionType: types[i % types.length], weaponId: 'sword_shield' });
    },
    room: () => log('obs.boundary', { kind: 'room' }),
    death: () => log('run.end', { cause: 'death' }),
  };
}

describe('cumulativeReadings (empty and truncated runs)', () => {
  // run 0: evidence + death; run 1: empty (closed); session 2: run 2 truncated (evidence, no run.end).
  const b = builder();
  b.session('s0', 0);
  b.run(0);
  b.actions(10);
  b.room();
  b.death();
  b.run(1);
  b.session('s1', 1);
  b.run(2);
  b.actions(6, ['light']);

  it('empty runs are not counted; the truncated run counts', () => {
    const rs = cumulativeReadings(b.events, 'p', [1], 10);
    expect(rs).toHaveLength(2);
  });

  it('a player with fewer than k evidence runs is never padded', () => {
    expect(cumulativeReadings(b.events, 'p', [1], 5)).toHaveLength(2);
    expect(cumulativeReadings(b.events, 'p', [1], 1)).toHaveLength(1);
    expect(cumulativeReadings(b.events, 'p', [1], 0)).toEqual([]);
  });

  it('entry k includes only runs up to the k-th evidence run, folding pending evidence once', () => {
    const rs = cumulativeReadings(b.events, 'p', [1], 2);
    const ar = (k: number) => rs[k].find((x) => x.skill === 'action_repertoire')!;
    expect(ar(0).exposure).toBeCloseTo(10, 6);
    // run 2's six actions are pending (no room boundary): the final fold folds them in
    expect(ar(1).exposure).toBeGreaterThan(ar(0).exposure);
  });

  it("another player's events never count", () => {
    expect(cumulativeReadings(b.events, 'other', [], 10)).toEqual([]);
  });
});
