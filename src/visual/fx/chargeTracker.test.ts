import { describe, expect, it } from 'vitest';
import { ChargeTracker } from './chargeTracker';

describe('ChargeTracker', () => {
  it('is 0 before any charge is seen', () => {
    expect(new ChargeTracker().level(500)).toBe(0);
  });

  it('grows linearly to 1 over 800 ms of charging', () => {
    const c = new ChargeTracker();
    c.observe(1000, true);
    c.observe(1400, true);
    expect(c.level(1400)).toBeCloseTo(0.5, 5);
    expect(c.level(1800)).toBe(1);
    expect(c.level(5000)).toBe(1);
  });

  it('drops to 0 on release or when the charge is no longer seen', () => {
    const a = new ChargeTracker();
    a.observe(0, true);
    a.release();
    expect(a.level(400)).toBe(0);
    const b = new ChargeTracker();
    b.observe(0, true);
    b.observe(300, false);
    expect(b.level(400)).toBe(0);
  });

  it('a released charge stays at 0 until charging is seen stopping and starting again', () => {
    const c = new ChargeTracker();
    c.observe(0, true);
    c.release();
    c.observe(100, true); // the same action, now in its strike or recovery, still reads as "charging"
    expect(c.level(500)).toBe(0);
    c.observe(600, false);
    c.observe(700, true);
    expect(c.level(1100)).toBeCloseTo(0.5, 5);
  });
});
