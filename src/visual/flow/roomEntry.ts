// src/visual/flow/roomEntry.ts
// The room banner timeline ("SALA 3") shown when a room starts. Pure: time is passed in.

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const clean = (ms: number): number => (Number.isFinite(ms) && ms > 0 ? ms : 0);

// The boss branch is unused for now: the HUD announces the boss room until stage E5 replaces both banners.
export function roomBannerLabel(roomIdx: number, bossRoom: boolean): string {
  return bossRoom ? 'SALA DO CHEFE' : `SALA ${roomIdx + 1}`;
}

/** Banner fades in over 0-220 ms, holds until 800, fades out by 1100; it rises 14 px to rest in the first 220 ms. */
export function roomEntryState(elapsedMs: number): { bannerAlpha: number; riseY: number } {
  const t = clean(elapsedMs);
  const bannerAlpha = t < 800 ? clamp01(t / 220) : clamp01(1 - (t - 800) / 300);
  const riseY = 14 * (1 - clamp01(t / 220));
  return { bannerAlpha, riseY };
}
