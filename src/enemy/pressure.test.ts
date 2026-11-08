import { describe, it, expect } from 'vitest';
import { KitingDetector, NEUTRAL_TUNING, PRESSURE_CONFIG, tuningFor } from './pressure';

const FIELDS = ['patternPauseMs', 'chaseSpeedMult', 'lungeWeightMult', 'lungeCooldownScale'] as const;

describe('tuningFor', () => {
  it('W=0 returns exactly the neutral tuning, for any k', () => {
    expect(tuningFor(0, 0)).toEqual(NEUTRAL_TUNING);
    expect(tuningFor(0, 1)).toEqual(NEUTRAL_TUNING);
    expect(tuningFor(0, 0.5)).toEqual(NEUTRAL_TUNING);
  });

  it('neutral values match 0.0.7', () => {
    expect(NEUTRAL_TUNING).toEqual({ patternPauseMs: 700, chaseSpeedMult: 1, lungeWeightMult: 1, lungeCooldownScale: 1 });
  });

  it('is monotone in W and in k (pause and cooldown non-increasing, others non-decreasing)', () => {
    const dir = { patternPauseMs: -1, chaseSpeedMult: 1, lungeWeightMult: 1, lungeCooldownScale: -1 };
    for (const f of FIELDS) {
      for (let i = 0; i < 10; i++) {
        const a = i / 10;
        const b = (i + 1) / 10;
        for (const fixed of [0, 0.5, 1]) {
          expect((tuningFor(b, fixed)[f] - tuningFor(a, fixed)[f]) * dir[f]).toBeGreaterThanOrEqual(-1e-9);
          expect((tuningFor(fixed, b)[f] - tuningFor(fixed, a)[f]) * dir[f]).toBeGreaterThanOrEqual(-1e-9);
        }
      }
    }
  });

  it('respects the ceilings at W=1, k=1', () => {
    const t = tuningFor(1, 1);
    expect(t.patternPauseMs).toBeGreaterThanOrEqual(PRESSURE_CONFIG.pauseMinMs);
    expect(t.chaseSpeedMult).toBeLessThanOrEqual(PRESSURE_CONFIG.chaseMaxMult);
    expect(t.lungeWeightMult).toBeCloseTo(1.6, 9);
    expect(t.lungeCooldownScale).toBeCloseTo(0.6, 9);
  });

  it('matches the formulas at a mid point', () => {
    const t = tuningFor(0.5, 0.5);
    expect(t.patternPauseMs).toBeCloseTo(590, 9);
    expect(t.chaseSpeedMult).toBeCloseTo(1 + 0.05 + 0.0375, 9);
  });

  it('clamps out-of-range and non-finite inputs without NaN', () => {
    expect(tuningFor(5, 5)).toEqual(tuningFor(1, 1));
    expect(tuningFor(-3, -3)).toEqual(NEUTRAL_TUNING);
    for (const t of [tuningFor(NaN, NaN), tuningFor(NaN, 1), tuningFor(1, NaN)]) {
      for (const f of FIELDS) expect(Number.isFinite(t[f])).toBe(true);
    }
    expect(tuningFor(NaN, 1)).toEqual(NEUTRAL_TUNING);
  });
});

describe('KitingDetector', () => {
  const far = 100;
  const near = 20;

  it('starts at 0', () => {
    expect(new KitingDetector().level).toBe(0);
  });

  it('rises to ~0.5 after 2 s far away, then decays to 0 after 1 s near', () => {
    const d = new KitingDetector();
    for (let i = 0; i < 120; i++) d.step(1000 / 60, far);
    expect(d.level).toBeCloseTo(0.5, 2);
    for (let i = 0; i < 60; i++) d.step(1000 / 60, near);
    expect(d.level).toBeCloseTo(0, 2);
  });

  it('distance exactly at reach + margin does not raise', () => {
    const d = new KitingDetector();
    d.step(1000, 45 + PRESSURE_CONFIG.kitingMargin);
    expect(d.level).toBe(0);
  });

  it('stays within [0,1]', () => {
    const d = new KitingDetector();
    for (let i = 0; i < 1000; i++) d.step(100, far);
    expect(d.level).toBe(1);
    for (let i = 0; i < 1000; i++) d.step(100, near);
    expect(d.level).toBe(0);
  });

  it('reset zeroes the level', () => {
    const d = new KitingDetector();
    d.step(2000, far);
    expect(d.level).toBeGreaterThan(0);
    d.reset();
    expect(d.level).toBe(0);
  });

  it('stepMs 0 changes nothing', () => {
    const d = new KitingDetector();
    d.step(1000, far);
    const before = d.level;
    d.step(0, far);
    d.step(0, near);
    expect(d.level).toBe(before);
  });

  it('NaN or negative inputs never produce NaN', () => {
    const d = new KitingDetector();
    d.step(1000, far);
    const before = d.level;
    d.step(NaN, far);
    d.step(-500, far);
    d.step(100, NaN);
    expect(d.level).toBe(before);
    d.step(100, -50);
    expect(Number.isNaN(d.level)).toBe(false);
    expect(d.level).toBeGreaterThanOrEqual(0);
    expect(d.level).toBeLessThanOrEqual(1);
  });
});
