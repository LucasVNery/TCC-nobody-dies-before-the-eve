import { describe, it, expect } from 'vitest';
import { DEFAULT_HUMANIZER } from '../v0/humanizer';
import { STYLE_IDS } from '../v0/styles';
import { NOISY_HUMANIZER, type V02Config } from './config';
import { agentIndexFor, experimentConfigFor, playAllPlayers, playerRecord } from './playerRecord';

const CFG: V02Config = { seed: 4242, styles: ['repetitivo'], playersPerStyle: 1, runsPerPlayer: 3, runsPerSession: 3, runCapMs: 60_000 };
/** Smaller still for the multi-player runs (test time). */
const TINY: V02Config = { seed: 4242, styles: ['repetitivo'], playersPerStyle: 2, runsPerPlayer: 2, runsPerSession: 2, runCapMs: 30_000 };

describe('playerRecord', () => {
  const r0 = playerRecord('repetitivo', 0, 'normal', CFG);

  it('one reading entry per evidence run (6 readings each), never more than runsPerPlayer', () => {
    expect(r0.runsOfEvidence).toBeGreaterThan(0);
    expect(r0.readings).toHaveLength(Math.min(r0.runsOfEvidence, CFG.runsPerPlayer));
    expect(r0.readings).toHaveLength(r0.runsOfEvidence);
    for (const r of r0.readings) expect(r).toHaveLength(6);
    expect(r0).toMatchObject({ styleId: 'repetitivo', replicate: 0, noise: 'normal' });
  });

  it('run windows exclude empty runs and have one entry per (run, dimension)', () => {
    const runs = new Set(r0.runWindows.map((w) => w.runIdx));
    expect(runs.size).toBe(r0.runsOfEvidence);
    expect(r0.runWindows).toHaveLength(runs.size * 6);
  });

  it('keeps only the compact record: no log, no accumulator', () => {
    expect(Object.keys(r0).sort()).toEqual(['noise', 'readings', 'replicate', 'runWindows', 'runsOfEvidence', 'styleId']);
  });

  it('is deterministic; replicates 0 and 1 differ', () => {
    expect(playerRecord('repetitivo', 0, 'normal', CFG)).toEqual(r0);
    expect(playerRecord('repetitivo', 1, 'normal', CFG)).not.toEqual(r0);
  });
});

describe('agentIndexFor / experimentConfigFor', () => {
  it('agentIndex = style position + |STYLE_IDS| x (replicate + playersPerStyle if double)', () => {
    const n = STYLE_IDS.length;
    const k = STYLE_IDS.indexOf('repetitivo');
    expect(agentIndexFor('repetitivo', 0, 'normal', TINY)).toBe(k);
    expect(agentIndexFor('repetitivo', 1, 'normal', TINY)).toBe(k + n);
    expect(agentIndexFor('repetitivo', 0, 'double', TINY)).toBe(k + n * 2);
    expect(agentIndexFor('repetitivo', 1, 'double', TINY)).toBe(k + n * 3);
  });

  it('double noise uses NOISY_HUMANIZER, normal uses DEFAULT_HUMANIZER; the V0.2 parameters pass through', () => {
    expect(experimentConfigFor('repetitivo', 'double', TINY).humanizer).toBe(NOISY_HUMANIZER);
    const normal = experimentConfigFor('repetitivo', 'normal', TINY);
    expect(normal.humanizer).toBe(DEFAULT_HUMANIZER);
    expect(normal).toMatchObject({ seed: 4242, agents: ['repetitivo'], runsPerAgent: 2, runsPerSession: 2, runCapMs: 30_000 });
    expect(normal.boss).toBeUndefined();
  });
});

describe('playAllPlayers', () => {
  const progress: [number, number][] = [];
  const all = playAllPlayers(TINY, (d, t) => progress.push([d, t]));

  it('normal players first, then double, in stable order (style, then replicate)', () => {
    expect(all.map((r) => [r.styleId, r.noise, r.replicate])).toEqual([
      ['repetitivo', 'normal', 0],
      ['repetitivo', 'normal', 1],
      ['repetitivo', 'double', 0],
      ['repetitivo', 'double', 1],
    ]);
    expect(progress).toEqual([
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 4],
    ]);
  });

  it('records equal the single-player call', () => {
    expect(all[3]).toEqual(playerRecord('repetitivo', 1, 'double', TINY));
  });

  it('a superset of styles reproduces exactly the records of the common style', () => {
    const both = playAllPlayers({ ...TINY, styles: ['evasivo', 'repetitivo'], runCapMs: 15_000, runsPerPlayer: 1, runsPerSession: 1 });
    const alone = playAllPlayers({ ...TINY, runCapMs: 15_000, runsPerPlayer: 1, runsPerSession: 1 });
    expect(both.filter((r) => r.styleId === 'repetitivo')).toEqual(alone);
    expect(both.filter((r) => r.styleId === 'evasivo')).toHaveLength(4);
  });
});
