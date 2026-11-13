import { describe, expect, it } from 'vitest';
import { emberAlpha, spawnEmber, stepEmbers, type Ember } from './embers';

const W = 1280;
const H = 720;
const half = (): number => 0.5;
const ember = (over: Partial<Ember>): Ember => ({ x: 100, y: 100, speed: 50, sway: 0, phase: 0, size: 2, ...over });

describe('embers', () => {
  it('spawnEmber anywhere places it inside the screen, otherwise just below it', () => {
    const a = spawnEmber(half, W, H, true);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.y).toBeLessThanOrEqual(H);
    expect(spawnEmber(half, W, H, false).y).toBeGreaterThanOrEqual(H);
  });

  it('stepEmbers moves up by speed and respawns below once off the top', () => {
    const list = [ember({ y: 100 }), ember({ y: -5 })];
    stepEmbers(list, 1000, half, W, H);
    expect(list[0].y).toBe(50);
    expect(list[1].y).toBeGreaterThanOrEqual(H);
  });

  it('emberAlpha is 0 at the very bottom and top, 1 in the middle', () => {
    expect(emberAlpha(ember({ y: H }), H)).toBe(0);
    expect(emberAlpha(ember({ y: 0 }), H)).toBe(0);
    expect(emberAlpha(ember({ y: 360 }), H)).toBe(1);
  });
});
