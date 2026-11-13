import { describe, expect, it } from 'vitest';
import { FADE_IN_MS, FADE_OUT_MS, LOADER_LINES, MIN_VISIBLE_MS, LoaderModel, loaderLine } from './loaderModel';

describe('LoaderModel', () => {
  it('is hidden until covered', () => {
    const m = new LoaderModel();
    expect(m.alpha(0)).toBe(0);
    expect(m.active(0)).toBe(false);
    expect(m.covered(0)).toBe(false);
  });

  it('fades in, and is covered (opaque) only after the fade-in', () => {
    const m = new LoaderModel();
    m.cover(1000, 'enter');
    expect(m.active(1000)).toBe(true);
    expect(m.alpha(1000)).toBe(0);
    expect(m.alpha(1000 + FADE_IN_MS / 2)).toBeCloseTo(0.5, 5);
    expect(m.covered(1000 + FADE_IN_MS - 1)).toBe(false);
    expect(m.covered(1000 + FADE_IN_MS)).toBe(true);
  });

  it('stays at least MIN_VISIBLE_MS before fading out, so a quick load never flickers', () => {
    const m = new LoaderModel();
    m.cover(0, 'enter');
    m.release(50);
    expect(m.alpha(MIN_VISIBLE_MS - 1)).toBe(1);
    expect(m.alpha(MIN_VISIBLE_MS + FADE_OUT_MS / 2)).toBeCloseTo(0.5, 5);
    expect(m.active(MIN_VISIBLE_MS + FADE_OUT_MS)).toBe(false);
  });

  it('a slow load fades out as soon as it is released', () => {
    const m = new LoaderModel();
    m.cover(0, 'enter');
    expect(m.alpha(5000)).toBe(1);
    m.release(5000);
    expect(m.alpha(5000 + FADE_OUT_MS / 2)).toBeCloseTo(0.5, 5);
    expect(m.active(5000 + FADE_OUT_MS)).toBe(false);
  });

  it('a cover during the fade-out takes the curtain back without a jump', () => {
    const m = new LoaderModel();
    m.cover(0, 'enter');
    m.release(1000);
    const mid = 1000 + FADE_OUT_MS / 2;
    const before = m.alpha(mid);
    m.cover(mid, 'leave');
    expect(m.alpha(mid)).toBeCloseTo(before, 5);
    expect(m.alpha(mid + FADE_IN_MS)).toBe(1);
    expect(m.kind).toBe('leave');
  });

  it('holds the game underneath from the cover until the fade-out starts', () => {
    const m = new LoaderModel();
    expect(m.holding(0)).toBe(false);
    m.cover(0, 'enter');
    expect(m.holding(100)).toBe(true);
    m.release(200); // ready early: the curtain still stands until MIN_VISIBLE_MS
    expect(m.holding(MIN_VISIBLE_MS - 1)).toBe(true);
    expect(m.holding(MIN_VISIBLE_MS)).toBe(false);
  });

  it('release without a cover, or twice, is harmless', () => {
    const m = new LoaderModel();
    m.release(0);
    expect(m.active(0)).toBe(false);
    m.cover(0, 'enter');
    m.release(800);
    m.release(2000); // a second release does not push the fade-out later
    expect(m.active(MIN_VISIBLE_MS + FADE_OUT_MS)).toBe(false);
  });

  it('boot cover is opaque at once and releases after the minimum', () => {
    const m = new LoaderModel();
    m.cover(0, 'boot', true);
    expect(m.alpha(0)).toBe(1);
    expect(m.covered(0)).toBe(true);
    m.release(10);
    expect(m.alpha(MIN_VISIBLE_MS - 1)).toBe(1);
    expect(m.active(MIN_VISIBLE_MS + FADE_OUT_MS)).toBe(false);
  });

  it('has lines for every kind, and picks them by time without leaving the list', () => {
    for (const kind of ['boot', 'enter', 'leave'] as const) {
      expect(LOADER_LINES[kind].length).toBeGreaterThan(1);
      for (let t = 0; t < 20000; t += 700) expect(LOADER_LINES[kind]).toContain(loaderLine(kind, t));
    }
    expect(loaderLine('enter', 0)).not.toBe(loaderLine('enter', 100000)); // they rotate
  });
});
