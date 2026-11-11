// src/telemetry/telemetryRecorder.ts
import type { Encounter } from '../combat/encounter';
import type { ProfileSink } from '../profile/profileSink';
import { SCHEMA_VERSION, type LoggedEvent } from './schema';
import { buildCtx, r1 } from './context';

export const POS_SAMPLE_INTERVAL_MS = 250;

/** Bus events logged with a combat `ctx` (spec §4.3). */
const CONTEXT_EVENTS = [
  'player.action', 'player.dodge', 'player.cancel', 'player.defense', 'player.hit_unmitigated', 'player.hurt',
  'player.death', 'player.stamina_denied', 'player.guard_break', 'enemy.attack_start', 'enemy.hurt', 'enemy.death', 'projectile.hit', 'projectile.expire', 'eprojectile.expire', 'opp.open', 'opp.close',
  'boss.adapt', 'boss.barrage', 'boss.prediction', 'boss.counter',
] as const;

/**
 * Bus events logged as-is, without a combat `ctx` (map items carry their own fields; the enemy wisdom event is
 * encounter metadata, logged right after encounter.start under that encounter's indices).
 */
const PLAIN_EVENTS = ['item.spawn', 'item.pickup', 'item.expire', 'item.use', 'encounter.enemy_wisdom'] as const;

/**
 * Every recorder subscription runs before the game's own handlers (Encounter
 * subscribes first, in its constructor), so an event is always logged before
 * anything its handlers cause — e.g. player.dodge before the player.defense /
 * obs.defense it produces — and its ctx describes the moment of the trigger.
 */
const FIRST = { prepend: true } as const;

export interface TelemetryRecorderOptions {
  playerId: string;
  sessionId: string;
  /** Called right after run.end is logged — the scene persists the buffer then. */
  onRunEnd?: () => void;
}

/**
 * Turns bus events into enveloped LoggedEvents in an in-memory buffer (layer B
 * of the log), and exposes `log()` for the obs.* layer and session.start.
 * Knows nothing about storage: the scene drains the buffer into an EventStore.
 */
export class TelemetryRecorder {
  private buffer: LoggedEvent[] = [];
  private seq = 0;
  private tMs = 0;
  private sinceSampleMs = 0;
  private runIdx = 0;
  private roomIdx = 0;
  private encIdx = 0;
  private lastActionT: number | null = null;
  private encounter: Encounter<ProfileSink> | null = null;
  private listeners = new Set<(e: LoggedEvent) => void>();

  constructor(private readonly opts: TelemetryRecorderOptions) {}

  get nowMs(): number {
    return this.tMs;
  }

  get bufferedCount(): number {
    return this.buffer.length;
  }

  get nextSeq(): number {
    return this.seq;
  }

  /** Called at the end of every log() with the enveloped event. Returns the unsubscribe function. */
  subscribe(listener: (e: LoggedEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  attach(encounter: Encounter<ProfileSink>): void {
    if (this.encounter) throw new Error('TelemetryRecorder already attached');
    this.encounter = encounter;
    const bus = encounter.bus;

    for (const type of CONTEXT_EVENTS) {
      bus.on(type, (payload: unknown) => this.logWithCtx(type, payload), FIRST);
    }
    for (const type of PLAIN_EVENTS) {
      bus.on(type, (payload: unknown) => this.log(type, { ...(payload as Record<string, unknown>) }), FIRST);
    }
    bus.on('run.start', (e) => {
      this.runIdx = e.run_idx;
      this.roomIdx = 0;
      this.encIdx = 0;
      this.lastActionT = null;
      this.log('run.start', { ...e });
    }, FIRST);
    bus.on('room.enter', (e) => {
      this.roomIdx = e.room_idx;
      this.encIdx = 0;
      this.log('room.enter', { ...e });
    }, FIRST);
    bus.on('encounter.start', (e) => {
      this.encIdx = e.enc_idx;
      this.log('encounter.start', { ...e });
    }, FIRST);
    bus.on('encounter.end', (e) => this.log('encounter.end', { ...e }), FIRST);
    bus.on('profile.snapshot', (e) => this.log('profile.snapshot', { partial: e.partial, ...e.snapshot }), FIRST);
    bus.on('run.end', (e) => {
      this.log('run.end', { ...e });
      this.opts.onRunEnd?.();
    }, FIRST);
  }

  /** Call once per fixed step, before the simulation step. */
  beginTick(stepMs: number): void {
    this.tMs += stepMs;
    this.sinceSampleMs += stepMs;
    if (this.sinceSampleMs >= POS_SAMPLE_INTERVAL_MS) {
      this.sinceSampleMs -= POS_SAMPLE_INTERVAL_MS;
      this.samplePositions();
    }
  }

  log(type: string, payload: Record<string, unknown>): void {
    // Envelope last so a payload field can never overwrite it.
    const event: LoggedEvent = {
      ...payload,
      v: SCHEMA_VERSION,
      seq: this.seq++,
      t_ms: r1(this.tMs),
      player_id: this.opts.playerId,
      session_id: this.opts.sessionId,
      run_idx: this.runIdx,
      room_idx: this.roomIdx,
      enc_idx: this.encIdx,
      type,
    };
    this.buffer.push(event);
    for (const l of [...this.listeners]) l(event);
  }

  /**
   * Runs `fn` with the envelope indices set to `indices` — used to close a
   * previous session's run under its own run/room/enc indices — then restores
   * the current ones.
   */
  withIndices(indices: { run_idx: number; room_idx: number; enc_idx: number }, fn: () => void): void {
    const saved = [this.runIdx, this.roomIdx, this.encIdx] as const;
    this.runIdx = indices.run_idx;
    this.roomIdx = indices.room_idx;
    this.encIdx = indices.enc_idx;
    try {
      fn();
    } finally {
      [this.runIdx, this.roomIdx, this.encIdx] = saved;
    }
  }

  drain(): LoggedEvent[] {
    const out = this.buffer;
    this.buffer = [];
    return out;
  }

  /** Puts a drained batch whose write failed back in front of the buffer, so the next drain retries it. */
  requeue(events: readonly LoggedEvent[]): void {
    this.buffer = [...events, ...this.buffer];
  }

  private logWithCtx(type: string, payload: unknown): void {
    const fields: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
    // opp.* payloads carry their own `type` ('dodge' | 'punish'); keep it
    // without clobbering the envelope's event type.
    if ('type' in fields) {
      fields.opp_type = fields.type;
      delete fields.type;
    }
    fields.ctx = buildCtx(this.encounter!, this.lastActionT === null ? null : this.tMs - this.lastActionT);
    this.log(type, fields);
    if (type === 'player.action') this.lastActionT = this.tMs;
  }

  private samplePositions(): void {
    if (!this.encounter) return;
    const p = this.encounter.player;
    const e = this.encounter.assaltante;
    const spent = p.stamina.takeSpent();
    this.log('pos.sample', {
      p: [r1(p.position.x), r1(p.position.y)],
      e: [r1(e.position.x), r1(e.position.y)],
      p_state: p.state,
      e_state: e.state,
      stam: r1(p.stamina.value),
      spent: {
        attack: r1(spent.attack),
        sprint: r1(spent.sprint),
        dodge: r1(spent.dodge),
        block: r1(spent.block),
      },
    });
  }
}
