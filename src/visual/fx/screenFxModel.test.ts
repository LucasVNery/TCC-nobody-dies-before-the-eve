import { describe, expect, it } from 'vitest';
import { ScreenFxModel } from './screenFxModel';
import { FX_COLORS } from './fxSpecs';

describe('ScreenFxModel', () => {
  it('shows nothing at full health with nothing fired', () => {
    const s = new ScreenFxModel().state(1000, 1, true);
    expect([s.vignetteAlpha, s.flashAlpha, s.edgeAlpha]).toEqual([0, 0, 0]);
  });

  it('hurt: a red vignette from 0.5 to 0 in 350 ms', () => {
    const m = new ScreenFxModel();
    m.hurt(0);
    expect(m.state(0, 1, true).vignetteAlpha).toBeCloseTo(0.5, 5);
    const mid = m.state(175, 1, true).vignetteAlpha;
    expect(mid).toBeGreaterThanOrEqual(0.2);
    expect(mid).toBeLessThanOrEqual(0.3);
    expect(m.state(350, 1, true).vignetteAlpha).toBe(0);
    expect(m.state(9000, 1, true).vignetteAlpha).toBe(0);
  });

  it('parry with flashes on: a blue-white flash from 0.25 to 0 in 120 ms and no edge mark', () => {
    const m = new ScreenFxModel();
    m.parry(0);
    const s0 = m.state(0, 1, true);
    expect(s0.flashAlpha).toBeCloseTo(0.25, 5);
    expect(s0.flashColor).toBe(0xe1f5fe);
    expect(s0.edgeAlpha).toBe(0);
    expect(m.state(60, 1, true).flashAlpha).toBeGreaterThan(0);
    expect(m.state(120, 1, true).flashAlpha).toBe(0);
  });

  it('parry with flashes off: never a full-screen flash, an edge mark instead', () => {
    const m = new ScreenFxModel();
    m.parry(0);
    for (const t of [0, 30, 60, 90, 119]) {
      const s = m.state(t, 1, false);
      expect(s.flashAlpha).toBe(0);
      expect(s.edgeAlpha).toBeGreaterThan(0);
      expect(s.edgeColor).toBe(0xe1f5fe);
    }
    expect(m.state(120, 1, false).edgeAlpha).toBe(0);
  });

  it('low health pulses the vignette between 0.15 and 0.35, only strictly below 25% and while alive', () => {
    const m = new ScreenFxModel();
    const seen: number[] = [];
    for (let t = 0; t <= 2000; t += 20) seen.push(m.state(t, 0.2, true).vignetteAlpha);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0.15);
    expect(Math.max(...seen)).toBeLessThanOrEqual(0.35);
    expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.1);
    expect(m.state(500, 0.25, true).vignetteAlpha).toBe(0);
    expect(m.state(500, 0, true).vignetteAlpha).toBe(0);
  });

  it('a hit during low health shows the stronger of the two', () => {
    const m = new ScreenFxModel();
    m.hurt(1000);
    expect(m.state(1000, 0.2, true).vignetteAlpha).toBeCloseTo(0.5, 5);
    expect(m.state(1340, 0.2, true).vignetteAlpha).toBeGreaterThanOrEqual(0.15);
  });

  it('death: a stronger vignette, 0.6 fading out in 900 ms (the next run has already started under it)', () => {
    const m = new ScreenFxModel();
    m.death(0);
    expect(m.state(0, 1, true).vignetteAlpha).toBeCloseTo(0.6, 5);
    expect(m.state(450, 1, true).vignetteAlpha).toBeGreaterThan(0.2);
    expect(m.state(900, 1, true).vignetteAlpha).toBe(0);
  });

  it('room change: gold flash peaks at 0.7 and fades to 0 in 520 ms', () => {
    const m = new ScreenFxModel();
    m.roomChange(0);
    const s0 = m.state(0, 1, true);
    expect(s0.flashAlpha).toBeCloseTo(0.7, 5);
    expect(s0.flashColor).toBe(FX_COLORS.gold);
    expect(m.state(260, 1, true).flashAlpha).toBeCloseTo(0.35, 5);
    expect(m.state(520, 1, true).flashAlpha).toBe(0);
  });

  it('room change without flashes: no flash, gold edge mark', () => {
    const m = new ScreenFxModel();
    m.roomChange(0);
    const s = m.state(0, 1, false);
    expect(s.flashAlpha).toBe(0);
    expect(s.edgeAlpha).toBeGreaterThan(0);
    expect(s.edgeColor).toBe(FX_COLORS.gold);
    expect(m.state(520, 1, false).edgeAlpha).toBe(0);
  });

  it('a stronger parry wins the colour when both coincide', () => {
    const m = new ScreenFxModel();
    m.roomChange(100);
    m.parry(500);
    const s = m.state(500, 1, true);
    expect(s.flashColor).toBe(FX_COLORS.parry);
    const e = m.state(500, 1, false);
    expect(e.edgeColor).toBe(FX_COLORS.parry);
    const m2 = new ScreenFxModel();
    m2.roomChange(0);
    m2.parry(0);
    expect(m2.state(0, 1, true).flashColor).toBe(FX_COLORS.gold);
  });
});
