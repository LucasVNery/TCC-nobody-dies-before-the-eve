import { describe, it, expect } from 'vitest';
import {
  AIR,
  airLight,
  approachMix,
  createDust,
  dustAlpha,
  dustPosition,
  lightShafts,
  shaftAlpha,
} from './arenaAir';
import { ARENA_THEMES } from './arenaTheme';

const W = 1280;
const H = 720;
const warmth = (c: number) => ((c >> 16) & 255) - (c & 255);

describe('arenaAir: golden dust', () => {
  it('is deterministic and starts spread over the screen', () => {
    const a = createDust();
    const b = createDust();
    expect(a).toEqual(b);
    expect(a).toHaveLength(AIR.dust.count);
    for (const m of a) {
      const p = dustPosition(m, 0, W, H);
      expect(p.x).toBeGreaterThanOrEqual(-AIR.dust.margin);
      expect(p.x).toBeLessThanOrEqual(W + AIR.dust.margin);
      expect(p.y).toBeGreaterThanOrEqual(-AIR.dust.margin);
      expect(p.y).toBeLessThanOrEqual(H + AIR.dust.margin);
    }
    const xs = a.map((m) => dustPosition(m, 0, W, H).x);
    expect(Math.min(...xs)).toBeLessThan(W / 4);
    expect(Math.max(...xs)).toBeGreaterThan((3 * W) / 4);
  });

  it('floats slowly and wraps around the screen forever, parallax included', () => {
    for (const m of createDust()) {
      for (const t of [0, 1000, 60_000, 3_600_000]) {
        for (const scroll of [{ x: 0, y: 0 }, { x: 5000, y: -3000 }]) {
          const p = dustPosition(m, t, W, H, scroll);
          expect(p.x).toBeGreaterThanOrEqual(-AIR.dust.margin);
          expect(p.x).toBeLessThanOrEqual(W + AIR.dust.margin);
          expect(p.y).toBeGreaterThanOrEqual(-AIR.dust.margin);
          expect(p.y).toBeLessThanOrEqual(H + AIR.dust.margin);
        }
      }
      // One second moves a mote a little (slow), never a jump (a wrap aside).
      const p0 = dustPosition(m, 10_000, W, H);
      const p1 = dustPosition(m, 11_000, W, H);
      const step = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      if (step < W / 2) {
        expect(step).toBeGreaterThan(0);
        expect(step).toBeLessThanOrEqual(AIR.dust.maxSpeed + AIR.dust.swayPx);
      }
    }
  });

  it('never goes above the telegraph limit (spec §4.6: particles over a telegraph stay at or below 0.5)', () => {
    for (const m of createDust()) {
      for (let t = 0; t < 20_000; t += 137) {
        for (const flashes of [true, false]) {
          for (const boss of [0, 1]) {
            const a = dustAlpha(m, t, flashes, airLight(ARENA_THEMES.sandstone.lightColor, boss).dustAlpha);
            expect(a).toBeGreaterThanOrEqual(0);
            expect(a).toBeLessThanOrEqual(AIR.dust.maxAlpha);
          }
        }
      }
    }
    expect(AIR.dust.maxAlpha).toBeLessThanOrEqual(0.35);
  });

  it('with flashes off the light does not pulse: dust and shafts hold a steady alpha', () => {
    const [m] = createDust();
    const light = airLight(ARENA_THEMES.marble.lightColor, 0);
    const dust = new Set<number>();
    const shaft = new Set<number>();
    for (let t = 0; t < 30_000; t += 250) {
      dust.add(dustAlpha(m, t, false, light.dustAlpha));
      shaft.add(shaftAlpha(0, t, false, light.shaftAlpha));
    }
    expect(dust.size).toBe(1);
    expect(shaft.size).toBe(1);
    // With flashes on they breathe, slowly.
    const on = new Set<number>();
    for (let t = 0; t < 30_000; t += 250) on.add(Math.round(shaftAlpha(0, t, true, light.shaftAlpha) * 1e4));
    expect(on.size).toBeGreaterThan(1);
  });
});

