import { describe, it, expect } from 'vitest';
import type { V02Config } from '../v02/config';
import { playAllResults, playerDecisions, playerResult, scorePlayer } from './players';

/** Tiny config (test time): one style, one player, two short runs. */
const TINY: V02Config = { seed: 4242, styles: ['repetitivo'], playersPerStyle: 1, runsPerPlayer: 2, runsPerSession: 2, runCapMs: 20_000 };

describe('playerResult', () => {
  const [resp, sym] = playerResult('repetitivo', 0, TINY);

  it('returns one result per target (resposta first), with the models of each target', () => {
    expect(resp!.target).toBe('resposta');
    expect(sym!.target).toBe('simbolo');
    expect(sym).toMatchObject({ styleId: 'repetitivo', replicate: 0 });
    expect(sym!.decisions).toBeGreaterThan(0);
    expect(Object.keys(sym!.scores).sort()).toEqual(['baselineA', 'baselineB', 'ngram', 'ngramDecay']);
    for (const steps of Object.values(sym!.scores)) expect(steps).toHaveLength(sym!.decisions);
    expect(Object.keys(resp!.scores).sort()).toEqual(['baselineACtx', 'baselineAGlobal', 'baselineB', 'ngramCtx', 'ngramCtxDecay']);
    expect(resp!.decisions).toBeGreaterThan(0);
    for (const steps of Object.values(resp!.scores)) expect(steps).toHaveLength(resp!.decisions);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(playerResult('repetitivo', 0, TINY))).toBe(JSON.stringify([resp, sym]));
  });

  it('never takes a decision from an empty run', () => {
    const { decisions, responses, emptyRuns } = playerDecisions('repetitivo', 0, TINY);
    expect(decisions).toHaveLength(sym!.decisions);
    expect(responses).toHaveLength(resp!.decisions);
    const empty = new Set(emptyRuns);
    for (const d of decisions) expect(empty.has(d.runIdx)).toBe(false);
    for (const d of responses) expect(empty.has(d.runIdx)).toBe(false);
    for (const s of sym!.scores.ngram) expect(empty.has(s.runIdx)).toBe(false);
  });
});

describe('aleatorio player, two runs', () => {
  const cfg: V02Config = { ...TINY, styles: ['aleatorio'] };
  const [resp, sym] = playerResult('aleatorio', 0, cfg);

  it('gives two PlayerResults with different targets; the response one has no cancel steps', () => {
    expect([resp!.target, sym!.target]).toEqual(['resposta', 'simbolo']);
    const { responses } = playerDecisions('aleatorio', 0, cfg);
    expect(responses.some((d) => (d.cls as string) === 'cancel')).toBe(false);
    expect(resp!.decisions).toBe(responses.length);
  });
});

describe('scorePlayer', () => {
  it('a player with zero decisions is still well-formed (empty score lists, both targets)', () => {
    const rs = scorePlayer('aleatorio', 3, [], []);
    expect(rs).toHaveLength(2);
    expect(rs[1]).toEqual({
      target: 'simbolo',
      styleId: 'aleatorio',
      replicate: 3,
      decisions: 0,
      scores: { baselineA: [], baselineB: [], ngram: [], ngramDecay: [] },
    });
    expect(rs[0]).toMatchObject({ target: 'resposta', decisions: 0 });
    for (const steps of Object.values(rs[0]!.scores)) expect(steps).toEqual([]);
  });
});

describe('playAllResults', () => {
  it('plays cfg.styles x playersPerStyle in order (both targets per player) and reports progress per player', () => {
    const progress: Array<[number, number]> = [];
    const cfg: V02Config = { ...TINY, styles: ['repetitivo', 'aleatorio'] };
    const all = playAllResults(cfg, (done, total) => progress.push([done, total]));
    expect(all.map((r) => `${r.styleId}#${r.replicate}:${r.target}`)).toEqual([
      'repetitivo#0:resposta',
      'repetitivo#0:simbolo',
      'aleatorio#0:resposta',
      'aleatorio#0:simbolo',
    ]);
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });
});
