import { describe, it, expect } from 'vitest';
import { GhostBar, GHOST_HOLD_MS, GHOST_FALL_MS } from './ghostBar';

describe('GhostBar', () => {
  it('follows a drop at once and holds the ghost for 400 ms', () => {
    const g = new GhostBar(100);
    g.set(60, 1000);
    expect(g.value).toBe(60);
    expect(g.ghost(1000)).toBe(100);
    expect(g.ghost(1000 + GHOST_HOLD_MS - 1)).toBe(100);
  });

  it('then falls linearly to the value in 350 ms', () => {
    const g = new GhostBar(100);
    g.set(60, 1000);
    const start = 1000 + GHOST_HOLD_MS;
    expect(g.ghost(start + GHOST_FALL_MS / 2)).toBeCloseTo(80);
    expect(g.ghost(start + GHOST_FALL_MS)).toBeCloseTo(60);
    expect(g.ghost(start + GHOST_FALL_MS + 500)).toBe(60);
  });

  it('a second hit during the hold keeps the ghost and restarts the hold', () => {
    const g = new GhostBar(100);
    g.set(60, 1000);
    g.set(40, 1300);
    expect(g.ghost(1300 + GHOST_HOLD_MS - 1)).toBe(100);
    expect(g.ghost(1300 + GHOST_HOLD_MS + GHOST_FALL_MS)).toBeCloseTo(40);
  });

  it('a heal lifts the bar and the ghost to the new value', () => {
    const g = new GhostBar(100);
    g.set(40, 1000);
    g.set(70, 1100);
    expect(g.value).toBe(70);
    expect(g.ghost(1100)).toBe(70);
    expect(g.ghost(5000)).toBe(70);
  });

  it('ghost is never below value', () => {
    const g = new GhostBar(100);
    g.set(30, 0);
    for (let t = 0; t < 1500; t += 25) expect(g.ghost(t)).toBeGreaterThanOrEqual(g.value);
  });

  it('a new drop after the fall finished starts from the value before it', () => {
    const g = new GhostBar(100);
    g.set(60, 0);
    g.set(30, 5000);
    expect(g.ghost(5000)).toBe(60);
  });

  it('setting the same value every frame does not cut a running ghost', () => {
    const g = new GhostBar(100);
    g.set(60, 1000);
    for (let t = 1016; t < 1000 + GHOST_HOLD_MS; t += 16) g.set(60, t);
    expect(g.ghost(1000 + GHOST_HOLD_MS - 1)).toBe(100);
    g.set(60, 1000 + GHOST_HOLD_MS + GHOST_FALL_MS / 2);
    expect(g.ghost(1000 + GHOST_HOLD_MS + GHOST_FALL_MS / 2)).toBeCloseTo(80);
  });
});
