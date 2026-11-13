// src/visual/fx/chargeTracker.ts
// How far the charged attack has charged, as the presentation sees it. Pure.
//
// The glow must say what the logic does (spec rework-visual-epico §4.3): the logic grows the strike from the
// action's minHoldMs to its maxHoldMs and fires by itself at maxHoldMs, and each weapon has its own window. So the
// level is the held time placed in that window, never a fixed duration, and the held time does not advance while
// the simulation is frozen (hit-stop).
//
// The logic keeps "is charging" private, so the view infers it (acting on a charged action with no hitbox out) and
// that reading stays true through the strike's recovery too. `release` (the charged strike was logged) therefore
// latches the glow off until the reading is seen false again.

export interface ChargeWindow {
  minHoldMs: number;
  maxHoldMs: number;
}

export class ChargeTracker {
  private heldMs = 0;
  private lastMs: number | null = null;
  private window: ChargeWindow | null = null;
  private released = false;

  /**
   * Once per frame, with the view's reading of "the player is holding a charge", the charge window of the action
   * being held, and whether the simulation is frozen this frame.
   */
  observe(nowMs: number, charging: boolean, window?: ChargeWindow, frozen = false): void {
    if (!charging) {
      this.reset();
      this.released = false;
      return;
    }
    if (this.released) return;
    if (this.lastMs !== null && !frozen) this.heldMs += Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    this.window = window ?? null;
  }

  /**
   * The game comes back from the pause: the time it stood paused is not held time (the logic did not charge
   * through it), so the next observe counts from `nowMs`.
   */
  resync(nowMs: number): void {
    if (this.lastMs !== null) this.lastMs = nowMs;
  }

  /** The charged strike went out: the glow ends now. */
  release(): void {
    this.reset();
    this.released = true;
  }

  /** True while a charge is being held (even before it starts to count, below minHoldMs). */
  get holding(): boolean {
    return this.lastMs !== null;
  }

  /** 0..1: 0 up to minHoldMs of hold, 1 from maxHoldMs on (where the logic fires by itself). */
  level(): number {
    const w = this.window;
    if (this.lastMs === null || !w || w.maxHoldMs <= w.minHoldMs) return 0;
    return Math.min(1, Math.max(0, (this.heldMs - w.minHoldMs) / (w.maxHoldMs - w.minHoldMs)));
  }

  private reset(): void {
    this.heldMs = 0;
    this.lastMs = null;
    this.window = null;
  }
}
