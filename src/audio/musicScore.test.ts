import { describe, expect, it } from 'vitest';
import { MUSIC_BPM, scoreBar } from './musicScore';

/** D lydian: D E F# G# A B C#. */
const LYDIAN = new Set([2, 4, 6, 8, 9, 11, 1]);
const BARS = Array.from({ length: 16 }, (_, i) => i);

describe('scoreBar', () => {
  it('is deterministic', () => {
    for (const mode of ['arena', 'boss'] as const) {
      for (const bar of BARS) expect(scoreBar(mode, bar)).toEqual(scoreBar(mode, bar));
    }
  });

  it('varies from bar to bar', () => {
    for (const mode of ['arena', 'boss'] as const) {
      const distinct = new Set(BARS.slice(0, 8).map((bar) => JSON.stringify(scoreBar(mode, bar))));
      expect(distinct.size).toBeGreaterThan(1);
    }
  });

  it('keeps the melody in D lydian and the drone on D and A', () => {
    for (const mode of ['arena', 'boss'] as const) {
      for (const bar of BARS) {
        for (const n of scoreBar(mode, bar)) {
          if (n.voice === 'pad' || n.voice === 'ostinato') expect(LYDIAN.has(n.midi % 12), `${mode} ${bar} ${n.midi}`).toBe(true);
          if (n.voice === 'drone') expect([2, 9]).toContain(n.midi % 12);
        }
      }
    }
  });

  it('arena is calm: a drone and pads, no drum, no ostinato', () => {
    for (const bar of BARS) {
      const voices = new Set(scoreBar('arena', bar).map((n) => n.voice));
      expect(voices.has('drone')).toBe(true);
      expect(voices.has('drum')).toBe(false);
      expect(voices.has('ostinato')).toBe(false);
    }
    expect(BARS.some((bar) => scoreBar('arena', bar).some((n) => n.voice === 'pad'))).toBe(true);
  });

  it('boss drives: drums in every bar and an eight-note ostinato', () => {
    for (const bar of BARS) {
      const notes = scoreBar('boss', bar);
      expect(notes.filter((n) => n.voice === 'drum').length).toBeGreaterThanOrEqual(2);
      expect(notes.filter((n) => n.voice === 'ostinato')).toHaveLength(8);
    }
  });

  it('places every note inside its bar with a positive length', () => {
    for (const mode of ['arena', 'boss'] as const) {
      for (const bar of BARS) {
        for (const n of scoreBar(mode, bar)) {
          expect(n.beat).toBeGreaterThanOrEqual(0);
          expect(n.beat).toBeLessThan(4);
          expect(n.lengthBeats).toBeGreaterThan(0);
        }
      }
    }
  });

  it('the boss is faster than the arena', () => {
    expect(MUSIC_BPM).toEqual({ arena: 60, boss: 96 });
  });
});
