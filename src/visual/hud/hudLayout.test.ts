import { describe, it, expect } from 'vitest';
import { HUD_LAYOUT, staminaMarks, progressDots, dotsWidth } from './hudLayout';

describe('hudLayout', () => {
  it('staminaMarks(150, [15, 35, 35]) equals [0.1, 0.2333…]', () => {
    const m = staminaMarks(150, [15, 35, 35]);
    expect(m).toHaveLength(2);
    expect(m[0]).toBeCloseTo(0.1);
    expect(m[1]).toBeCloseTo(0.2333, 3);
    expect(staminaMarks(150, [35, 15])[0]).toBeCloseTo(0.1);
  });

  it('progressDots(2, 3) marks the first filled and the second current', () => {
    expect(progressDots(2, 3)).toEqual([
      { filled: true, current: false },
      { filled: false, current: true },
      { filled: false, current: false },
    ]);
  });

  it('dots fit for up to 8 encounters', () => {
    expect(dotsWidth(8)).toBeLessThan(300);
  });

  it('layout keeps the help panel clear of the boss bar', () => {
    expect(HUD_LAYOUT.help.maxBottom).toBeLessThan(HUD_LAYOUT.bossName.y - 12);
  });

  it('the notice sits above the boss name', () => {
    expect(HUD_LAYOUT.notice.y).toBeLessThan(HUD_LAYOUT.bossName.y - 20);
  });
});
