import { describe, it, expect } from 'vitest';
import type { V02Config } from '../v02/config';
import { playAllResults, playerDecisions, playerResult, scorePlayer } from './players';

/** Tiny config (test time): one style, one player, two short runs. */
const TINY: V02Config = { seed: 4242, styles: ['repetitivo'], playersPerStyle: 1, runsPerPlayer: 2, runsPerSession: 2, runCapMs: 20_000 };

describe('playerResult', () => {
  const r = playerResult('repetitivo', 0, TINY);

  it('has decisions and one step score per decision for each of the four models', () => {
    expect(r).toMatchObject({ styleId: 'repetitivo', replicate: 0 });
    expect(r.decisions).toBeGreaterThan(0);
    expect(Object.keys(r.scores).sort()).toEqual(['baselineA', 'baselineB', 'ngram', 'ngramDecay']);
    for (const steps of Object.values(r.scores)) expect(steps).toHaveLength(r.decisions);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(playerResult('repetitivo', 0, TINY))).toBe(JSON.stringify(r));
  });

  it('never takes a decision from an empty run', () => {
    const { decisions, emptyRuns } = playerDecisions('repetitivo', 0, TINY);
    expect(decisions).toHaveLength(r.decisions);
    const empty = new Set(emptyRuns);
    for (const d of decisions) expect(empty.has(d.runIdx)).toBe(false);
    for (const s of r.scores.ngram) expect(empty.has(s.runIdx)).toBe(false);
  });
});

describe('scorePlayer', () => {
  it('a player with zero decisions is still well-formed (empty score lists)', () => {
    const r = scorePlayer('aleatorio', 3, []);
    expect(r).toEqual({
      styleId: 'aleatorio',
      replicate: 3,
      decisions: 0,
      scores: { baselineA: [], baselineB: [], ngram: [], ngramDecay: [] },
    });
  });
});

describe('playAllResults', () => {
  it('plays cfg.styles x playersPerStyle in order and reports progress', () => {
    const progress: Array<[number, number]> = [];
    const cfg: V02Config = { ...TINY, styles: ['repetitivo', 'aleatorio'] };
    const all = playAllResults(cfg, (done, total) => progress.push([done, total]));
    expect(all.map((r) => `${r.styleId}#${r.replicate}`)).toEqual(['repetitivo#0', 'aleatorio#0']);
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });
});
