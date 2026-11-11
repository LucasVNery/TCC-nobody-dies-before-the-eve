// src/telemetry/replay.test.ts
import { describe, it, expect } from 'vitest';
import { ProfileAccumulator } from '../profile/profileAccumulator';
import type { Clock } from '../profile/types';
import { makeBotStack, runBot } from './testing/scriptedBot';
import { orderEvents, rebuildProfile, rebuildProfileWithStats, nextRunIdx } from './replay';
import { sessionStartPayload, type LoggedEvent } from './schema';
import { findAbandonedRun } from './abandonedRun';
import { metricsFromLog } from '../debug/analysis/metricsAggregator';

const SKILLS = ['punish', 'distance', 'patience', 'weapon_repertoire', 'action_repertoire', 'defensive_repertoire'];
const CLOCKS: Clock[] = ['trait', 'state'];

function makeStack(accumulator = new ProfileAccumulator()) {
  const made = makeBotStack({ accumulator });
  made.stack.recorder.log('session.start', { wall_clock_iso: '2026-09-30T00:00:00.000Z', game_version: 'test', schema_v: 2 });
  made.stack.director.start();
  return made;
}

function expectSameProfile(rebuilt: ProfileAccumulator, live: ProfileAccumulator) {
  expect(rebuilt.snapshot('room.exit')).toEqual(live.snapshot('room.exit'));
  for (const skill of SKILLS) {
    for (const clock of CLOCKS) {
      expect(rebuilt.domain(skill, clock)).toBe(live.domain(skill, clock));
      expect(rebuilt.confidence(skill, clock)).toBe(live.confidence(skill, clock));
      expect(rebuilt.omission(skill, clock)).toBe(live.omission(skill, clock));
    }
  }
}

