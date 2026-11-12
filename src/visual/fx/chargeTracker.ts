// src/visual/fx/chargeTracker.ts
// How long the charged attack has been held, as the presentation sees it. Pure.
//
// The logic keeps "is charging" private, so the view infers it (acting on a charged action with no hitbox out) and
// that reading stays true through the strike's recovery too. `release` (the charged strike was logged) therefore
// latches the glow off until the reading is seen false again.

const FULL_CHARGE_MS = 800;

export class ChargeTracker {
  private startMs: number | null = null;
  private released = false;

  /** Once per frame, with the view's reading of "the player is holding a charge". */
  observe(nowMs: number, charging: boolean): void {
    if (!charging) {
      this.startMs = null;
      this.released = false;
      return;
    }
    if (this.startMs === null && !this.released) this.startMs = nowMs;
  }

  /** The charged strike went out: the glow ends now. */
  release(): void {
    this.startMs = null;
    this.released = true;
  }

  /** 0..1, reaching 1 after FULL_CHARGE_MS of holding. */
  level(nowMs: number): number {
    if (this.startMs === null) return 0;
    return Math.min(1, Math.max(0, (nowMs - this.startMs) / FULL_CHARGE_MS));
  }
}
