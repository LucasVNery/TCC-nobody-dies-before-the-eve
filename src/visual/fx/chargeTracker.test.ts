import { describe, expect, it } from 'vitest';
import { ChargeTracker } from './chargeTracker';

/** The heavy weapon's charge window in the logic (actionRegistry): reach grows from 200 ms to 1100 ms of hold. */
const HEAVY = { minHoldMs: 200, maxHoldMs: 1100 };
const SWORD = { minHoldMs: 150, maxHoldMs: 900 };

describe('ChargeTracker', () => {
  it('is 0 before any charge is seen', () => {
    expect(new ChargeTracker().level()).toBe(0);
  });

  it('follows the charge window of the action: 0 up to minHold, 1 at maxHold, linear between', () => {
    const c = new ChargeTracker();
    c.observe(1000, true, HEAVY);
    c.observe(1200, true, HEAVY);
    expect(c.level()).toBe(0);
    c.observe(1650, true, HEAVY);
    expect(c.level()).toBeCloseTo(0.5, 5);
    c.observe(1800, true, HEAVY);
    expect(c.level()).toBeLessThan(0.7); // 800 ms held is NOT a full heavy-weapon charge
    c.observe(2100, true, HEAVY);
    expect(c.level()).toBe(1);
    c.observe(5000, true, HEAVY);
    expect(c.level()).toBe(1);
  });

  it('uses each weapon own window', () => {
    const c = new ChargeTracker();
    c.observe(0, true, SWORD);
    c.observe(900, true, SWORD);
    expect(c.level()).toBe(1);
    const h = new ChargeTracker();
    h.observe(0, true, HEAVY);
    h.observe(900, true, HEAVY);
    expect(h.level()).toBeLessThan(1);
  });

  it('does not advance while the simulation is frozen (hit-stop)', () => {
    const c = new ChargeTracker();
    c.observe(0, true, HEAVY);
    c.observe(650, true, HEAVY);
    const before = c.level();
    c.observe(900, true, HEAVY, true);
    c.observe(1200, true, HEAVY, true);
    expect(c.level()).toBe(before);
    c.observe(1300, true, HEAVY);
    expect(c.level()).toBeGreaterThan(before);
    expect(c.level()).toBeLessThan(1);
  });

  it('drops to 0 on release or when the charge is no longer seen', () => {
    const a = new ChargeTracker();
    a.observe(0, true, HEAVY);
    a.observe(700, true, HEAVY);
    a.release();
    expect(a.level()).toBe(0);
    const b = new ChargeTracker();
    b.observe(0, true, HEAVY);
    b.observe(700, true, HEAVY);
    b.observe(710, false);
    expect(b.level()).toBe(0);
  });

  it('a released charge stays at 0 until charging is seen stopping and starting again', () => {
    const c = new ChargeTracker();
    c.observe(0, true, HEAVY);
    c.release();
    c.observe(100, true, HEAVY); // the same action, now in its strike or recovery, still reads as "charging"
    c.observe(900, true, HEAVY);
    expect(c.level()).toBe(0);
    c.observe(1000, false);
    c.observe(1100, true, HEAVY);
    c.observe(1750, true, HEAVY);
    expect(c.level()).toBeCloseTo(0.5, 5);
  });

  it('after resync (back from the pause) the paused time does not count as held time', () => {
    const c = new ChargeTracker();
    c.observe(0, true, HEAVY);
    c.observe(650, true, HEAVY);
    const before = c.level();
    c.resync(60650); // a minute paused with Q still held
    c.observe(60666, true, HEAVY);
    expect(c.level()).toBeLessThan(before + 0.05);
    expect(c.level()).toBeGreaterThan(before);
  });

  it('is 0 for a charging reading without a charge window', () => {
    const c = new ChargeTracker();
    c.observe(0, true);
    c.observe(2000, true);
    expect(c.level()).toBe(0);
  });
});