describe('replay', () => {
  it('rebuilding the profile from the log reproduces the live profile exactly, across several runs', () => {
    const live = new ProfileAccumulator();
    const { stack, runEnds } = makeStack(live);
    runBot(stack, 30000);
    stack.recording.flushPending();
    const log = stack.recorder.drain();

    // coverage guards: the scenario really exercised runs, rooms and every obs type
    expect(runEnds.count).toBeGreaterThanOrEqual(2);
    expect(log.some((e) => e.type === 'profile.snapshot' && e.partial === false)).toBe(true);
    for (const t of ['obs.record', 'obs.outcome', 'obs.action', 'obs.defense', 'obs.boundary']) {
      expect(log.some((e) => e.type === t), t).toBe(true);
    }
    // the bot picks up and uses map items, so the replay also covers the weaponless utility action
    expect(log.some((e) => e.type === 'obs.action' && e.actionType === 'utility' && e.weaponId === undefined)).toBe(true);

    expectSameProfile(rebuildProfile(log), live);
  });

  it('logs from before 0.0.5 (session.start without config_version/windows_ms) still replay, aggregate and close abandoned runs', () => {
    const live = new ProfileAccumulator();
    const { stack } = makeStack(live); // its session.start is the old shape: no config_version, no windows_ms
    runBot(stack, 6000);
    stack.recording.flushPending();
    const log = stack.recorder.drain();
    const start = log.find((e) => e.type === 'session.start')!;
    expect(start.config_version).toBeUndefined();
    expect(start.windows_ms).toBeUndefined();
    expectSameProfile(rebuildProfile(log), live);
    expect(() => metricsFromLog(log)).not.toThrow();
    expect(findAbandonedRun(log, log[0].player_id)).not.toBeUndefined();
    // the same log with the 0.0.5 fields added replays to the same profile
    const withFields = log.map((e) => (e.type === 'session.start' ? { ...e, ...sessionStartPayload('2026-09-30T00:00:00.000Z', true) } : e));
    expectSameProfile(rebuildProfile(withFields), live);
    expect(metricsFromLog(withFields)).toEqual(metricsFromLog(log));
  });

  it('JSON round-trip of the log still rebuilds the identical profile', () => {
    const live = new ProfileAccumulator();
    const { stack } = makeStack(live);
    runBot(stack, 6000);
    stack.recording.flushPending();
    const log = JSON.parse(JSON.stringify(stack.recorder.drain())) as LoggedEvent[];
    expectSameProfile(rebuildProfile(log), live);
  });

  it('rebuild starts after the last obs.reset, while earlier history stays in the log', () => {
    const live = new ProfileAccumulator();
    const { stack } = makeStack(live);
    runBot(stack, 6000);
    stack.recording.resetSession();
    runBot(stack, 6000);
    stack.recording.flushPending();
    const log = stack.recorder.drain();

    expect(log.filter((e) => e.type === 'obs.reset')).toHaveLength(1);
    expect(log.findIndex((e) => e.type === 'obs.action')).toBeLessThan(log.findIndex((e) => e.type === 'obs.reset'));
    expectSameProfile(rebuildProfile(log), live);
  });

  it('orderEvents sorts sessions by their session.start wall clock, then by seq', () => {
    const ev = (session_id: string, seq: number, type = 'x', extra: Record<string, unknown> = {}): LoggedEvent => ({
      v: 2, seq, t_ms: 0, player_id: 'p', session_id, run_idx: 0, room_idx: 0, enc_idx: 0, type, ...extra,
    });
    const later = ev('zzz', 0, 'session.start', { wall_clock_iso: '2026-09-02T00:00:00.000Z' });
    const earlier = ev('aaa', 0, 'session.start', { wall_clock_iso: '2026-09-01T00:00:00.000Z' });
    const ordered = orderEvents([ev('zzz', 1), later, ev('aaa', 1), earlier]);
    expect(ordered.map((e) => `${e.session_id}#${e.seq}`)).toEqual(['aaa#0', 'aaa#1', 'zzz#0', 'zzz#1']);
  });

  describe('filtering by player_id', () => {
    const ev = (player_id: string, seq: number, type: string, extra: Record<string, unknown> = {}): LoggedEvent => ({
      v: 2, seq, t_ms: 0, player_id, session_id: `s-${player_id}`, run_idx: 0, room_idx: 0, enc_idx: 0, type, ...extra,
    });

    it('rebuildProfile replays only the given player, and only that player\'s obs.reset counts', () => {
      const log = [
        ev('me', 0, 'obs.action', { actionType: 'light', weaponId: 'sword_shield' }),
        ev('me', 1, 'obs.action', { actionType: 'heavy', weaponId: 'bow' }),
        ev('other', 0, 'obs.action', { actionType: 'heavy', weaponId: 'bow' }),
        ev('other', 1, 'obs.reset'), // sorts after all of 'me' — must not wipe 'me'
        ev('other', 2, 'obs.action', { actionType: 'charged', weaponId: 'heavy_weapon' }),
        ev('me', 2, 'obs.boundary', { kind: 'room' }),
        ev('other', 3, 'obs.boundary', { kind: 'room' }),
      ];
      const expected = new ProfileAccumulator();
      expected.recordAction('light', 'sword_shield');
      expected.recordAction('heavy', 'bow');
      expected.applyRoomBoundary();
      expectSameProfile(rebuildProfile(log, 'me'), expected);
      expect(rebuildProfile(log, 'me').snapshot('room.exit').counts.action_repertoire).toEqual([2, 2]);

      const other = new ProfileAccumulator();
      other.recordAction('charged', 'heavy_weapon');
      other.applyRoomBoundary();
      expectSameProfile(rebuildProfile(log, 'other'), other);
    });

    it('nextRunIdx counts only the given player\'s runs', () => {
      const log = [ev('me', 0, 'run.start', { run_idx: 2 }), ev('other', 0, 'run.start', { run_idx: 9 })];
      expect(nextRunIdx(log, 'me')).toBe(3);
      expect(nextRunIdx(log, 'other')).toBe(10);
      expect(nextRunIdx(log, 'nobody')).toBe(0);
      expect(nextRunIdx(log)).toBe(10); // no player given: every run counts
    });
  });

  it('malformed obs.* events are skipped and counted instead of corrupting the profile', () => {
    const ev = (seq: number, type: string, extra: Record<string, unknown>): LoggedEvent => ({
      v: 2, seq, t_ms: 0, player_id: 'p', session_id: 's', run_idx: 0, room_idx: 0, enc_idx: 0, type, ...extra,
    });
    const good = [
      ev(0, 'obs.record', { skill: 'distance', num: 1, den: 2 }),
      ev(1, 'obs.outcome', { skill: 'punish', outcome: 'taken' }),
      ev(2, 'obs.action', { actionType: 'light', weaponId: 'sword_shield' }),
      ev(3, 'obs.action', { actionType: 'heavy' }),
      ev(4, 'obs.defense', { label: 'dodge' }),
      ev(20, 'obs.boundary', { kind: 'encounter' }),
      ev(21, 'obs.boundary', { kind: 'room' }),
    ];
    // seq 10–17: replayed before the boundaries, so any bad value that got
    // applied would show up in the folded snapshot
    const bad = [
      ev(10,'obs.record', { skill: 'distance', num: '1', den: 2 }),
      ev(11, 'obs.record', { skill: 'distance', num: 1, den: null }),
      ev(12, 'obs.record', { num: 1, den: 1 }),
      ev(13, 'obs.outcome', { skill: 'punish', outcome: 'won' }),
      ev(14, 'obs.action', { actionType: 'kick' }),
      ev(15, 'obs.action', { actionType: 'light', weaponId: 'laser' }),
      ev(16, 'obs.defense', { label: 'teleport' }),
      ev(17, 'obs.boundary', { kind: 'floor' }),
    ];
    const clean = rebuildProfileWithStats(good);
    const dirty = rebuildProfileWithStats([...good, ...bad]);
    expect(clean.skipped).toBe(0);
    expect(dirty.skipped).toBe(bad.length);
    expectSameProfile(dirty.accumulator, clean.accumulator);
    expect(Number.isFinite(dirty.accumulator.domain('distance', 'trait') ?? 0)).toBe(true);
  });

  it('nextRunIdx continues after the highest run.start, or 0 for an empty log', () => {
    expect(nextRunIdx([])).toBe(0);
    const log = [
      { v: 2, seq: 0, t_ms: 0, player_id: 'p', session_id: 's', run_idx: 3, room_idx: 0, enc_idx: 0, type: 'run.start' },
      { v: 2, seq: 1, t_ms: 0, player_id: 'p', session_id: 's', run_idx: 4, room_idx: 0, enc_idx: 0, type: 'run.start' },
    ] as LoggedEvent[];
    expect(nextRunIdx(log)).toBe(5);
  });
});

