// src/audio/musicScore.ts
// The music as data: which notes fall in each bar. Pure and deterministic (a bar always sounds the same), so the
// player only has to schedule it. D lydian throughout: the raised fourth keeps it open and bright, never sombre.

export interface NoteEvent {
  /** Position inside the bar, in beats: 0 <= beat < 4. */
  beat: number;
  lengthBeats: number;
  midi: number;
  voice: 'drone' | 'pad' | 'ostinato' | 'drum';
}

export const MUSIC_BPM = { arena: 60, boss: 96 } as const;

const D2 = 38;
const A2 = 45;
/** D lydian from D4 up: D E F# G# A B C#. */
const LYDIAN_4 = [62, 64, 66, 68, 69, 71, 73] as const;
/** Boss ostinato shapes (eighth notes), all inside D lydian around D3. */
const OSTINATI: readonly (readonly number[])[] = [
  [50, 57, 62, 57, 50, 57, 62, 57],
  [50, 57, 62, 57, 50, 57, 64, 57],
  [50, 56, 62, 56, 50, 57, 62, 57],
  [50, 57, 62, 57, 54, 57, 66, 57],
];
/** Unpitched: the player ignores it. */
const DRUM = 36;

/** Small integer hash, so a bar's choices are fixed without any shared generator state. */
function hash(bar: number, salt: number): number {
  let h = (Math.imul(bar + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

function arenaBar(bar: number): NoteEvent[] {
  const notes: NoteEvent[] = [
    { beat: 0, lengthBeats: 4, midi: D2, voice: 'drone' },
    { beat: 0, lengthBeats: 4, midi: A2, voice: 'drone' },
  ];
  // One long pad note in every bar, a second one in about half of them, an octave apart at most.
  const first = LYDIAN_4[hash(bar, 1) % LYDIAN_4.length];
  notes.push({ beat: hash(bar, 2) % 2, lengthBeats: 3, midi: first, voice: 'pad' });
  if (hash(bar, 3) % 2 === 0) {
    const second = LYDIAN_4[hash(bar, 4) % LYDIAN_4.length] - 12;
    notes.push({ beat: 2 + (hash(bar, 5) % 2), lengthBeats: 2, midi: second, voice: 'pad' });
  }
  return notes;
}

function bossBar(bar: number): NoteEvent[] {
  const notes: NoteEvent[] = [
    { beat: 0, lengthBeats: 4, midi: D2, voice: 'drone' },
    { beat: 0, lengthBeats: 4, midi: LYDIAN_4[hash(bar, 6) % LYDIAN_4.length] - 12, voice: 'pad' },
  ];
  for (const beat of [0, 1, 2, 3]) notes.push({ beat, lengthBeats: 0.25, midi: DRUM, voice: 'drum' });
  // A pickup hit before the next bar in every other bar keeps the pulse from turning mechanical.
  if (bar % 2 === 1) notes.push({ beat: 3.5, lengthBeats: 0.25, midi: DRUM, voice: 'drum' });
  const shape = OSTINATI[hash(bar >> 1, 8) % OSTINATI.length];
  shape.forEach((midi, i) => notes.push({ beat: i * 0.5, lengthBeats: 0.4, midi, voice: 'ostinato' }));
  return notes;
}

/** The notes of bar number `bar` (4 beats) of a mode. */
export function scoreBar(mode: 'arena' | 'boss', bar: number): NoteEvent[] {
  return mode === 'arena' ? arenaBar(bar) : bossBar(bar);
}
