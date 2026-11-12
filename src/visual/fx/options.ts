// src/visual/fx/options.ts
// Comfort options of the presentation layer (spec rework-visual-epico §5.8). Pure: no Phaser, no DOM.

export type ShakeMode = 'off' | 'reduced' | 'full';

/** Each volume is 0..1, kept at one decimal. */
export interface Volumes {
  master: number;
  sfx: number;
  music: number;
}

export interface VisualOptions {
  shake: ShakeMode;
  flashes: boolean;
  volume: Volumes;
}

export const OPTIONS_STORAGE_KEY = 'tcc.options.v1';

const SHAKE_MODES: readonly ShakeMode[] = ['off', 'reduced', 'full'];
const SHAKE_SCALE: Record<ShakeMode, number> = { off: 0, reduced: 0.4, full: 1 };

/** A browser asking for reduced motion starts with a weaker shake and no full-screen flashes. */
export function defaultOptions(reducedMotion: boolean): VisualOptions {
  return {
    shake: reducedMotion ? 'reduced' : 'full',
    flashes: !reducedMotion,
    volume: { master: 0.8, sfx: 1, music: 0.6 },
  };
}

function volume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.round(Math.min(1, Math.max(0, value)) * 10) / 10;
}

/** Reads a stored value field by field: anything missing or invalid falls back to its default. */
export function parseOptions(raw: string | null, reducedMotion: boolean): VisualOptions {
  const base = defaultOptions(reducedMotion);
  if (raw === null) return base;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return base;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return base;
  const o = parsed as Record<string, unknown>;
  const v = (typeof o.volume === 'object' && o.volume !== null ? o.volume : {}) as Record<string, unknown>;
  return {
    shake: SHAKE_MODES.includes(o.shake as ShakeMode) ? (o.shake as ShakeMode) : base.shake,
    flashes: typeof o.flashes === 'boolean' ? o.flashes : base.flashes,
    volume: {
      master: volume(v.master, base.volume.master),
      sfx: volume(v.sfx, base.volume.sfx),
      music: volume(v.music, base.volume.music),
    },
  };
}

export function loadOptions(storage: Pick<Storage, 'getItem'> | null, reducedMotion: boolean): VisualOptions {
  if (!storage) return defaultOptions(reducedMotion);
  try {
    return parseOptions(storage.getItem(OPTIONS_STORAGE_KEY), reducedMotion);
  } catch {
    return defaultOptions(reducedMotion);
  }
}

/** Best effort: a blocked or full storage only loses the preference. */
export function saveOptions(storage: Pick<Storage, 'setItem'> | null, o: VisualOptions): void {
  try {
    storage?.setItem(OPTIONS_STORAGE_KEY, JSON.stringify(o));
  } catch {
    // ignored on purpose
  }
}

export function shakeScale(mode: ShakeMode): number {
  return SHAKE_SCALE[mode];
}

/** The display condition written into session.start (`visual_options`). */
export function optionsLog(o: VisualOptions): { shake: ShakeMode; flashes: boolean; sound: boolean } {
  const { master, sfx, music } = o.volume;
  return { shake: o.shake, flashes: o.flashes, sound: master > 0 && (sfx > 0 || music > 0) };
}
