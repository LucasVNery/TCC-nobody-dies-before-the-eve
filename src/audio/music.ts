// src/audio/music.ts
// Plays the score (musicScore) on a Web Audio context: a look-ahead scheduler and four simple synthesized voices.
import type { MusicMode } from './audioEngine';
import { MUSIC_BPM, scoreBar, type NoteEvent } from './musicScore';

export interface MusicPlayer {
  /** Crossfades to the mode. Asking for the mode already playing does nothing (no restart, no second copy). */
  setMode(mode: MusicMode): void;
  destroy(): void;
}

const TICK_MS = 100;
/** A bar is scheduled once its start is this close. */
const LOOKAHEAD_S = 0.3;
const CROSSFADE_S = 1.5;
const SILENCE = 0.0001;
const BEATS_PER_BAR = 4;

interface Track {
  mode: 'arena' | 'boss';
  bus: GainNode;
  bar: number;
  nextBarAt: number;
}

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export function createMusicPlayer(ctx: AudioContext, out: AudioNode): MusicPlayer {
  let mode: MusicMode = 'off';
  let track: Track | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let noise: AudioBuffer | null = null;
  let destroyed = false;

  const noiseBuffer = (): AudioBuffer => {
    if (!noise) {
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.2), ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    return noise;
  };

  /** One oscillator through an attack / hold / release envelope into `to`. */
  const voice = (
    to: AudioNode, type: OscillatorType, freq: number, at: number, length: number,
    peak: number, attack: number, release: number, detuneCents = 0,
  ): void => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (detuneCents !== 0) osc.detune.setValueAtTime(detuneCents, at);
    const env = ctx.createGain();
    const hold = Math.max(at + attack, at + length - release);
    env.gain.setValueAtTime(SILENCE, at);
    env.gain.linearRampToValueAtTime(peak, at + attack);
    env.gain.setValueAtTime(peak, hold);
    env.gain.exponentialRampToValueAtTime(SILENCE, hold + release);
    osc.connect(env);
    env.connect(to);
    osc.onended = () => env.disconnect();
    osc.start(at);
    osc.stop(hold + release + 0.05);
  };

  const play = (t: Track, n: NoteEvent, at: number, beatS: number): void => {
    const length = n.lengthBeats * beatS;
    switch (n.voice) {
      case 'drone':
        voice(t.bus, 'sine', hz(n.midi), at, length + 0.6, 0.13, 0.7, 0.9);
        voice(t.bus, 'triangle', hz(n.midi), at, length + 0.6, 0.05, 0.7, 0.9);
        break;
      case 'pad': {
        // Two detuned saws through a lowpass: a soft, wide pad with a slow swell.
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1200, at);
        filter.connect(t.bus);
        const attack = Math.min(1.5, length * 0.5);
        voice(filter, 'sawtooth', hz(n.midi), at, length + 1.5, 0.035, attack, 1.5, -6);
        voice(filter, 'sawtooth', hz(n.midi), at, length + 1.5, 0.035, attack, 1.5, 6);
        break;
      }
      case 'ostinato':
        voice(t.bus, 'triangle', hz(n.midi), at, length, 0.09, 0.005, Math.max(0.05, length - 0.01));
        break;
      case 'drum': {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(55, at);
        osc.frequency.exponentialRampToValueAtTime(40, at + 0.18);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.5, at);
        env.gain.exponentialRampToValueAtTime(SILENCE, at + 0.2);
        osc.connect(env);
        env.connect(t.bus);
        osc.onended = () => env.disconnect();
        osc.start(at);
        osc.stop(at + 0.22);
        const click = ctx.createBufferSource();
        click.buffer = noiseBuffer();
        const clickEnv = ctx.createGain();
        clickEnv.gain.setValueAtTime(0.12, at);
        clickEnv.gain.exponentialRampToValueAtTime(SILENCE, at + 0.03);
        click.connect(clickEnv);
        clickEnv.connect(t.bus);
        click.onended = () => clickEnv.disconnect();
        click.start(at);
        click.stop(at + 0.04);
        break;
      }
    }
  };

  const tick = (): void => {
    const t = track;
    if (!t) return;
    const beatS = 60 / MUSIC_BPM[t.mode];
    // After a long pause (hidden tab) start again from now instead of flooding the missed bars.
    if (t.nextBarAt < ctx.currentTime - 0.5) t.nextBarAt = ctx.currentTime + 0.05;
    while (t.nextBarAt < ctx.currentTime + LOOKAHEAD_S) {
      for (const n of scoreBar(t.mode, t.bar)) play(t, n, t.nextBarAt + n.beat * beatS, beatS);
      t.nextBarAt += BEATS_PER_BAR * beatS;
      t.bar++;
    }
  };

  const fadeOut = (t: Track): void => {
    const now = ctx.currentTime;
    t.bus.gain.cancelScheduledValues(now);
    t.bus.gain.setValueAtTime(Math.max(SILENCE, t.bus.gain.value), now);
    t.bus.gain.exponentialRampToValueAtTime(SILENCE, now + CROSSFADE_S);
    // Notes already scheduled keep ringing under the fade; drop the bus once they are over.
    setTimeout(() => t.bus.disconnect(), (CROSSFADE_S + 8) * 1000);
  };

  return {
    setMode(next) {
      if (destroyed || next === mode) return;
      mode = next;
      if (track) fadeOut(track);
      track = null;
      if (next === 'off') {
        if (timer !== null) clearInterval(timer);
        timer = null;
        return;
      }
      const bus = ctx.createGain();
      const now = ctx.currentTime;
      bus.gain.setValueAtTime(SILENCE, now);
      bus.gain.exponentialRampToValueAtTime(1, now + CROSSFADE_S);
      bus.connect(out);
      track = { mode: next, bus, bar: 0, nextBarAt: now + 0.05 };
      if (timer === null) timer = setInterval(tick, TICK_MS);
      tick();
    },
    destroy() {
      destroyed = true;
      if (timer !== null) clearInterval(timer);
      timer = null;
      track?.bus.disconnect();
      track = null;
    },
  };
}
