/** How long the ghost holds before it starts to fall (ms). */
export const GHOST_HOLD_MS = 400;
/** How long the ghost takes to fall to the real value (ms). */
export const GHOST_FALL_MS = 350;

/**
 * Health bar model with a "ghost": the real value follows at once, the ghost
 * keeps the highest recent value, holds, then falls linearly. Pure: ghost() only
 * reads, set() records the time.
 */
export class GhostBar {
  value: number;
  private top: number;
  private since = 0;

  constructor(initial: number) {
    this.value = initial;
    this.top = initial;
  }

  set(value: number, nowMs: number): void {
    if (value === this.value) return;
    if (value > this.value) {
      this.value = value;
      this.top = value;
      this.since = nowMs;
      return;
    }
    // Drop: the ghost keeps whatever it shows now (the full old level during the
    // hold, a partial level mid-fall, the old value after the fall) and holds again.
    this.top = this.ghost(nowMs);
    this.value = value;
    this.since = nowMs;
  }

  ghost(nowMs: number): number {
    const t = nowMs - this.since - GHOST_HOLD_MS;
    if (t <= 0) return Math.max(this.top, this.value);
    if (t >= GHOST_FALL_MS) return this.value;
    const k = t / GHOST_FALL_MS;
    return Math.max(this.value, this.top + (this.value - this.top) * k);
  }
}
