import { describe, expect, it } from 'vitest';
import type { LoggedEvent } from '../telemetry/schema';
import type { AudioEngine, MusicMode } from './audioEngine';
import { AudioDirector } from './audioDirector';

const ev = (type: string, payload: Record<string, unknown> = {}): LoggedEvent =>
  ({ v: 2, seq: 0, t_ms: 0, player_id: 'p', session_id: 's', run_idx: 0, room_idx: 0, enc_idx: 0, type, ...payload }) as LoggedEvent;

function fakeEngine() {
  const played: Array<[string, number | undefined]> = [];
  const music: MusicMode[] = [];
  const engine: AudioEngine = {
    unlock() {},
    play: (id, level) => void played.push([id, level]),
    setMusic: (mode) => void music.push(mode),
    setVolumes() {},
    setHidden() {},
    setDucked() {},
    destroy() {},
    activeVoices: 0,
    gains: { master: 1, sfx: 1, music: 1 },
  };
  return { engine, played, music };
}

describe('AudioDirector', () => {
  it('plays the sound of every cue of an event, at the cue level', () => {
    const f = fakeEngine();
    const d = new AudioDirector(f.engine, () => 0);
    d.handleEvent(ev('player.defense', { label: 'parry' }));
    d.handleEvent(ev('enemy.hurt', { dmg: 30, actionId: 'sword_shield.heavy' }));
    expect(f.played).toEqual([['parry', 3], ['hit_heavy', 2]]);
  });

  it('plays nothing for events without a cue', () => {
    const f = fakeEngine();
    const d = new AudioDirector(f.engine, () => 0);
    d.handleEvent(ev('ping'));
    d.handleEvent(ev('obs.record', { skill: 'distance' }));
    expect(f.played).toEqual([]);
  });

  it('switches the music only when the room kind changes', () => {
    const f = fakeEngine();
    const d = new AudioDirector(f.engine, () => 0);
    d.update(1, false);
    d.update(1, false);
    expect(f.music).toEqual(['arena']);
    d.update(1, true);
    d.update(1, true);
    expect(f.music).toEqual(['arena', 'boss']);
    d.update(1, false);
    expect(f.music).toEqual(['arena', 'boss', 'arena']);
  });

  it('beats every 900 ms while health is low and the player is alive', () => {
    let now = 0;
    const f = fakeEngine();
    const d = new AudioDirector(f.engine, () => now);
    for (const t of [0, 500, 900, 1000, 1800]) {
      now = t;
      d.update(0.2, false);
    }
    expect(f.played.filter(([id]) => id === 'low_hp_beat')).toHaveLength(3);
    now = 5000;
    d.update(0, false); // dead
    d.update(0.25, false); // exactly at the threshold
    d.update(1, false);
    expect(f.played.filter(([id]) => id === 'low_hp_beat')).toHaveLength(3);
  });

  it('after stop it neither beats nor plays cues nor touches the music', () => {
    let now = 0;
    const f = fakeEngine();
    const d = new AudioDirector(f.engine, () => now);
    d.update(1, false);
    d.stop();
    now = 2000;
    d.update(0.2, true);
    d.handleEvent(ev('player.defense', { label: 'parry' }));
    expect(f.played).toEqual([]);
    expect(f.music).toEqual(['arena']);
  });

  it('a new director on the same engine does not restart music already in the right mode twice', () => {
    const f = fakeEngine();
    const first = new AudioDirector(f.engine, () => 0);
    first.update(1, false);
    first.stop();
    const second = new AudioDirector(f.engine, () => 0);
    second.update(1, false);
    second.update(1, false);
    // One request per director; the engine itself ignores a request for the mode it is already in.
    expect(f.music).toEqual(['arena', 'arena']);
  });
});
