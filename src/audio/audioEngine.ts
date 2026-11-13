// src/audio/audioEngine.ts
// Web Audio engine of the game: synthesized effects (sfxPatches) and the music player. Presentation only: nothing
// in the simulation knows it exists. Every failure path is silence, never an exception (no AudioContext, blocked
// autoplay, a destroyed engine).
import type { Volumes } from '../visual/fx/options';
import { createMusicPlayer, type MusicPlayer } from './music';
import { SFX_PATCHES, type SfxId, type SfxLayer } from './sfxPatches';

export type MusicMode = 'off' | 'arena' | 'boss';

export interface AudioEngine {
  /** Call from a user gesture (browsers only start audio after one); safe to call many times. */
  unlock(): void;
  play(id: SfxId, level?: 1 | 2 | 3): void;
  setMusic(mode: MusicMode): void;
  setVolumes(v: Volumes): void;
  /** Tab hidden or shown: a hidden game makes no sound. */
  setHidden(hidden: boolean): void;
  /** Pause: the music goes down to a murmur (the effects are not touched); false brings it back. */
  setDucked(ducked: boolean): void;
  destroy(): void;
  /** Voices sounding right now. */
  readonly activeVoices: number;
  /** The volumes in force. */
  readonly gains: Volumes;
}

/** The same sound is not started twice inside this window (a barrage, a bomb, several hits in one frame). */
const SAME_SOUND_GAP_MS = 40;
const MAX_VOICES = 16;
const LEVEL_GAIN = { 1: 0.8, 2: 1, 3: 1.2 } as const;
const SILENCE = 0.0001;
/** Music level while ducked (pause), as a fraction of the chosen music volume. */
const DUCK_GAIN = 0.3;

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  sfx: GainNode;
  music: GainNode;
  noise: AudioBuffer;
  player: MusicPlayer;
}

function buildGraph(ctx: AudioContext, volumes: Volumes, musicGain: number): Graph {
  const master = ctx.createGain();
  const sfx = ctx.createGain();
  const music = ctx.createGain();
  master.gain.value = volumes.master;
  sfx.gain.value = volumes.sfx;
  music.gain.value = musicGain;
  sfx.connect(master);
  music.connect(master);
  master.connect(ctx.destination);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return { ctx, master, sfx, music, noise, player: createMusicPlayer(ctx, music) };
}

export function createAudioEngine(
  makeContext: (() => AudioContext) | null,
  nowMs: () => number = () => performance.now(),
): AudioEngine {
  let graph: Graph | null = null;
  let dead = makeContext === null;
  let volumes: Volumes = { master: 0.8, sfx: 1, music: 0.6 };
  let musicMode: MusicMode = 'off';
  let voices = 0;
  let ducked = false;
  const musicGain = (): number => volumes.music * (ducked ? DUCK_GAIN : 1);
  const lastPlayed = new Map<SfxId, number>();

  const startLayer = (g: Graph, out: GainNode, layer: SfxLayer, onEnded: () => void): void => {
    const { ctx } = g;
    const t0 = ctx.currentTime + (layer.delayMs ?? 0) / 1000;
    const peakAt = t0 + layer.attackMs / 1000;
    const endAt = peakAt + layer.decayMs / 1000;
    let source: OscillatorNode | AudioBufferSourceNode;
    if (layer.wave === 'noise') {
      const s = ctx.createBufferSource();
      s.buffer = g.noise;
      s.loop = true;
      source = s;
    } else {
      const o = ctx.createOscillator();
      o.type = layer.wave;
      o.frequency.setValueAtTime(layer.freq, t0);
      if (layer.freqEnd !== undefined) o.frequency.exponentialRampToValueAtTime(layer.freqEnd, endAt);
      source = o;
    }
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(SILENCE, t0);
    envelope.gain.linearRampToValueAtTime(layer.gain, peakAt);
    envelope.gain.exponentialRampToValueAtTime(SILENCE, endAt);
    let tail: AudioNode = source;
    if (layer.filterHz !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(layer.filterHz, t0);
      tail.connect(filter);
      tail = filter;
    }
    tail.connect(envelope);
    envelope.connect(out);
    source.onended = () => {
      envelope.disconnect();
      onEnded();
    };
    source.start(t0);
    source.stop(endAt + 0.02);
  };

  return {
    unlock() {
      if (dead) return;
      if (!graph) {
        try {
          // makeContext is non-null here: `dead` starts true without it.
          graph = buildGraph((makeContext as () => AudioContext)(), volumes, musicGain());
        } catch {
          dead = true; // blocked or unsupported: the game plays on in silence
          graph = null;
          return;
        }
        graph.player.setMode(musicMode);
      }
      if (graph.ctx.state === 'suspended') void graph.ctx.resume().catch(() => undefined);
    },

    play(id, level = 2) {
      const g = graph;
      if (dead || !g) return;
      const now = nowMs();
      const last = lastPlayed.get(id);
      if (last !== undefined && now - last < SAME_SOUND_GAP_MS) return;
      if (voices >= MAX_VOICES) return;
      lastPlayed.set(id, now);
      const layers = SFX_PATCHES[id];
      const voice = g.ctx.createGain();
      voice.gain.value = LEVEL_GAIN[level];
      voice.connect(g.sfx);
      voices++;
      let pending = layers.length;
      const onEnded = (): void => {
        pending--;
        if (pending > 0) return;
        voice.disconnect();
        voices = Math.max(0, voices - 1);
      };
      for (const layer of layers) startLayer(g, voice, layer, onEnded);
    },

    setMusic(mode) {
      musicMode = mode;
      if (!dead) graph?.player.setMode(mode);
    },

    setVolumes(v) {
      volumes = { ...v };
      if (!graph) return;
      graph.master.gain.value = v.master;
      graph.sfx.gain.value = v.sfx;
      graph.music.gain.value = musicGain();
    },

    setDucked(on) {
      ducked = on;
      if (graph) graph.music.gain.value = musicGain();
    },

    setHidden(hidden) {
      const g = graph;
      if (dead || !g) return;
      if (hidden && g.ctx.state === 'running') void g.ctx.suspend().catch(() => undefined);
      else if (!hidden && g.ctx.state === 'suspended') void g.ctx.resume().catch(() => undefined);
    },

    destroy() {
      if (graph) {
        graph.player.destroy();
        void graph.ctx.close().catch(() => undefined);
      }
      graph = null;
      dead = true;
      voices = 0;
    },

    get activeVoices() {
      return voices;
    },

    get gains() {
      return graph
        ? { master: graph.master.gain.value, sfx: graph.sfx.gain.value, music: graph.music.gain.value }
        : { ...volumes };
    },
  };
}