describe('arenaAir: light shafts', () => {
  it('a few faint diagonal bands from the top, all leaning the same way', () => {
    const shafts = lightShafts(W, H);
    expect(shafts.length).toBeGreaterThanOrEqual(2);
    expect(shafts.length).toBeLessThanOrEqual(4);
    for (const quad of shafts) {
      expect(quad).toHaveLength(4);
      const [topL, topR, botR, botL] = quad;
      expect(topL.y).toBeLessThanOrEqual(0);
      expect(botL.y).toBeGreaterThanOrEqual(H);
      // Diagonal: the band's bottom sits to the right of its top (light from the upper left, like the sky's sun).
      expect(botL.x - topL.x).toBeGreaterThan(H * 0.3);
      expect(topR.x).toBeGreaterThan(topL.x);
      expect(botR.x).toBeGreaterThan(botL.x);
    }
  });

  it('stay very subtle at any time, boss room included', () => {
    for (const boss of [0, 0.5, 1]) {
      const light = airLight(ARENA_THEMES.limestone.lightColor, boss);
      for (let i = 0; i < 3; i++) {
        for (let t = 0; t < 20_000; t += 333) {
          expect(shaftAlpha(i, t, true, light.shaftAlpha)).toBeLessThanOrEqual(AIR.shaft.maxAlpha);
        }
      }
    }
    expect(AIR.shaft.maxAlpha).toBeLessThanOrEqual(0.1);
  });
});

describe('arenaAir: boss-room light', () => {
  it('is warmer and has more contrast than an ordinary room, for every theme', () => {
    for (const t of Object.values(ARENA_THEMES)) {
      const room = airLight(t.lightColor, 0);
      const boss = airLight(t.lightColor, 1);
      expect(warmth(boss.shaftColor)).toBeGreaterThan(warmth(room.shaftColor));
      expect(warmth(boss.dustColor)).toBeGreaterThan(warmth(room.dustColor));
      expect(boss.vignetteAlpha).toBeGreaterThan(room.vignetteAlpha);
      expect(boss.shaftAlpha).toBeGreaterThan(room.shaftAlpha);
    }
  });

  it('an ordinary room takes its light colour from the theme', () => {
    expect(airLight(ARENA_THEMES.sandstone.lightColor, 0).shaftColor).toBe(ARENA_THEMES.sandstone.lightColor);
    expect(airLight(ARENA_THEMES.marble.lightColor, 0).dustColor).toBe(ARENA_THEMES.marble.lightColor);
  });

  it('the vignette stays light: the edges darken a little, never to the point of hiding the arena', () => {
    for (const boss of [0, 1]) {
      const v = airLight(ARENA_THEMES.mossy.lightColor, boss).vignetteAlpha;
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThanOrEqual(AIR.vignette.maxAlpha);
    }
    expect(AIR.vignette.maxAlpha).toBeLessThanOrEqual(0.35);
  });

  it('eases in and out without overshoot', () => {
    expect(approachMix(0, 1, 0)).toBe(0);
    let m = 0;
    let last = 0;
    for (let i = 0; i < 600; i++) {
      m = approachMix(m, 1, 16);
      expect(m).toBeGreaterThanOrEqual(last);
      expect(m).toBeLessThanOrEqual(1);
      last = m;
    }
    expect(m).toBeGreaterThan(0.99);
    expect(approachMix(1, 0, 1e9)).toBe(0);
    expect(approachMix(0.4, 0.4, 16)).toBe(0.4);
    // A paused frame with a huge or bogus delta is harmless.
    expect(approachMix(0.2, 1, Number.NaN)).toBe(0.2);
    expect(approachMix(0.2, 1, -50)).toBe(0.2);
  });
});
