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
  return { target: 'simbolo', styleId, replicate, decisions: all.length, scores: { baselineA: all, baselineB: all, ngram: all, ngramDecay: all } };
}

const RESULTS: PlayerResult[] = [
  // runIdx 1 is empty: the curve indexes by evidence-run ordinal, so runIdx 2 is column 2 (no shift, no dash)
  player('repetitivo', 0, [
    [0, [1, 0, 1]],
    [2, [1, 1]],
  ]),
  player('aleatorio', 0, [[0, [0, 0, 1]]]),
  // a player with zero decisions
  player('evasivo', 0, []),
];

describe('buildReport', () => {
  const md = buildReport(RESULTS, evaluateHypotheses(RESULTS, 'simbolo'), { seed: 4242, gameVersion: '0.0.8', smoke: true, runsPerPlayer: 3 });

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

  it('curve columns are the ordinal of evidence runs: an empty run does not shift or blank a column', () => {
    const rows = md
      .split('\n')
      .filter((l) => l.startsWith('| repetitivo |'))
      .map((l) => l.split('|').map((c) => c.trim()))
      .filter((c) => c.length === 6); // style + 3 run columns (curve table only)
    expect(rows.length).toBe(1);
    const curve = rows[0]!;
    expect(curve[2]).not.toBe('—'); // ordinal 1 (runIdx 0)
    expect(curve[3]).toBe('1.000'); // ordinal 2 (runIdx 2): both hits
    expect(curve[4]).toBe('—'); // ordinal 3: nobody has it
  });

  it('works with no results at all', () => {
    const empty = buildReport([], evaluateHypotheses([], 'simbolo'), { seed: 1, gameVersion: 'x', smoke: false });
    expect(empty).not.toContain('NaN');
    for (const id of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']) expect(empty).toContain(id);
  });
});