describe('replay game-version filter', () => {
  const ev = (session: string, seq: number, type: string, extra: Record<string, unknown> = {}): LoggedEvent => ({
    v: 2, seq, t_ms: 0, player_id: 'p', session_id: session, run_idx: 0, room_idx: 0, enc_idx: 0, type, ...extra,
  });
  const log: LoggedEvent[] = [
    ev('old', 0, 'session.start', { wall_clock_iso: '2026-10-01T00:00:00.000Z', game_version: '0.0.4' }),
    ev('old', 1, 'obs.outcome', { skill: 'punish', outcome: 'missed' }),
    ev('old', 2, 'obs.outcome', { skill: 'punish', outcome: 'missed' }),
    ev('new', 0, 'session.start', { wall_clock_iso: '2026-10-29T00:00:00.000Z', game_version: '0.0.5' }),
    ev('new', 1, 'obs.outcome', { skill: 'punish', outcome: 'taken' }),
    ev('bare', 0, 'obs.outcome', { skill: 'punish', outcome: 'missed' }), // no session.start at all
  ];

  it('without the option every session feeds the profile (unchanged behaviour)', () => {
    const r = rebuildProfileWithStats(log, 'p');
    expect(r.excludedSessions).toBe(0);
    expect(r.accumulator.snapshot('room.exit')).toEqual(rebuildProfile(log, 'p').snapshot('room.exit'));
  });

  it('with the option only the matching sessions count; the others are counted as excluded', () => {
    const filtered = rebuildProfileWithStats(log, 'p', { gameVersion: '0.0.5' });
    expect(filtered.excludedSessions).toBe(2); // 0.0.4 and the session with no session.start
    const onlyNew = rebuildProfile(log.filter((e) => e.session_id === 'new'), 'p');
    expect(filtered.accumulator.snapshot('room.exit')).toEqual(onlyNew.snapshot('room.exit'));
  });

  it('a set of versions keeps every session whose version is in it', () => {
    const both = rebuildProfileWithStats(log, 'p', { gameVersion: ['0.0.4', '0.0.5'] });
    expect(both.excludedSessions).toBe(1); // only the session with no session.start
    const none = rebuildProfileWithStats(log, 'p', { gameVersion: [] });
    expect(none.excludedSessions).toBe(3);
  });

  it('an obs.reset in an excluded session does not wipe the compatible history', () => {
    const withReset = [...log, ev('old', 3, 'obs.reset')];
    const a = rebuildProfileWithStats(withReset, 'p', { gameVersion: '0.0.5' }).accumulator.snapshot('room.exit');
    const b = rebuildProfileWithStats(log, 'p', { gameVersion: '0.0.5' }).accumulator.snapshot('room.exit');
    expect(a).toEqual(b);
  });
});
