import { describe, expect, it } from 'vitest';
import { roomBannerLabel, roomEntryState } from './roomEntry';

describe('roomBannerLabel', () => {
  it('numbers rooms from 1 and names the boss room', () => {
    expect(roomBannerLabel(0, false)).toBe('SALA 1');
    expect(roomBannerLabel(4, false)).toBe('SALA 5');
    expect(roomBannerLabel(4, true)).toBe('SALA DO CHEFE');
  });
});

describe('roomEntryState', () => {
  it('fades in, holds, fades out', () => {
    expect(roomEntryState(0).bannerAlpha).toBe(0);
    expect(roomEntryState(220).bannerAlpha).toBe(1);
    expect(roomEntryState(500).bannerAlpha).toBe(1);
    expect(roomEntryState(1100).bannerAlpha).toBe(0);
  });
  it('rises from 14 to 0', () => {
    expect(roomEntryState(0).riseY).toBe(14);
    expect(roomEntryState(220).riseY).toBe(0);
    expect(roomEntryState(2000).riseY).toBe(0);
  });
  it('stays in range for any input', () => {
    for (let t = -50; t <= 5000; t += 10) {
      const s = roomEntryState(t);
      expect(s.bannerAlpha).toBeGreaterThanOrEqual(0);
      expect(s.bannerAlpha).toBeLessThanOrEqual(1);
    }
    expect(roomEntryState(NaN).bannerAlpha).toBe(0);
  });
});
