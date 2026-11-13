import { describe, expect, it } from 'vitest';
import { createAudioEngine } from './audioEngine';

/** Just enough of an AudioContext to count what the engine builds. */
function fakeContext() {
  const counts = { sources: 0, gains: 0, closed: 0, resumed: 0 };
  const gains: Array<{ gain: { value: number } }> = [];
  const param = () => ({
    value: 1,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
  });
  const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
  const source = () => {
    counts.sources++;
    const s = {
      ...node(),
      type: 'sine',
      frequency: param(),
      buffer: null as unknown,
      loop: false,
      onended: null as (() => void) | null,
      start() {},
      stop() {},
    };
    sources.push(s);
    return s;
  };
  const sources: Array<{ onended: (() => void) | null }> = [];
  const ctx = {
    state: 'suspended' as string,
    currentTime: 0,
    sampleRate: 44100,
    destination: node(),
    createOscillator: source,
    createBufferSource: source,
    createGain: () => {
      counts.gains++;
      const g = { ...node(), gain: param() };
      gains.push(g);
      return g;
    },
    createBiquadFilter: () => ({ ...node(), type: 'lowpass', frequency: param(), Q: param() }),
    createBuffer: (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    resume: async () => {
      counts.resumed++;
      ctx.state = 'running';
    },
    close: async () => {
      counts.closed++;
      ctx.state = 'closed';
    },
  };
  return { ctx: ctx as unknown as AudioContext, counts, gains, sources };
}

describe('AudioEngine', () => {
  it('stays silent and never throws without an AudioContext', () => {
    const e = createAudioEngine(null);
    expect(() => {
      e.unlock();
      e.play('parry', 3);
      e.setVolumes({ master: 0.5, sfx: 1, music: 1 });
      e.setMusic('arena');
      e.destroy();
    }).not.toThrow();
  });

  it('stays silent and never throws when the context cannot be created', () => {
    const e = createAudioEngine(() => {
      throw new Error('blocked');
    });
    expect(() => {
      e.unlock();
      e.unlock();
      e.play('hit_light');
      e.setMusic('boss');
      e.destroy();
    }).not.toThrow();
  });

  it('creates the context only on unlock, and plays nothing before it', () => {
    let made = 0;
    const f = fakeContext();
    const e = createAudioEngine(() => {
      made++;
      return f.ctx;
    });
    e.play('hit_light');
    expect(made).toBe(0);
    expect(f.counts.sources).toBe(0);
    e.unlock();
    e.unlock();
    expect(made).toBe(1);
    expect(f.counts.resumed).toBe(1);
    e.play('hit_light');
    expect(f.counts.sources).toBeGreaterThan(0);
  });

  it('does not stack the same sound inside 40 ms', () => {
    let now = 0;
    const f = fakeContext();
    const e = createAudioEngine(() => f.ctx, () => now);
    e.unlock();
    e.play('hit_light');
    const once = f.counts.sources;
    now = 20;
    e.play('hit_light');
    expect(f.counts.sources).toBe(once);
    now = 45;
    e.play('hit_light');
    expect(f.counts.sources).toBe(once * 2);
    // A different sound is not held back by it.
    e.play('block');
    expect(f.counts.sources).toBeGreaterThan(once * 2);
  });

  it('drops new voices past 16 at once, and takes them again as voices end', () => {
    let now = 0;
    const f = fakeContext();
    const e = createAudioEngine(() => f.ctx, () => now);
    e.unlock();
    for (let i = 0; i < 40; i++) {
      now += 50;
      e.play('ui_move');
    }
    const capped = f.counts.sources;
    expect(e.activeVoices).toBe(16);
    now += 50;
    e.play('ui_move');
    expect(f.counts.sources).toBe(capped);
    for (const s of f.sources) s.onended?.();
    expect(e.activeVoices).toBe(0);
    now += 50;
    e.play('ui_move');
    expect(f.counts.sources).toBeGreaterThan(capped);
  });

  it('applies the volumes to the master, sfx and music gains', () => {
    const f = fakeContext();
    const e = createAudioEngine(() => f.ctx);
    e.unlock();
    e.setVolumes({ master: 0, sfx: 0.5, music: 0.2 });
    expect(e.gains).toEqual({ master: 0, sfx: 0.5, music: 0.2 });
    // Volumes set before the unlock are kept for when the context exists.
    const g = fakeContext();
    const later = createAudioEngine(() => g.ctx);
    later.setVolumes({ master: 0.3, sfx: 1, music: 1 });
    later.unlock();
    expect(later.gains.master).toBe(0.3);
  });

  it('ducks the music (pause) and restores it, keeping the chosen volume across a change', () => {
    const f = fakeContext();
    const e = createAudioEngine(() => f.ctx);
    e.unlock();
    e.setVolumes({ master: 1, sfx: 1, music: 0.6 });
    e.setDucked(true);
    expect(e.gains.music).toBeCloseTo(0.6 * 0.3, 5);
    expect(e.gains.sfx).toBe(1);
    e.setVolumes({ master: 1, sfx: 1, music: 1 }); // the options change while paused
    expect(e.gains.music).toBeCloseTo(0.3, 5);
    e.setDucked(false);
    expect(e.gains.music).toBe(1);
    // Ducked before the context exists: applied when it is created.
    const g = fakeContext();
    const later = createAudioEngine(() => g.ctx);
    later.setDucked(true);
    later.unlock();
    expect(later.gains.music).toBeCloseTo(0.6 * 0.3, 5);
  });

  it('destroy closes the context and nothing plays after it', () => {
    const f = fakeContext();
    const e = createAudioEngine(() => f.ctx);
    e.unlock();
    e.destroy();
    expect(f.counts.closed).toBe(1);
    const before = f.counts.sources;
    e.play('parry');
    e.unlock();
    expect(f.counts.sources).toBe(before);
    expect(() => e.destroy()).not.toThrow();
  });
});
