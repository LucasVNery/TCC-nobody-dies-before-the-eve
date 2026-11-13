// src/telemetry/telemetryRecorder.test.ts
import { describe, it, expect } from 'vitest';
import { ProfileAccumulator } from '../profile/profileAccumulator';
import { createTelemetryStack } from './stack';
import { GAME_VERSION, CONFIG_VERSION, VISUAL_VERSION, windowsMs, sessionStartPayload, type LoggedEvent } from './schema';
import { PLAYER_START } from '../game/runDirector';
import { primeElite } from '../combat/testing/eliteTestKit';
import { TelemetryRecorder } from './telemetryRecorder';

function makeStack(onRunEnd?: () => void) {
  let seed = 1;
  return createTelemetryStack({
    accumulator: new ProfileAccumulator(),
    playerId: 'player-1',
    sessionId: 'session-1',
    firstRunIdx: 0,
    nextSeed: () => seed++,
    entitySize: 20,
    onRunEnd,
  });
}

function ofType(events: LoggedEvent[], type: string) {
  return events.filter((e) => e.type === type);
}

describe('TelemetryRecorder', () => {
  it('stamps every event with the full envelope and a monotonic seq', () => {
    const stack = makeStack();
    stack.director.start();
    for (let i = 0; i < 120; i++) stack.step(1000 / 60);
    const events = stack.recorder.drain();

    expect(events.slice(0, 3).map((e) => e.type)).toEqual(['run.start', 'room.enter', 'encounter.start']);
    events.forEach((e, i) => {
      expect(e.v).toBe(2);
      expect(e.seq).toBe(i);
      expect(e.player_id).toBe('player-1');
      expect(e.session_id).toBe('session-1');
      expect(e.run_idx).toBe(0);
      expect(typeof e.t_ms).toBe('number');
    });
    for (let i = 1; i < events.length; i++) expect(events[i].t_ms).toBeGreaterThanOrEqual(events[i - 1].t_ms);
    expect(stack.recorder.drain()).toEqual([]);
  });

  it('samples positions every 250ms of simulation time', () => {
    const stack = makeStack();
    stack.director.start();
    stack.recorder.drain();
    for (let i = 0; i < 100; i++) stack.step(10); // 1000ms
    const samples = ofType(stack.recorder.drain(), 'pos.sample');
    expect(samples.map((s) => s.t_ms)).toEqual([250, 500, 750, 1000]);
    expect(samples[0]).toMatchObject({ p: [expect.any(Number), expect.any(Number)], p_state: expect.any(String) });
  });

  it('pos.sample carries stam and the spend since the previous sample, then zero', () => {
    const stack = makeStack();
    stack.director.start();
    stack.recorder.drain();
    stack.encounter.player.stamina.spend(12, 'attack');
    stack.encounter.player.stamina.spend(30, 'dodge');
    for (let i = 0; i < 50; i++) stack.step(10); // 500ms: two samples
    const samples = ofType(stack.recorder.drain(), 'pos.sample');
    expect(samples).toHaveLength(2);
    expect(typeof samples[0].stam).toBe('number');
    expect(samples[0].spent).toEqual({ attack: 12, sprint: 0, dodge: 30, block: 0 });
    expect(samples[1].spent).toEqual({ attack: 0, sprint: 0, dodge: 0, block: 0 });
  });

  it('item events are logged as plain events, without ctx', () => {
    const stack = makeStack();
    stack.director.start();
    stack.recorder.drain();
    const bus = stack.encounter.bus;
    bus.emit('item.spawn', { item_id: 'item-0', kind: 'bomb', x: 300, y: 400 });
    bus.emit('item.pickup', { item_id: 'item-0', kind: 'bomb', wait_ms: 1200 });
    bus.emit('item.use', { kind: 'bomb', hp: 100, dist_to_enemy: 90, held_ms: 800, effective: true });
    bus.emit('item.expire', { item_id: 'item-1', kind: 'heal', reason: 'timeout' });
    const events = stack.recorder.drain().filter((e) => e.type.startsWith('item.'));
    expect(events.map((e) => e.type)).toEqual(['item.spawn', 'item.pickup', 'item.use', 'item.expire']);
    for (const e of events) expect(e.ctx).toBeUndefined();
    expect(events[1]).toMatchObject({ item_id: 'item-0', kind: 'bomb', wait_ms: 1200 });
    expect(events[2]).toMatchObject({ hp: 100, dist_to_enemy: 90, held_ms: 800, effective: true });
  });

  it('a boss.entry snapshot logs levels and applied top-level; boss.adapt and boss.barrage carry a ctx', () => {
    const stack = makeStack();
    stack.director.start();
    stack.recorder.drain();
    const bus = stack.encounter.bus;
    const levels = { far: 0, passive_defense: 1, dodge_abuse: 0.5, reflex_dash: 0 };
    bus.emit('profile.snapshot', {
      partial: false,
      snapshot: {
        ...stack.accumulator.snapshot('boss.entry'),
        levels,
        applied: { dash_cooldown_ms: 3250, advance_mult: 1.2 },
      },
    });
    bus.emit('boss.adapt', {
      habit: 'dodge_abuse', level: 0.5, runs_qualifying: 3, runs_window: 5, confidence: 0.7, active: true, provisional: false,
      dash_cooldown_ms: 3250, advance_mult: 1.2,
    });
    bus.emit('boss.barrage', { strikes: 4, chance: 0.5, duration_mult: 1.5, level: 1, pause_ms: 0 });
    const events = stack.recorder.drain();
    const [snap] = ofType(events, 'profile.snapshot');
    expect(snap).toMatchObject({
      type: 'profile.snapshot', at: 'boss.entry', partial: false, levels,
      applied: { dash_cooldown_ms: 3250, advance_mult: 1.2 }, target: null, lambda: 0,
    });
    const [adapt] = ofType(events, 'boss.adapt');
    expect(adapt).toMatchObject({
      habit: 'dodge_abuse', level: 0.5, runs_qualifying: 3, runs_window: 5, confidence: 0.7, active: true, provisional: false,
      dash_cooldown_ms: 3250, advance_mult: 1.2, run_idx: 0,
    });
    expect(adapt.ctx).toMatchObject({ e_hp: 160 });
    const [barrage] = ofType(events, 'boss.barrage');
    expect(barrage).toMatchObject({ strikes: 4, chance: 0.5, duration_mult: 1.5, level: 1, pause_ms: 0 });
    expect(barrage.ctx).toMatchObject({ e_hp: 160 });
  });

  it('boss.prediction carries the boss ctx', () => {
    const stack = makeStack();
    stack.director.start();
    stack.recorder.drain();
    stack.encounter.bus.emit('boss.prediction', {
      top1: 'dodge', p1: 0.8, entropy: 1.2, w: 0.5, tau: 0.6, acted: true, move: ['chain', 'tilt'],
      deliberate_error: false, used_class: 'dodge',
    });
    const [pred] = ofType(stack.recorder.drain(), 'boss.prediction');
    expect(pred).toMatchObject({ top1: 'dodge', acted: true, move: ['chain', 'tilt'], used_class: 'dodge' });
    expect(pred.ctx).toMatchObject({ e_hp: 160 });
  });

  it('a room.exit snapshot has no levels/applied fields', () => {
    const stack = makeStack();
    stack.director.start();
    stack.encounter.player.takeDamage(999);
    stack.step(16);
    const [snap] = ofType(stack.recorder.drain(), 'profile.snapshot');
    expect(snap.at).toBe('room.exit');
    expect('levels' in snap).toBe(false);
    expect('applied' in snap).toBe(false);
  });

  it('player.stamina_denied is logged with ctx.p_stam', () => {
    const stack = makeStack();
    stack.director.start();
    stack.recorder.drain();
    stack.encounter.player.stamina.spend(150, 'attack');
    stack.encounter.player.tryAction('sword_shield.light');
    const denied = ofType(stack.recorder.drain(), 'player.stamina_denied');
    expect(denied).toHaveLength(1);
    expect((denied[0].ctx as Record<string, unknown>).p_stam).toBe(0);
  });

  it('attaches ctx to combat events, with time since the previous action', () => {
    const stack = makeStack();
    stack.director.start();
    stack.encounter.player.tryAction('sword_shield.light');
    for (let i = 0; i < 40; i++) stack.step(10); // 400ms, light attack long finished
    stack.encounter.player.tryAction('sword_shield.light');
    const actions = ofType(stack.recorder.drain(), 'player.action');

    expect(actions).toHaveLength(2);
    const first = actions[0].ctx as Record<string, unknown>;
    const second = actions[1].ctx as Record<string, unknown>;
    expect(first.ms_since_last_action).toBeNull();
    expect(second.ms_since_last_action).toBe(400);
    expect(first).toMatchObject({
      p_pos: [PLAYER_START.x, PLAYER_START.y],
      p_hp: 100,
      e_hp: 160,
      weapon: 'sword_shield',
      p_state: 'acting',
    });
    expect(actions[0]).toMatchObject({ actionId: 'sword_shield.light', actionType: 'light', weaponId: 'sword_shield' });
  });

  it('keeps the envelope type and renames an opportunity payload type to opp_type', () => {
    const stack = makeStack();
    stack.director.start();
    stack.encounter.respawnEnemy({ x: PLAYER_START.x + 30, y: PLAYER_START.y }, 'source_interrupted');
    primeElite(stack.encounter.assaltante); // skip the opening delay: these tests look at the first attack
    stack.step(16); // Assaltante attacks -> opp.open
    const opens = ofType(stack.recorder.drain(), 'opp.open');
    expect(opens).toHaveLength(1);
    expect(opens[0].opp_type).toBe('dodge');
    expect(opens[0].type).toBe('opp.open');
  });

  it('logs obs.* from the recording profile and calls onRunEnd after run.end', () => {
    let runEnds = 0;
    const stack = makeStack(() => { runEnds += 1; });
    stack.director.start();
    stack.encounter.player.tryAction('sword_shield.light');
    stack.encounter.player.takeDamage(999);
    stack.step(16);
    const events = stack.recorder.drain();
    expect(ofType(events, 'obs.action')).toHaveLength(1);
    expect(ofType(events, 'obs.boundary').map((e) => e.kind)).toEqual(['encounter', 'room']);
    expect(ofType(events, 'run.end')).toHaveLength(1);
    expect(runEnds).toBe(1);
    const runStarts = ofType(events, 'run.start');
    expect(runStarts[runStarts.length - 1].run_idx).toBe(1);
  });

  describe('log order is causal order (triggers before their effects)', () => {
    const idx = (events: LoggedEvent[], pred: (e: LoggedEvent) => boolean) => events.findIndex(pred);

    it('player.dodge precedes the player.defense (and obs.defense) it causes', () => {
      const stack = makeStack();
      stack.director.start();
      stack.encounter.respawnEnemy({ x: PLAYER_START.x + 30, y: PLAYER_START.y }, 'source_interrupted');
      primeElite(stack.encounter.assaltante); // skip the opening delay: these tests look at the first attack
      stack.step(16); // Assaltante starts its attack
      for (let i = 0; i < 24; i++) stack.step(16); // dodge is credited at the strike: press it ~60 ms before the 450 ms telegraph ends
      stack.encounter.player.tryDodge();
      for (let i = 0; i < 6; i++) stack.step(16); // strike lands while the i-frames are up
      const events = stack.recorder.drain();
      const dodge = idx(events, (e) => e.type === 'player.dodge');
      const defense = idx(events, (e) => e.type === 'player.defense' && e.label === 'dodge');
      const obs = idx(events, (e) => e.type === 'obs.defense' && e.label === 'dodge');
      expect(dodge).toBeGreaterThanOrEqual(0);
      expect(defense).toBeGreaterThan(dodge);
      expect(obs).toBeGreaterThan(dodge);
      // ctx describes the moment of the dodge itself
      expect((events[dodge].ctx as Record<string, unknown>).e_state).toBe('attacking');
    });

    it('player.action precedes the opp.close{missed} it causes', () => {
      const stack = makeStack();
      stack.director.start();
      stack.encounter.respawnEnemy({ x: PLAYER_START.x + 30, y: PLAYER_START.y }, 'source_interrupted');
      primeElite(stack.encounter.assaltante); // skip the opening delay: these tests look at the first attack
      stack.step(16); // Assaltante starts its attack -> dodge window open
      stack.encounter.player.tryAction('sword_shield.light');
      const events = stack.recorder.drain();
      const action = idx(events, (e) => e.type === 'player.action');
      const missed = idx(events, (e) => e.type === 'opp.close' && e.outcome === 'missed');
      expect(action).toBeGreaterThanOrEqual(0);
      expect(missed).toBeGreaterThan(action);
      expect(idx(events, (e) => e.type === 'obs.action')).toBeGreaterThan(action);
    });

    it('enemy.attack_start precedes its opp.open', () => {
      const stack = makeStack();
      stack.director.start();
      stack.encounter.respawnEnemy({ x: PLAYER_START.x + 30, y: PLAYER_START.y }, 'source_interrupted');
      primeElite(stack.encounter.assaltante); // skip the opening delay: these tests look at the first attack
      stack.step(16);
      const events = stack.recorder.drain();
      const start = idx(events, (e) => e.type === 'enemy.attack_start');
      const open = idx(events, (e) => e.type === 'opp.open' && e.opp_type === 'dodge');
      expect(start).toBeGreaterThanOrEqual(0);
      expect(open).toBeGreaterThan(start);
    });

    it('an expired dodge window precedes the retreat defense it causes', () => {
      const stack = makeStack();
      stack.director.start();
      stack.encounter.respawnEnemy({ x: PLAYER_START.x + 30, y: PLAYER_START.y }, 'source_interrupted');
      primeElite(stack.encounter.assaltante); // skip the opening delay: these tests look at the first attack
      stack.step(16); // attack starts
      // walk away so the swing misses and the dodge window expires
      stack.encounter.setPlayerMoveInput(-1, 0);
      for (let i = 0; i < 120; i++) stack.step(16);
      const events = stack.recorder.drain();
      const expired = idx(events, (e) => e.type === 'opp.close' && e.opp_type === 'dodge' && e.outcome === 'expired');
      const retreat = idx(events, (e) => e.type === 'player.defense' && e.label === 'retreat');
      expect(expired).toBeGreaterThanOrEqual(0);
      expect(retreat).toBeGreaterThan(expired);
    });

    it('player.cancel is logged with ctx and precedes the player.dodge it causes', () => {
      const stack = makeStack();
      stack.director.start();
      const player = stack.encounter.player;
      player.tryAction('sword_shield.light');
      stack.step(16 * 13); // past lockedMs (200ms) and into the recovery
      expect(player.isInRecovery).toBe(true);
      player.tryDodge();
      const events = stack.recorder.drain();
      const cancel = idx(events, (e) => e.type === 'player.cancel');
      const dodge = idx(events, (e) => e.type === 'player.dodge');
      expect(cancel).toBeGreaterThanOrEqual(0);
      expect(dodge).toBeGreaterThan(cancel);
      expect(events[cancel].by).toBe('dash');
      expect(events[cancel].actionId).toBe('sword_shield.light');
      expect(events[cancel].ctx).toBeDefined();
    });
  });

  it('requeue puts a failed batch back in front of the buffer, so the next drain retries it in order', () => {
    const stack = makeStack();
    stack.director.start();
    const failed = stack.recorder.drain();
    stack.step(300); // more events arrive while the write was failing (pos.sample at 250ms)
    stack.recorder.requeue(failed);
    const retried = stack.recorder.drain();
    expect(retried.slice(0, failed.length)).toEqual(failed);
    expect(retried.length).toBeGreaterThan(failed.length);
    retried.forEach((e, i) => expect(e.seq).toBe(i));
    expect(stack.recorder.drain()).toEqual([]);
  });

  it('flushPending before drain puts the pending aggregated record in the buffer', () => {
    const stack = makeStack();
    stack.director.start();
    stack.step(16); // one distance record, not yet flushed (< 250ms)
    stack.recorder.drain();
    stack.recording.flushPending();
    const records = ofType(stack.recorder.drain(), 'obs.record');
    expect(records.map((r) => r.skill)).toContain('distance');
  });
});

