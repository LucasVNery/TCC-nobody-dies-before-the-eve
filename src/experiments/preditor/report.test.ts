import { describe, it, expect } from 'vitest';
import type { StepScore } from '../../predictor/prequential';
import type { StyleId } from '../v0/styles';
import { evaluateHypotheses, type PlayerResult } from './evaluate';
import { buildReport } from './report';

function steps(hits: readonly number[], runIdx: number, offset = 0): StepScore[] {
  return hits.map((h, i) => ({
    runIdx,
    step: offset + i,
    runStep: i,
    top1Hit: h === 1,
    top3Hit: h === 1,
    confidence: 0.4,
    logLoss: 1.2,
    brier: 0.7,
  }));
}

function player(styleId: StyleId, replicate: number, perRun: Array<[number, number[]]>): PlayerResult {
  const all: StepScore[] = [];
  for (const [runIdx, hits] of perRun) all.push(...steps(hits, runIdx, all.length));
  return { styleId, replicate, decisions: all.length, scores: { baselineA: all, baselineB: all, ngram: all, ngramDecay: all } };
}

const RESULTS: PlayerResult[] = [
  // run 1 (runIdx 1) has no steps: the curve must show a dash there, never NaN
  player('repetitivo', 0, [
    [0, [1, 0, 1]],
    [2, [1, 1]],
  ]),
  player('aleatorio', 0, [[0, [0, 0, 1]]]),
  // a player with zero decisions
  player('evasivo', 0, []),
];

describe('buildReport', () => {
  const md = buildReport(RESULTS, evaluateHypotheses(RESULTS), { seed: 4242, gameVersion: '0.0.8', smoke: true, runsPerPlayer: 3 });

  it('lists P1-P6 with their verdicts', () => {
    for (const id of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']) expect(md).toContain(id);
  });

  it('has a highlighted row for the aleatorio control and never prints NaN', () => {
    expect(md).toMatch(/\*\*aleatorio\*\*/);
    expect(md).not.toContain('NaN');
    expect(md).not.toContain('Infinity');
  });

  it('carries meta and the smoke warning; a run without steps shows a dash', () => {
    expect(md).toContain('4242');
    expect(md).toContain('0.0.8');
    expect(md.toLowerCase()).toContain('smoke');
    expect(md).toContain('—');
  });

  it('works with no results at all', () => {
    const empty = buildReport([], evaluateHypotheses([]), { seed: 1, gameVersion: 'x', smoke: false });
    expect(empty).not.toContain('NaN');
    for (const id of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']) expect(empty).toContain(id);
  });
});
