/** Presentation state machine for run flow holds (encounter, room, death). No Phaser. */

export type FlowPhase = 'play' | 'encounter' | 'room' | 'death';

export interface RunSummary {
  cause: 'death' | 'victory' | 'abandoned';
  durationMs: number;
  roomsCleared: number;
  encountersCleared: number;
}

export const HOLD_MS = { encounter: 500, room: 1100 } as const;

type FlowEvent = { type: string; [key: string]: unknown };

export class FlowModel {
  phase: FlowPhase = 'play';
  elapsedMs = 0;
  roomIdx = 0;
  summary: RunSummary | null = null;
  private queuedRoom: number | null = null;

  get holding(): boolean {
    return this.phase !== 'play';
  }

  /** Feeds one logged event. Order inside a step matters (death, run.end, room.enter, encounter.start). */
  note(e: FlowEvent): void {
    switch (e.type) {
      case 'player.death':
        this.phase = 'death';
        this.elapsedMs = 0;
        this.queuedRoom = null;
        break;
      case 'run.end':
        this.summary = {
          cause: e.cause as RunSummary['cause'],
          durationMs: e.duration_ms as number,
          roomsCleared: e.rooms_cleared as number,
          encountersCleared: e.encounters_cleared as number,
        };
        break;
      case 'room.enter':
        if (this.phase === 'death') this.queuedRoom = e.room_idx as number;
        else this.enterRoom(e.room_idx as number);
        break;
      case 'encounter.start':
        if (this.phase === 'play') {
          this.phase = 'encounter';
          this.elapsedMs = 0;
        }
        break;
    }
  }

  /** Starts the room hold for a run already in progress (no event seen). */
  begin(roomIdx: number): void {
    if (this.phase === 'room' || this.phase === 'death') return;
    this.enterRoom(roomIdx);
  }

  /** Advances the hold; true only on the frame a timed hold (encounter/room) ends. */
  tick(deltaMs: number): boolean {
    if (this.phase === 'play' || !(deltaMs > 0)) return false;
    this.elapsedMs += deltaMs;
    if (this.phase === 'death') return false;
    if (this.elapsedMs >= HOLD_MS[this.phase]) {
      this.phase = 'play';
      this.elapsedMs = 0;
      return true;
    }
    return false;
  }

  /** Leaves the death screen into the queued room of the next run. */
  confirmDeath(): void {
    if (this.phase !== 'death') return;
    const idx = this.queuedRoom ?? 0;
    this.queuedRoom = null;
    this.summary = null;
    this.enterRoom(idx);
  }

  private enterRoom(idx: number): void {
    this.phase = 'room';
    this.roomIdx = idx;
    this.elapsedMs = 0;
  }
}
