import { describe, expect, it } from 'vitest';
import type { LoggedEvent } from '../../telemetry/schema';
import { FLOOR_TILESET, composeFloorWithSkirt } from './composeFloor';
import { DEFAULT_FLOOR_SEED, FloorTracker, arenaRoomFromEvents, buildArenaRoom, floorFromEvents } from './floorFromEvents';
import { floorSeed } from './floorSeed';
import { themeForSeed } from '../arena/arenaTheme';
import { planForSeed } from '../arena/arenaPlan';
import { makeBotStack, runBot } from '../../telemetry/testing/scriptedBot';

let seq = 0;
function ev(type: string, env: { run_idx?: number; room_idx?: number }, payload: Record<string, unknown> = {}): LoggedEvent {
  return {
    v: 2,
    seq: seq++,
    t_ms: 0,
    player_id: 'p',
    session_id: 's',
    run_idx: env.run_idx ?? 0,
    room_idx: env.room_idx ?? 0,
    enc_idx: 0,
    type,
    ...payload, // payload last so malformed fields can be forced in tests
  } as LoggedEvent;
}
const runStart = (run_idx: number, seed: unknown) => ev('run.start', { run_idx }, { seed });
const roomEnter = (room_idx: unknown, run_idx = 0) =>
  ev('room.enter', { run_idx }, { room_idx }) as LoggedEvent;
const expected = (seed: number, room: number) =>
  composeFloorWithSkirt(floorSeed(seed, room), 25, 19, 10, FLOOR_TILESET);
const BOUNDS = { x: 0, y: 0, width: 1600, height: 1200 };
const T = 64;
const room = (seed: number, roomIdx: number) => buildArenaRoom(floorSeed(seed, roomIdx), 25, 19, 10, BOUNDS, T);
const expectedLayout = (seed: number, roomIdx: number) => room(seed, roomIdx).layout;
const tracker = () => new FloorTracker(25, 19, 10, BOUNDS, T);
const fromLog = (events: LoggedEvent[], runIdx: number, roomIdx: number) =>
  arenaRoomFromEvents(events, runIdx, roomIdx, 25, 19, 10, BOUNDS, T);

describe('floorFromEvents', () => {
  it('equals composeFloorWithSkirt for the logged seed and room', () => {
    const events = [runStart(3, 777), ev('room.enter', { run_idx: 3, room_idx: 2 }, { room_idx: 2 })];
    expect(floorFromEvents(events, 3, 2, 25, 19, 10, FLOOR_TILESET)).toEqual(expected(777, 2));
  });

  it('returns null when run.start is missing, run_idx differs or seed is not a finite number', () => {
    expect(floorFromEvents([], 3, 2, 25, 19, 10, FLOOR_TILESET)).toBeNull();
    expect(floorFromEvents([runStart(3, 777)], 4, 2, 25, 19, 10, FLOOR_TILESET)).toBeNull();
    expect(floorFromEvents([runStart(3, 'abc')], 3, 2, 25, 19, 10, FLOOR_TILESET)).toBeNull();
    expect(floorFromEvents([runStart(3, NaN)], 3, 2, 25, 19, 10, FLOOR_TILESET)).toBeNull();
  });
});

describe('FloorTracker', () => {
  it('stores the seed on run.start and builds the floor on room.enter', () => {
    const t = tracker();
    expect(t.apply(runStart(0, 5))).toBeNull();
    expect(t.apply(roomEnter(0))?.layout).toEqual(expectedLayout(5, 0));
    const second = t.apply(roomEnter(1));
    expect(second?.layout).toEqual(expectedLayout(5, 1));
    expect(second?.layout).not.toEqual(expectedLayout(5, 0));
    expect(t.apply(ev('pos.sample', {}))).toBeNull();
  });

  it('uses the default seed when room.enter arrives before any run.start', () => {
    const t = tracker();
    expect(() => t.apply(roomEnter(4))).not.toThrow();
    expect(tracker().apply(roomEnter(4))?.layout).toEqual(expectedLayout(DEFAULT_FLOOR_SEED, 4));
  });

  it('ignores a malformed run.start seed and keeps the previous one', () => {
    const t = tracker();
    t.apply(runStart(0, 5));
    for (const bad of ['abc', NaN, Infinity, undefined, null]) t.apply(runStart(1, bad));
    expect(t.apply(roomEnter(2))?.layout).toEqual(expectedLayout(5, 2));
  });

  it('a new run.start replaces the seed', () => {
    const t = tracker();
    t.apply(runStart(0, 5));
    t.apply(runStart(1, 9));
    expect(t.apply(roomEnter(0))?.layout).toEqual(expectedLayout(9, 0));
  });

  it('room.enter without a numeric room_idx does not throw and yields null', () => {
    const t = tracker();
    expect(t.apply(roomEnter('x'))).toBeNull();
    expect(t.apply(roomEnter(undefined))).toBeNull();
    expect(t.apply(roomEnter(NaN))).toBeNull();
    expect(() => t.apply({} as LoggedEvent)).not.toThrow();
    expect(() => t.apply(null as unknown as LoggedEvent)).not.toThrow();
  });

  it('initial() equals the default seed, room 0', () => {
    expect(tracker().initial().layout).toEqual(expectedLayout(DEFAULT_FLOOR_SEED, 0));
  });
});

