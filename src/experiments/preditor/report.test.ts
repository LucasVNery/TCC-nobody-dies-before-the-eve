import { describe, it, expect } from 'vitest';
import type { StepScore } from '../../predictor/prequential';
import type { StyleId } from '../v0/styles';
import { evaluateHypotheses, type EvalTarget, type PlayerResult } from './evaluate';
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

function player(styleId: StyleId, replicate: number, perRun: Array<[number, number[]]>, target: EvalTarget = 'simbolo'): PlayerResult {
  const all: StepScore[] = [];
  for (const [runIdx, hits] of perRun) all.push(...steps(hits, runIdx, all.length));
  const scores: Record<string, StepScore[]> =
    target === 'simbolo'
      ? { baselineA: all, baselineB: all, ngram: all, ngramDecay: all }
      : { baselineACtx: all, baselineAGlobal: all, baselineB: all, ngramCtx: all, ngramCtxDecay: all };
  return { target, styleId, replicate, decisions: all.length, scores };
}

const SPECS: Array<[StyleId, number, Array<[number, number[]]>]> = [
  // runIdx 1 is empty: the curve indexes by evidence-run ordinal, so runIdx 2 is column 2 (no shift, no dash)
  ['repetitivo', 0, [[0, [1, 0, 1]], [2, [1, 1]]]],
  ['aleatorio', 0, [[0, [0, 0, 1]]]],
  // a player with zero decisions
  ['evasivo', 0, []],
];
const RESULTS: PlayerResult[] = [
  ...SPECS.map(([s, r, p]) => player(s, r, p, 'resposta')),
  ...SPECS.map(([s, r, p]) => player(s, r, p, 'simbolo')),
];
const both = (rs: readonly PlayerResult[]) => ({ resposta: evaluateHypotheses(rs, 'resposta'), simbolo: evaluateHypotheses(rs, 'simbolo') });
const META = { seed: 4242, gameVersion: '0.0.8', smoke: true, runsPerPlayer: 3 };
const PRIMARY = 'Alvo primário: classe de resposta dado o contexto';
const SECONDARY = 'Alvo secundário: símbolo completo (5b-1)';

describe('buildReport', () => {
  const md = buildReport(RESULTS, both(RESULTS), META);
  const sections = (): [string, string] => {
    const a = md.indexOf(PRIMARY);
    const b = md.indexOf(SECONDARY);
    return [md.slice(a, b), md.slice(b)];
  };

  it('has the two target titles, primary before secondary', () => {
    expect(md).toContain(PRIMARY);
    expect(md).toContain(SECONDARY);
    expect(md.indexOf(PRIMARY)).toBeLessThan(md.indexOf(SECONDARY));
    expect(md).toContain('2026-11-09');
  });

  it('lists P1-P6 exactly once per target', () => {
    for (const sec of sections()) {
      for (const id of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']) {
        expect(sec.split('\n').filter((l) => l.startsWith(`| ${id} |`)).length).toBe(1);
      }
    }
  });

  it('puts the aleatorio control in its own sub-section in both targets, and never prints NaN', () => {
    for (const sec of sections()) expect(sec).toMatch(/### Controle negativo: `aleatorio`/);
    expect(md).toMatch(/\*\*aleatorio\*\*/);
    expect(md).not.toContain('NaN');
    expect(md).not.toContain('Infinity');
  });

  it('uses the response comparators in the primary section only', () => {
    const [p, s] = sections();
    expect(p).toContain('top-1 A_ctx');
    expect(s).not.toContain('top-1 A_ctx');
  });

  it('renders each target own criterion texts', () => {
    const [p, s] = sections();
    const crit = (sec: string) =>
      sec
        .split('\n')
        .filter((l) => /^\| P[1-6] \|/.test(l))
        .join('\n');
    for (const phrase of ['A_ctx', 'passo 200', 'acaso 3/9 ']) {
      expect(crit(p)).toContain(phrase);
      expect(crit(s)).not.toContain(phrase);
    }
    expect(crit(s)).toContain('linha A');
    expect(crit(s)).toContain('3/90');
  });

  it('states the P4_MIN_EVAL_STEPS provenance as the controller choice', () => {
    expect(md).toContain('escolha do controlador');
    expect(md).not.toContain('propostos na spec');
  });

  it('carries meta and the smoke warning; a run without steps shows a dash', () => {
    expect(md).toContain('4242');
    expect(md).toContain('0.0.8');
    expect(md.toLowerCase()).toContain('smoke');
    expect(md).toContain('—');
  });

  it('curve columns are the ordinal of evidence runs, per target: an empty run does not shift or blank a column', () => {
    for (const sec of sections()) {
      const rows = sec
        .split('\n')
        .filter((l) => l.startsWith('| repetitivo |'))
        .map((l) => l.split('|').map((c) => c.trim()))
        .filter((c) => c.length === 6); // style + 3 run columns (curve table only)
      expect(rows.length).toBe(1);
      const curve = rows[0]!;
      expect(curve[2]).not.toBe('—'); // ordinal 1 (runIdx 0)
      expect(curve[3]).toBe('1.000'); // ordinal 2 (runIdx 2): both hits
      expect(curve[4]).toBe('—'); // ordinal 3: nobody has it
    }
  });

  it('works with no results at all', () => {
    const empty = buildReport([], both([]), { seed: 1, gameVersion: 'x', smoke: false });
    expect(empty).not.toContain('NaN');
    expect(empty).toContain(PRIMARY);
    expect(empty).toContain(SECONDARY);
    for (const id of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']) expect(empty).toContain(id);
  });
});
