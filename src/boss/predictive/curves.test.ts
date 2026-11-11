import { describe, expect, it } from 'vitest';
import { PREDICTIVE, bossWisdom, clampW, epsilon, holdMaxMs, lead, tau, weightMult } from './curves';

describe('predictive curves', () => {
  it('bossWisdom floors the profile W at 0.65 and clamps the top', () => {
    expect(PREDICTIVE.bossWisdomFloor).toBe(0.65);
    expect(bossWisdom(0)).toBe(0.65);
    expect(bossWisdom(0.8)).toBe(0.8);
    expect(bossWisdom(NaN)).toBe(0.65);
    expect(bossWisdom(2)).toBe(1);
  });
  it('clamps W and treats NaN as 0', () => {
    expect(clampW(NaN)).toBe(0);
    expect(clampW(-1)).toBe(0);
    expect(clampW(5)).toBe(1);
    expect(clampW(0.3)).toBe(0.3);
  });
  it('tau at W=0, 0.5, 1', () => {
    expect(tau(0)).toBeCloseTo(0.9, 10);
    expect(tau(0.5)).toBeCloseTo(0.625, 10);
    expect(tau(1)).toBeCloseTo(0.35, 10);
  });
  it('tau never drops below 0.35', () => {
    for (const w of [1, 2, 100, Infinity]) expect(tau(w)).toBeGreaterThanOrEqual(0.35);
  });
  it('epsilon at W=0, 0.5, 1', () => {
    expect(epsilon(0)).toBe(0.5);
    expect(epsilon(0.5)).toBe(0.25);
    expect(epsilon(1)).toBe(0);
  });
  it('lead equals W', () => {
    expect(lead(0.4)).toBe(0.4);
    expect(lead(NaN)).toBe(0);
  });
  it('weightMult at W=0, 0.5, 1', () => {
    expect(weightMult(0)).toBe(1);
    expect(weightMult(0.5)).toBe(2);
    expect(weightMult(1)).toBe(3);
  });
  it('holdMaxMs at W=0, 0.5, 1', () => {
    expect(holdMaxMs(0)).toBe(400);
    expect(holdMaxMs(0.5)).toBe(600);
    expect(holdMaxMs(1)).toBe(800);
  });
  it('exposes timing constants', () => {
    expect(PREDICTIVE.queryMinMs).toBe(400);
    expect(PREDICTIVE.predictionValidMs).toBe(1200);
    expect(PREDICTIVE.chainMs).toBe(6000);
  });
});
