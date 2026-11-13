import { describe, it, expect } from 'vitest';
import {
  shakeFor,
  telegraphFill,
  telegraphStrokes,
  SHAKE_PX,
  SHAKE_DECAY_MS,
  FLASH_MS,
  DAMAGE_NUMBER_MS,
  TELEGRAPH_COLORS,
  TELEGRAPH_FILL_ALPHA,
  TELEGRAPH_OUTLINE_ALPHA,
  TELEGRAPH_UNDERSTROKE,
} from './feedbackDefs';

describe('feedbackDefs', () => {
  it('pins the constants', () => {
    expect(SHAKE_PX).toEqual({ light: 4, heavy: 9 });
    expect(SHAKE_DECAY_MS).toBe(250);
    expect(FLASH_MS).toBe(100);
    expect(DAMAGE_NUMBER_MS).toBe(700);
  });

  it('shakeFor maps the hit kind to amplitude and decay', () => {
    expect(shakeFor('light')).toEqual({ px: 4, decayMs: 250 });
    expect(shakeFor('heavy')).toEqual({ px: 9, decayMs: 250 });
  });

  it('telegraph colours and alphas are the function colours the game always used', () => {
    expect(TELEGRAPH_COLORS).toEqual({ swing: 0xff9800, combo: 0xff9800, slam: 0xf44336, lunge: 0x00bcd4 });
    expect(TELEGRAPH_OUTLINE_ALPHA).toBe(0.55);
    expect(TELEGRAPH_FILL_ALPHA).toBe(0.35);
  });

  it('telegraphStrokes draws a darker, wider under-stroke first, then the coloured contour unchanged', () => {
    const [under, top] = telegraphStrokes(3, 0xff9800, 0.9);
    expect(top).toEqual({ width: 3, color: 0xff9800, alpha: 0.9 });
    expect(under.color).toBe(TELEGRAPH_UNDERSTROKE.color);
    expect(under.width).toBe(3 + TELEGRAPH_UNDERSTROKE.extraWidth);
    expect(under.alpha).toBeCloseTo(TELEGRAPH_UNDERSTROKE.alpha);
    expect(TELEGRAPH_UNDERSTROKE.extraWidth).toBeGreaterThanOrEqual(2);
    // deep blue-violet, much darker than any function colour
    const luma = (c: number) => 0.299 * ((c >> 16) & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255);
    expect(luma(TELEGRAPH_UNDERSTROKE.color)).toBeLessThan(50);
  });

  it('the under-stroke follows a faint contour down (a closing contour fading in never gets a heavy dark line)', () => {
    const [faint] = telegraphStrokes(3, 0xf44336, 0.3);
    const [full] = telegraphStrokes(2, 0xf44336, TELEGRAPH_OUTLINE_ALPHA);
    expect(full.alpha).toBeCloseTo(TELEGRAPH_UNDERSTROKE.alpha);
    expect(faint.alpha).toBeCloseTo((TELEGRAPH_UNDERSTROKE.alpha * 0.3) / TELEGRAPH_OUTLINE_ALPHA);
    expect(faint.alpha).toBeLessThan(full.alpha);
    expect(telegraphStrokes(2, 0xf44336, 0)[0].alpha).toBe(0);
  });

  it('telegraphFill clamps to 0..1', () => {
    expect(telegraphFill(-0.5)).toBe(0);
    expect(telegraphFill(0)).toBe(0);
    expect(telegraphFill(0.4)).toBe(0.4);
    expect(telegraphFill(1)).toBe(1);
    expect(telegraphFill(3)).toBe(1);
    expect(telegraphFill(Number.NaN)).toBe(0);
  });
});
