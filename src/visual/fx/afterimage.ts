// src/visual/fx/afterimage.ts
// Dash afterimages: a few fading copies of the sprite left behind while the dash lasts. Pure.
import type { Vec2 } from '../../combat/types';

export interface Ghost<F> {
  pos: Vec2;
  /** Whatever the view needs to redraw the sprite as it was (texture and frame). */
  frame: F;
  alpha: number;
}

interface Stored<F> {
  pos: Vec2;
  frame: F;
  bornMs: number;
}

const PEAK_ALPHA = 0.55;

export class AfterimageTrail<F> {
  private stored: Stored<F>[] = [];
  private lastBornMs = -Infinity;

  constructor(
    private readonly capacity = 4,
    private readonly intervalMs = 45,
    private readonly lifeMs = 200,
  ) {}

  /** Once per frame. While `dashing`, drops a ghost every `intervalMs`; a new dash drops one at once. */
  tick(nowMs: number, dashing: boolean, pos: Vec2, frame: F): void {
    if (!dashing) {
      this.lastBornMs = -Infinity;
      return;
    }
    if (nowMs - this.lastBornMs < this.intervalMs) return;
    this.lastBornMs = nowMs;
    this.stored.push({ pos: { x: pos.x, y: pos.y }, frame, bornMs: nowMs });
    if (this.stored.length > this.capacity) this.stored.shift();
  }

  /** The ghosts still visible, oldest first. */
  ghosts(nowMs: number): Ghost<F>[] {
    this.stored = this.stored.filter((g) => nowMs - g.bornMs < this.lifeMs);
    return this.stored.map((g) => ({
      pos: g.pos,
      frame: g.frame,
      alpha: PEAK_ALPHA * (1 - (nowMs - g.bornMs) / this.lifeMs),
    }));
  }
}
