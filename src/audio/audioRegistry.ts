// src/audio/audioRegistry.ts
// One audio engine per game, kept in the Phaser registry so the menu and the arena share it (and the music).
import type { OptionsStore } from '../scenes/options/optionsStore';
import { createAudioEngine, type AudioEngine } from './audioEngine';

/** Phaser game registry key holding the game's AudioEngine. */
export const AUDIO_REGISTRY_KEY = 'audio';

function isEngine(value: unknown): value is AudioEngine {
  return typeof value === 'object' && value !== null && typeof (value as AudioEngine).unlock === 'function';
}

function contextFactory(): (() => AudioContext) | null {
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  return Ctor ? () => new Ctor() : null;
}

/** The game's engine, created on first use; its volumes follow the options store and it goes quiet in a hidden tab. */
export function audioFromRegistry(
  registry: { get(key: string): unknown; set(key: string, value: unknown): unknown },
  options: OptionsStore,
): AudioEngine {
  const existing = registry.get(AUDIO_REGISTRY_KEY);
  if (isEngine(existing)) return existing;
  let factory: (() => AudioContext) | null = null;
  try {
    factory = contextFactory();
  } catch {
    factory = null;
  }
  const engine = createAudioEngine(factory);
  engine.setVolumes(options.get().volume);
  options.onChange((o) => engine.setVolumes(o.volume));
  try {
    document.addEventListener('visibilitychange', () => engine.setHidden(document.hidden));
  } catch {
    // no document: nothing to follow
  }
  registry.set(AUDIO_REGISTRY_KEY, engine);
  return engine;
}
