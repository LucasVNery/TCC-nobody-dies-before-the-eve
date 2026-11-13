import { describe, expect, it } from 'vitest';
import { FlowModel, HOLD_MS } from './flowModel';

describe('FlowModel', () => {
  it('starts in play, not holding', () => {
    const m = new FlowModel();
    expect(m.phase).toBe('play');
    expect(m.holding).toBe(false);
    expect(m.summary).toBeNull();
  });

  it('room.enter holds the room phase for HOLD_MS.room', () => {
    const m = new FlowModel();
    m.note({ type: 'room.enter', room_idx: 2 });
    expect(m.phase).toBe('room');
    expect(m.holding).toBe(true);
    expect(m.roomIdx).toBe(2);
    expect(m.elapsedMs).toBe(0);
    expect(m.tick(HOLD_MS.room - 1)).toBe(false);
    expect(m.phase).toBe('room');
    expect(m.tick(1)).toBe(true);
    expect(m.phase).toBe('play');
  });

  it('encounter.start in play holds for HOLD_MS.encounter', () => {
    const m = new FlowModel();
    m.note({ type: 'encounter.start' });
    expect(m.phase).toBe('encounter');
    expect(m.tick(499)).toBe(false);
    expect(m.tick(1)).toBe(true);
    expect(m.phase).toBe('play');
  });

  it('encounter.start right after room.enter keeps room and does not restart time', () => {
    const m = new FlowModel();
    m.note({ type: 'room.enter', room_idx: 1 });
    m.tick(300);
    m.note({ type: 'encounter.start' });
    expect(m.phase).toBe('room');
    expect(m.elapsedMs).toBe(300);
  });

  it('death never ends and elapsed grows; later room.enter does not change phase', () => {
    const m = new FlowModel();
    m.note({ type: 'player.death' });
    expect(m.phase).toBe('death');
    expect(m.tick(100000)).toBe(false);
    expect(m.phase).toBe('death');
    expect(m.elapsedMs).toBe(100000);
    m.note({ type: 'room.enter', room_idx: 0 });
    expect(m.phase).toBe('death');
  });

  it('death after room.enter in the same step wins', () => {
    const m = new FlowModel();
    m.note({ type: 'room.enter', room_idx: 3 });
    m.note({ type: 'player.death' });
    expect(m.phase).toBe('death');
  });

  it('run.end fills the summary', () => {
    const m = new FlowModel();
    m.note({ type: 'run.end', cause: 'death', duration_ms: 90500, rooms_cleared: 1, encounters_cleared: 4 });
    expect(m.summary).toEqual({ cause: 'death', durationMs: 90500, roomsCleared: 1, encountersCleared: 4 });
  });

  it('confirmDeath applies the queued room and clears the summary', () => {
    const m = new FlowModel();
    m.note({ type: 'player.death' });
    m.note({ type: 'run.end', cause: 'death', duration_ms: 1, rooms_cleared: 0, encounters_cleared: 0 });
    m.note({ type: 'room.enter', room_idx: 0 });
    m.tick(500);
    m.confirmDeath();
    expect(m.phase).toBe('room');
    expect(m.roomIdx).toBe(0);
    expect(m.elapsedMs).toBe(0);
    expect(m.summary).toBeNull();
  });

  it('confirmDeath outside death does nothing', () => {
    const m = new FlowModel();
    m.note({ type: 'room.enter', room_idx: 2 });
    m.tick(10);
    m.confirmDeath();
    expect(m.phase).toBe('room');
    expect(m.roomIdx).toBe(2);
    expect(m.elapsedMs).toBe(10);
  });

  it('begin enters room from play but does not restart an ongoing room', () => {
    const m = new FlowModel();
    m.begin(0);
    expect(m.phase).toBe('room');
    m.tick(400);
    m.begin(0);
    expect(m.elapsedMs).toBe(400);
  });

  it('non-positive deltas do not advance', () => {
    const m = new FlowModel();
    m.begin(0);
    expect(m.tick(0)).toBe(false);
    expect(m.tick(-50)).toBe(false);
    expect(m.elapsedMs).toBe(0);
  });
});
