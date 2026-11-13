import { describe, expect, it } from 'vitest';
import { FX_IDS } from '../visual/fx/fxTable';
import { SFX_IDS, SFX_PATCHES, patchDurationMs, type SfxId } from './sfxPatches';

const maxFreq = (id: SfxId): number => Math.max(...SFX_PATCHES[id].filter((l) => l.wave !== 'noise').map((l) => Math.max(l.freq, l.freqEnd ?? 0)));
const minFreq = (id: SfxId): number => Math.min(...SFX_PATCHES[id].filter((l) => l.wave !== 'noise').map((l) => Math.min(l.freq, l.freqEnd ?? l.freq)));

describe('SFX_PATCHES', () => {
  it('has a sound for every cue and for the three extras', () => {
    expect([...SFX_IDS].sort()).toEqual([...FX_IDS, 'low_hp_beat', 'ui_move', 'ui_select', 'room_enter'].sort());
    for (const id of SFX_IDS) expect(SFX_PATCHES[id].length, id).toBeGreaterThan(0);
  });

  it('keeps every layer inside audible, safe ranges', () => {
    for (const id of SFX_IDS) {
      for (const l of SFX_PATCHES[id]) {
        expect(l.gain, id).toBeGreaterThan(0);
        expect(l.gain, id).toBeLessThanOrEqual(1);
        expect(l.attackMs, id).toBeGreaterThanOrEqual(1);
        expect(l.decayMs, id).toBeGreaterThanOrEqual(20);
        if (l.wave !== 'noise') {
          expect(l.freq, id).toBeGreaterThanOrEqual(30);
          expect(l.freq, id).toBeLessThanOrEqual(8000);
          if (l.freqEnd !== undefined) {
            expect(l.freqEnd, id).toBeGreaterThanOrEqual(30);
            expect(l.freqEnd, id).toBeLessThanOrEqual(8000);
          }
        }
      }
      expect(patchDurationMs(SFX_PATCHES[id]), id).toBeLessThanOrEqual(1200);
    }
  });

  it('measures a patch by its longest layer, delay included', () => {
    expect(patchDurationMs([{ wave: 'sine', freq: 440, attackMs: 5, decayMs: 100, gain: 0.5 }])).toBe(105);
    expect(
      patchDurationMs([
        { wave: 'sine', freq: 440, attackMs: 5, decayMs: 100, gain: 0.5 },
        { wave: 'noise', freq: 0, attackMs: 10, decayMs: 50, gain: 0.5, delayMs: 200 },
      ]),
    ).toBe(260);
  });

  it('gives each key moment its own identity', () => {
    // The parry is the brightest of the defenses.
    expect(maxFreq('parry')).toBeGreaterThanOrEqual(1800);
    expect(maxFreq('parry')).toBeGreaterThan(maxFreq('block'));
    expect(maxFreq('parry')).toBeGreaterThan(maxFreq('dodge'));
    // A heavy hit has a low thump.
    expect(minFreq('hit_heavy')).toBeLessThanOrEqual(120);
    // The denial is short and dry.
    expect(patchDurationMs(SFX_PATCHES.stamina_denied)).toBeLessThanOrEqual(150);
    // Each telegraph announces itself on its own note.
    const notes = (['telegraph_swing', 'telegraph_combo', 'telegraph_slam', 'telegraph_lunge'] as const).map((id) => SFX_PATCHES[id][0].freq);
    expect(new Set(notes).size).toBe(4);
  });
});