describe('game version', () => {
  it('declares the current game version', () => {
    expect(GAME_VERSION).toBe('0.0.11'); // bumped for defense per weapon
    expect(CONFIG_VERSION).toBe('0.0.11-c1');
  });

  it('windowsMs carries the nine window values (swing telegraph from ELITE_TELEGRAPH_MS)', () => {
    expect(windowsMs()).toEqual({
      // dodge_cooldown added with the 2.5 s dash cooldown
      iframes: 200, perfect: 110, parry: 150, buffer: 170, dodge_cooldown: 2500,
      telegraph_swing: 450, telegraph_combo: 320, telegraph_lunge: 500, telegraph_charge: 650, telegraph_slam: 700,
    });
  });

  it('the shared session.start payload has config_version and windows_ms', () => {
    const p = sessionStartPayload('2026-10-29T00:00:00.000Z', true);
    expect(p.config_version).toBe('0.0.11-c1');
    expect(p.game_version).toBe('0.0.11');
    expect(p.windows_ms).toEqual(windowsMs());
    expect(p.persistent).toBe(true);
  });

  it('subscribe delivers every logged event in order and unsubscribe stops it', () => {
    const rec = new TelemetryRecorder({ playerId: 'p', sessionId: 's' });
    const seen: LoggedEvent[] = [];
    const unsubscribe = rec.subscribe((e) => seen.push(e));
    rec.log('x', {});
    rec.log('x', {});
    expect(seen.map((e) => e.seq)).toEqual([0, 1]);
    unsubscribe();
    rec.log('x', {});
    expect(seen).toHaveLength(2);
  });

  it('bufferedCount and nextSeq follow log, drain and requeue', () => {
    const rec = new TelemetryRecorder({ playerId: 'p', sessionId: 's' });
    rec.log('x', {});
    rec.log('x', {});
    expect(rec.bufferedCount).toBe(2);
    expect(rec.nextSeq).toBe(2);
    const batch = rec.drain();
    expect(rec.bufferedCount).toBe(0);
    expect(rec.nextSeq).toBe(2);
    rec.requeue(batch);
    expect(rec.bufferedCount).toBe(2);
  });
});

describe('session.start visual fields (rework visual, spec §9)', () => {
  const ISO = '2026-11-11T00:00:00.000Z';
  const VISUAL = { version: VISUAL_VERSION, options: { shake: 'full', flashes: true, sound: true } };

  it('are absent without a visual info, so agent logs stay as they were', () => {
    const p = sessionStartPayload(ISO, true, 0.35);
    expect('visual_version' in p).toBe(false);
    expect('visual_options' in p).toBe(false);
  });

  it('are the only difference a visual info makes; the game version is untouched', () => {
    const plain = sessionStartPayload(ISO, true, 0.35);
    const { visual_version, visual_options, ...rest } = sessionStartPayload(ISO, true, 0.35, VISUAL);
    expect(visual_version).toBe('v2-epico-e4-hud-fluxo');
    expect(visual_options).toEqual(VISUAL.options);
    expect(rest).toEqual(plain);
    expect(rest.game_version).toBe('0.0.11');
    expect(GAME_VERSION).toBe('0.0.11');
  });
});
