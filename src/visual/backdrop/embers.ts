// src/visual/backdrop/embers.ts
// Golden embers rising across the epic backdrop (menu and loading curtain). Pure: the random source is passed in.

export interface Ember {
  x: number;
  y: number;
  /** px per second, upwards. */
  speed: number;
  /** Horizontal sway amplitude in px. */
  sway: number;
  phase: number;
  size: number;
}

/** A new ember: anywhere on screen (the first fill), or just below the bottom edge (a respawn). */
export function spawnEmber(rand: () => number, width: number, height: number, anywhere: boolean): Ember {
  return {
    x: rand() * width,
    y: anywhere ? rand() * height : height + rand() * 40,
    speed: 18 + rand() * 40,
    sway: 6 + rand() * 18,
    phase: rand() * Math.PI * 2,
    size: 1 + rand() * 2.2,
  };
}

/** Moves every ember up by its speed; one that left the top comes back from below. Mutates the list. */
export function stepEmbers(embers: Ember[], dtMs: number, rand: () => number, width: number, height: number): void {
  for (let i = 0; i < embers.length; i++) {
    const e = embers[i];
    e.y -= (e.speed * dtMs) / 1000;
    if (e.y < -10) embers[i] = spawnEmber(rand, width, height, false);
  }
}

/** 0..1: faint as it rises from the bottom, fading out near the top. */
export function emberAlpha(e: Ember, height: number): number {
  return Math.min(1, Math.max(0, Math.min(1, (height - e.y) / 120) * Math.min(1, e.y / 160)));
}
