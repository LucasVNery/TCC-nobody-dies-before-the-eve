import { describe, it, expect } from 'vitest';
import { WISDOM_TIERS, computeWisdom, wisdomTier } from './wisdom';
import { ProfileAccumulator } from '../profile/profileAccumulator';
import type { ProfileView } from '../profile/profileView';

function addActions(acc: ProfileAccumulator, n: number): void {
  const types = ['light', 'heavy'] as const;
  const weapons = ['sword_shield', 'bow', 'heavy_weapon'];
  for (let i = 0; i < n; i++) {
    acc.recordAction(types[i % 2], weapons[i % 3]);
    if (i % 10 === 9) { acc.applyEncounterBoundary(); acc.applyRoomBoundary(); }
  }
}

function addWindows(acc: ProfileAccumulator, n: number): void {
  for (let i = 0; i < n; i++) {
    acc.recordOutcome('punish', i % 2 === 0 ? 'taken' : 'missed');
    acc.recordOutcome('distance', 'taken');
    acc.recordOutcome('patience', i % 3 === 0 ? 'expired' : 'taken');
  }
}

describe('WISDOM_TIERS', () => {
  it('has the five tiers with the fixed thresholds', () => {
    expect(WISDOM_TIERS.map((t) => t.min)).toEqual([0, 0.15, 0.35, 0.55, 0.75]);
    expect(WISDOM_TIERS.map((t) => t.label)).toEqual(['Incompetente', 'Desatento', 'Espertinho', 'Astuto', 'Sábio']);
    expect(WISDOM_TIERS.map((t) => t.id)).toEqual(['incompetente', 'desatento', 'espertinho', 'astuto', 'sabio']);
  });
});

describe('computeWisdom', () => {
  it('is exactly 0 for an empty profile, tier incompetente', () => {
    const w = computeWisdom(new ProfileAccumulator());
    expect(w).toBe(0);
    expect(wisdomTier(w).id).toBe('incompetente');
  });

  it('exceeds 0.15 with 50 actions of 3 labels plus family A windows', () => {
    const acc = new ProfileAccumulator();
    addActions(acc, 50);
    addWindows(acc, 30);
    expect(computeWisdom(acc)).toBeGreaterThan(0.15);
  });

  it('counts an insufficient skill as 0 even when its confidence is above 0', () => {
    const fake: ProfileView = {
      domain: () => null,
      confidence: () => 0.9,
      deficit: () => null,
      omission: () => null,
      sampleSize: () => 0,
    };
    expect(computeWisdom(fake)).toBe(0);
  });

  it('is the mean of the confidences when all skills have evidence, within [0,1]', () => {
    const fake: ProfileView = {
      domain: () => 0.5,
      confidence: () => 0.6,
      deficit: () => 0.5,
      omission: () => null,
      sampleSize: () => 20,
    };
    expect(computeWisdom(fake)).toBeCloseTo(0.6, 10);
  });

  it('is monotonic when evidence is added', () => {
    const acc = new ProfileAccumulator();
    const w0 = computeWisdom(acc);
    addActions(acc, 20);
    addWindows(acc, 5);
    const w1 = computeWisdom(acc);
    addActions(acc, 40);
    addWindows(acc, 20);
    const w2 = computeWisdom(acc);
    addActions(acc, 100);
    addWindows(acc, 60);
    const w3 = computeWisdom(acc);
    expect(w1).toBeGreaterThanOrEqual(w0);
    expect(w2).toBeGreaterThanOrEqual(w1);
    expect(w3).toBeGreaterThanOrEqual(w2);
    expect(w3).toBeGreaterThan(w0);
  });
});

describe('wisdomTier', () => {
  it.each([
    [0, 'incompetente'],
    [0.1499, 'incompetente'],
    [0.15, 'desatento'],
    [0.35, 'espertinho'],
    [0.55, 'astuto'],
    [0.75, 'sabio'],
    [1, 'sabio'],
    [-1, 'incompetente'],
    [2, 'sabio'],
  ])('w=%s is %s', (w, id) => {
    expect(wisdomTier(w).id).toBe(id);
  });
});
