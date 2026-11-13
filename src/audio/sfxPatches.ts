// src/audio/sfxPatches.ts
// Every sound effect of the game as data: a few synthesized layers each, no audio files (spec rework-visual-epico §5.2).
// Pure. Timbre guide: strikes are filtered noise sweeping down; impacts are a short low sine plus noise; the block is
// two inharmonic sines (metal); the parry is a bell, the brightest sound in the game; the denial is a dry low square.
import { FX_IDS, type FxId } from '../visual/fx/fxTable';

export type SfxId = FxId | 'low_hp_beat' | 'ui_move' | 'ui_select' | 'room_enter';

export const SFX_IDS: readonly SfxId[] = [...FX_IDS, 'low_hp_beat', 'ui_move', 'ui_select', 'room_enter'];

export interface SfxLayer {
  wave: 'sine' | 'triangle' | 'square' | 'sawtooth' | 'noise';
  /** Hz; ignored by noise. */
  freq: number;
  /** Exponential glide to this frequency over the layer's length. */
  freqEnd?: number;
  /** Linear attack, then exponential decay. */
  attackMs: number;
  decayMs: number;
  /** Peak gain, 0..1. */
  gain: number;
  delayMs?: number;
  /** Lowpass cutoff, for noise and sawtooth. */
  filterHz?: number;
}

const noise = (filterHz: number, attackMs: number, decayMs: number, gain: number, delayMs?: number): SfxLayer => ({
  wave: 'noise', freq: 0, attackMs, decayMs, gain, filterHz, ...(delayMs !== undefined ? { delayMs } : {}),
});

const tone = (
  wave: Exclude<SfxLayer['wave'], 'noise'>,
  freq: number,
  decayMs: number,
  gain: number,
  extra: Partial<Pick<SfxLayer, 'freqEnd' | 'attackMs' | 'delayMs' | 'filterHz'>> = {},
): SfxLayer => ({ wave, freq, attackMs: 3, decayMs, gain, ...extra });

export const SFX_PATCHES: Record<SfxId, readonly SfxLayer[]> = {
  // The player's strikes
  slash_light: [noise(3000, 2, 90, 0.3)],
  slash_heavy: [noise(1600, 5, 160, 0.4), tone('sine', 300, 160, 0.15, { freqEnd: 90 })],
  slash_charged: [
    noise(1200, 5, 260, 0.45),
    tone('sawtooth', 180, 260, 0.2, { freqEnd: 60, filterHz: 900 }),
    tone('sine', 660, 200, 0.12, { freqEnd: 1320, delayMs: 20 }),
  ],
  shot: [noise(4000, 1, 70, 0.25), tone('triangle', 700, 60, 0.15, { freqEnd: 1400 })],
  // Impacts
  hit_light: [tone('sine', 220, 70, 0.4, { freqEnd: 110 }), noise(3500, 1, 50, 0.3)],
  hit_heavy: [tone('sine', 110, 180, 0.6, { freqEnd: 45 }), noise(2000, 1, 110, 0.4)],
  enemy_death: [
    tone('sine', 392, 260, 0.25),
    tone('sine', 494, 280, 0.25, { delayMs: 90 }),
    tone('sine', 587, 400, 0.25, { delayMs: 180 }),
  ],
  player_hurt: [tone('sine', 160, 160, 0.5, { freqEnd: 70 }), noise(900, 2, 120, 0.35)],
  player_death: [
    tone('sawtooth', 220, 800, 0.3, { freqEnd: 55, filterHz: 700 }),
    tone('sine', 110, 900, 0.4, { freqEnd: 40 }),
  ],
  // Defenses
  block: [tone('sine', 523, 120, 0.3), tone('sine', 787, 90, 0.2), noise(5000, 1, 40, 0.2)],
  parry: [tone('sine', 1976, 500, 0.3), tone('sine', 2637, 420, 0.2), tone('sine', 3136, 350, 0.12), noise(7000, 1, 30, 0.15)],
  dodge: [noise(1800, 30, 140, 0.25)],
  perfect_dodge: [noise(1800, 30, 140, 0.25), tone('sine', 1318, 220, 0.18, { freqEnd: 1760, delayMs: 40 })],
  guard_break: [noise(6000, 1, 200, 0.4), tone('sine', 330, 220, 0.3, { freqEnd: 160 }), tone('square', 147, 120, 0.12)],
  stamina_denied: [tone('square', 110, 80, 0.2, { attackMs: 2 })],
  // Enemy telegraphs: one short note per kind of strike
  telegraph_swing: [tone('triangle', 440, 110, 0.16, { attackMs: 5 })],
  telegraph_combo: [tone('triangle', 494, 90, 0.16, { attackMs: 5 }), tone('triangle', 494, 90, 0.16, { attackMs: 5, delayMs: 110 })],
  telegraph_slam: [tone('triangle', 220, 220, 0.22, { attackMs: 8 }), tone('sine', 110, 220, 0.15)],
  telegraph_lunge: [tone('triangle', 660, 130, 0.16, { attackMs: 5, freqEnd: 880 })],
  // Items
  item_spawn: [tone('sine', 880, 180, 0.12), tone('sine', 1320, 220, 0.1, { delayMs: 80 })],
  item_pickup: [tone('sine', 660, 90, 0.2), tone('sine', 990, 140, 0.2, { delayMs: 70 })],
  item_use_heal: [tone('sine', 523, 200, 0.2), tone('sine', 659, 220, 0.2, { delayMs: 90 }), tone('sine', 784, 300, 0.2, { delayMs: 180 })],
  item_use_power: [tone('sawtooth', 110, 350, 0.2, { freqEnd: 220, filterHz: 1200 }), tone('sine', 440, 350, 0.15, { freqEnd: 880 })],
  item_use_bomb: [noise(1200, 2, 450, 0.6), tone('sine', 90, 450, 0.6, { freqEnd: 35 })],
  // Boss and state
  boss_pulse: [tone('sine', 73, 400, 0.4, { attackMs: 20, freqEnd: 55 }), tone('sawtooth', 147, 300, 0.1, { filterHz: 500 })],
  low_hp_beat: [tone('sine', 60, 120, 0.45, { attackMs: 5, freqEnd: 45 }), tone('sine', 60, 120, 0.3, { attackMs: 5, freqEnd: 45, delayMs: 180 })],
  // Menu
  ui_move: [tone('triangle', 880, 40, 0.1, { attackMs: 2 })],
  ui_select: [tone('triangle', 660, 70, 0.14), tone('triangle', 990, 110, 0.14, { delayMs: 60 })],
  // Entering a room: two soft ascending notes
  room_enter: [tone('sine', 440, 220, 0.12, { attackMs: 10 }), tone('sine', 660, 340, 0.12, { attackMs: 10, delayMs: 140 })],
};

/** Length of a patch: its longest layer, delay included. */
export function patchDurationMs(layers: readonly SfxLayer[]): number {
  return layers.reduce((max, l) => Math.max(max, (l.delayMs ?? 0) + l.attackMs + l.decayMs), 0);
}