describe('FloorTracker extra cases', () => {
  it('initial() ignores the seed stored by run.start', () => {
    const t = tracker();
    t.apply(runStart(0, 5));
    expect(t.initial().layout).toEqual(expectedLayout(DEFAULT_FLOOR_SEED, 0));
  });

  it.each([0, -17, 2 ** 33 + 5])('seed %s is valid and tracker matches arenaRoomFromEvents', (seed) => {
    const t = tracker();
    t.apply(runStart(2, seed));
    for (const r of [0, 3]) {
      const fromTracker = t.apply(roomEnter(r, 2));
      expect(fromTracker?.layout).toEqual(expectedLayout(seed, r));
      expect(fromTracker).toEqual(fromLog([runStart(2, seed)], 2, r));
    }
  });
});

describe('FloorTracker against a real recorded log', () => {
  it('matches arenaRoomFromEvents for every room.enter of a bot session', () => {
    // Seed 9 (was 123) with the original 30000-tick horizon: reaching room 1 needs the bot to kill the 160 HP elite,
    // which seed 9 does by ~15000 ticks; seed 123 needed ~60000, which is why the horizon had been raised to 120000.
    const { stack } = makeBotStack({ seedStart: 9 });
    stack.director.start();
    runBot(stack, 30000);
    const log = JSON.parse(JSON.stringify(stack.recorder.drain())) as LoggedEvent[];

    const starts = log.filter((e) => e.type === 'run.start');
    expect(starts.length).toBeGreaterThanOrEqual(1);
    expect(starts[0].seed).toBe(9);
    expect(Number.isFinite(starts[0].seed)).toBe(true);

    const t = tracker();
    let matches = 0;
    let deepest = 0;
    for (const e of log) {
      const built = t.apply(e);
      if (built === null) continue;
      expect(e.type).toBe('room.enter');
      expect(built).toEqual(fromLog(log, e.run_idx, e.room_idx));
      matches += 1;
      deepest = Math.max(deepest, e.room_idx);
    }
    expect(matches).toBeGreaterThanOrEqual(2);
    expect(deepest).toBeGreaterThan(0);
  });
});

describe('buildArenaRoom', () => {
  const seeds = Array.from({ length: 40 }, (_, i) => floorSeed(0x51ab + i * 7919, i % 5));

  it('buildArenaRoom is deterministic and its props never enter the bounds', () => {
    for (const seed of seeds) {
      const a = buildArenaRoom(seed, 25, 19, 10, BOUNDS, T);
      expect(buildArenaRoom(seed, 25, 19, 10, BOUNDS, T)).toEqual(a);
      expect(a.props.length).toBeGreaterThan(0);
      for (const p of a.props) {
        const inside = p.x >= BOUNDS.x && p.x <= BOUNDS.x + BOUNDS.width && p.y >= BOUNDS.y && p.y <= BOUNDS.y + BOUNDS.height;
        expect(inside, `${p.kind} at ${p.x},${p.y} (seed ${seed})`).toBe(false);
      }
    }
  });

  it('derives theme and plan from the one room seed', () => {
    for (const seed of seeds.slice(0, 10)) {
      const a = buildArenaRoom(seed, 25, 19, 10, BOUNDS, T);
      expect(a.theme).toBe(themeForSeed(seed));
      expect(a.plan).toBe(planForSeed(seed));
    }
    const themes = new Set(seeds.map((s) => buildArenaRoom(s, 25, 19, 10, BOUNDS, T).theme.id));
    const plans = new Set(seeds.map((s) => buildArenaRoom(s, 25, 19, 10, BOUNDS, T).plan));
    expect(themes.size).toBeGreaterThan(1);
    expect(plans.size).toBeGreaterThan(1);
  });

  it('puts the medallion at the centre of its 5x5 slab block, inside the bounds, and keeps the layout plain', () => {
    const a = buildArenaRoom(seeds[0], 25, 19, 10, BOUNDS, T);
    // 25x19 playable cells: medallion cell (12, 9), its centre in world.
    expect(a.medallion).toEqual({ x: 12 * T + T / 2, y: 9 * T + T / 2 });
    const { col0, row0 } = a.layout.playable;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) expect(a.layout.tiles[row0 + 9 + dr][col0 + 12 + dc]).toBe('floor_slab');
    }
    expect(Object.keys(a.layout).sort()).toEqual(['playable', 'tiles']);
  });

  it('has void cells only outside the playable rectangle', () => {
    for (const seed of seeds.slice(0, 10)) {
      const { layout } = buildArenaRoom(seed, 25, 19, 10, BOUNDS, T);
      const { col0, row0, cols, rows } = layout.playable;
      for (let r = row0; r < row0 + rows; r++) {
        for (let c = col0; c < col0 + cols; c++) expect(layout.tiles[r][c]).not.toBeNull();
      }
    }
  });
});

describe('arenaRoomFromEvents', () => {
  it('equals buildArenaRoom for the logged seed and room, null without a usable run.start', () => {
    const events = [runStart(3, 777)];
    expect(fromLog(events, 3, 2)).toEqual(room(777, 2));
    expect(fromLog([], 3, 2)).toBeNull();
    expect(fromLog([runStart(3, 'abc')], 3, 2)).toBeNull();
  });
});
