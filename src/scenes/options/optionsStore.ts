// src/scenes/options/optionsStore.ts
// One live copy of the comfort options per game, shared by the menu, the arena and the audio engine.
import { loadOptions, saveOptions, type VisualOptions } from '../../visual/fx/options';

export interface OptionsStore {
  /** A copy: mutate it freely, then hand it to `set`. */
  get(): VisualOptions;
  /** Replaces the options, persists them and notifies the listeners. */
  set(next: VisualOptions): void;
  /** Returns the canceller. */
  onChange(cb: (o: VisualOptions) => void): () => void;
}

const copy = (o: VisualOptions): VisualOptions => ({ ...o, volume: { ...o.volume } });

export function createOptionsStore(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
  reducedMotion: boolean,
): OptionsStore {
  let current = loadOptions(storage, reducedMotion);
  const listeners = new Set<(o: VisualOptions) => void>();
  return {
    get: () => copy(current),
    set(next) {
      current = copy(next);
      saveOptions(storage, current);
      for (const cb of [...listeners]) {
        try {
          cb(copy(current));
        } catch (err) {
          console.warn('[options] a listener failed', err);
        }
      }
    },
    onChange(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
}

/** Phaser game registry key holding the game's OptionsStore. */
export const OPTIONS_REGISTRY_KEY = 'options';

function isStore(value: unknown): value is OptionsStore {
  return typeof value === 'object' && value !== null && typeof (value as OptionsStore).onChange === 'function';
}

/** The game's options store, created on first use from the browser storage and its reduced-motion preference. */
export function optionsFromRegistry(registry: { get(key: string): unknown; set(key: string, value: unknown): unknown }): OptionsStore {
  const existing = registry.get(OPTIONS_REGISTRY_KEY);
  if (isStore(existing)) return existing;
  let storage: Storage | null = null;
  let reduced = false;
  try {
    storage = window.localStorage;
  } catch {
    storage = null; // blocked storage: the options live for the session only
  }
  try {
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    reduced = false;
  }
  const store = createOptionsStore(storage, reduced);
  registry.set(OPTIONS_REGISTRY_KEY, store);
  return store;
}
