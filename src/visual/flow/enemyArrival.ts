// src/visual/flow/enemyArrival.ts
// The enemy arrival timeline: a fade-in plus an expanding ring. Pure: time is passed in.

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const clean = (ms: number): number => (Number.isFinite(ms) && ms > 0 ? ms : 0);

/** alpha rises 0 to 1 over 400 ms (ease-out); ring runs 0..1 over 500 ms, then null. */
export function arrivalState(elapsedMs: number): { alpha: number; ring: number | null } {
  const t = clean(elapsedMs);
  const a = clamp01(t / 400);
  const alpha = 1 - (1 - a) * (1 - a);
  const ring = t >= 500 ? null : clamp01(t / 500);
  return { alpha, ring };
}
