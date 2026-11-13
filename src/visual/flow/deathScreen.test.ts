import { describe, expect, it } from 'vitest';
import {
  DEATH_ACCEPT_MS, DEATH_ITEMS, DeathChoiceModel, deathScreenState, formatRunTime, summaryLines,
} from './deathScreen';

describe('deathScreenState', () => {
  it('is all zero (zoom 1) at 0 ms', () => {
    const s = deathScreenState(0);
    expect(s).toEqual({ veilAlpha: 0, desaturate: 0, zoomK: 1, bannerAlpha: 0, summaryAlpha: 0, actionsAlpha: 0 });
  });
  it('reaches the stated end values', () => {
    expect(deathScreenState(900).veilAlpha).toBeCloseTo(0.55);
    expect(deathScreenState(1200).desaturate).toBe(1);
    expect(deathScreenState(1500).zoomK).toBeCloseTo(1.12);
  });
  it('staggers banner, summary and actions', () => {
    expect(deathScreenState(400).bannerAlpha).toBe(0);
    expect(deathScreenState(800).bannerAlpha).toBe(1);
    expect(deathScreenState(700).summaryAlpha).toBe(0);
    expect(deathScreenState(1100).summaryAlpha).toBe(1);
    expect(deathScreenState(900).actionsAlpha).toBe(0);
    expect(deathScreenState(1200).actionsAlpha).toBe(1);
  });
  it('is monotonic non-decreasing and bounded', () => {
    let prev = deathScreenState(0);
    for (let t = 0; t <= 3000; t += 10) {
      const s = deathScreenState(t);
      for (const k of Object.keys(s) as (keyof typeof s)[]) expect(s[k]).toBeGreaterThanOrEqual(prev[k]);
      expect(s.zoomK).toBeLessThanOrEqual(1.12 + 1e-9);
      prev = s;
    }
    expect(deathScreenState(-5).veilAlpha).toBe(0);
    expect(deathScreenState(NaN).zoomK).toBe(1);
  });
});

describe('summary', () => {
  it('formats time', () => {
    expect(formatRunTime(90500)).toBe('1:30');
    expect(formatRunTime(5000)).toBe('0:05');
  });
  it('lists the lines', () => {
    expect(summaryLines({ cause: 'death', durationMs: 90000, roomsCleared: 1, encountersCleared: 4 }))
      .toEqual(['Encontros vencidos: 4', 'Sala alcançada: 2', 'Tempo: 1:30']);
  });
});

describe('DeathChoiceModel', () => {
  it('items', () => {
    expect(DEATH_ITEMS.map((i) => i.id)).toEqual(['again', 'menu']);
  });
  it('gates choice on the accept delay', () => {
    const m = new DeathChoiceModel();
    expect(m.selected).toBe(0);
    expect(m.choose(DEATH_ACCEPT_MS - 1)).toBeNull();
    expect(m.choose(DEATH_ACCEPT_MS)).toBe('again');
    m.move(1);
    expect(m.choose(DEATH_ACCEPT_MS)).toBe('menu');
    m.move(1);
    expect(m.selected).toBe(0);
    m.move(-1);
    expect(m.selected).toBe(1);
    m.reset();
    expect(m.selected).toBe(0);
    m.select(5);
    expect(m.selected).toBe(0);
    m.select(1);
    expect(m.selected).toBe(1);
  });
});
