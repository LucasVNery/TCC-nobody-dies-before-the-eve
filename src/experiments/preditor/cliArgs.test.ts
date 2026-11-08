import { describe, it, expect } from 'vitest';
import { STYLE_IDS } from '../v0/styles';
import { outDirError, parsePreditorArgs, type PreditorOptions } from './cliArgs';
import { DEFAULT_PREDITOR, PREDITOR_OFFICIAL_SEED, PREDITOR_SMOKE } from './config';

// Seeds of earlier experiments, built from parts (they must never appear literally in a test).
const FORBIDDEN = [['2026', '1019'], ['2026', '1105'], ['2026', '1110']].map((p) => p.join(''));

const errs = (...a: string[]): string[] => {
  const r = parsePreditorArgs(a);
  if (r.ok) throw new Error('expected rejection');
  return r.errors;
};
const opts = (...a: string[]): PreditorOptions => {
  const r = parsePreditorArgs(a);
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.options;
};

describe('parsePreditorArgs', () => {
  it('defaults: all styles, the predictor seed and the default sizes', () => {
    const o = opts();
    expect(o).toMatchObject({
      styles: [...STYLE_IDS],
      seed: PREDITOR_OFFICIAL_SEED,
      playersPerStyle: DEFAULT_PREDITOR.playersPerStyle,
      runs: DEFAULT_PREDITOR.runsPerPlayer,
      runsPerSession: DEFAULT_PREDITOR.runsPerSession,
      capMs: DEFAULT_PREDITOR.runCapMs,
      out: null,
      smoke: false,
      force: false,
    });
  });

  it('the predictor seed is none of the earlier experiments', () => {
    expect(FORBIDDEN).not.toContain(String(PREDITOR_OFFICIAL_SEED));
  });

  it('--smoke: 3 players per style, 6 runs, 3 runs per session, every style', () => {
    const o = opts('--smoke');
    expect(o).toMatchObject({ smoke: true, playersPerStyle: 3, runs: 6, runsPerSession: 3, seed: PREDITOR_SMOKE.seed });
    expect(o.styles).toEqual([...STYLE_IDS]);
    expect(PREDITOR_SMOKE.seed).not.toBe(PREDITOR_OFFICIAL_SEED);
  });

  it('explicit values override the defaults', () => {
    const o = opts('--styles', 'evasivo,aleatorio', '--players', '2', '--runs', '4', '--runs-per-session', '2', '--cap-ms', '5000', '--seed', '7', '--out', 'x', '--force');
    expect(o).toMatchObject({ styles: ['evasivo', 'aleatorio'], playersPerStyle: 2, runs: 4, runsPerSession: 2, capMs: 5000, seed: 7, out: 'x', force: true });
  });

  it('invalid values are errors', () => {
    expect(errs('--players', '0').join(' ')).toContain('--players');
    expect(errs('--runs', 'abc').join(' ')).toContain('--runs');
    expect(errs('--styles', 'ninja').join(' ')).toContain('unknown style');
    expect(errs('--styles', 'evasivo,evasivo').join(' ')).toContain('duplicate');
    expect(errs('--seed').join(' ')).toContain('needs a value');
    expect(errs('--bogus').join(' ')).toContain('unknown argument');
    expect(errs('--seed=3').join(' ')).toContain('not supported');
    expect(errs('--smoke', '--smoke').join(' ')).toContain('twice');
  });

  it('refuses the seeds of the V0, V0.1 and V0.2 experiments', () => {
    for (const s of FORBIDDEN) expect(errs('--seed', s).join(' ')).toContain('never reused');
  });
});

describe('outDirError', () => {
  it('an existing folder with content needs --force', () => {
    expect(outDirError(opts('--out', 'x'), true)).toContain('--force');
    expect(outDirError(opts('--out', 'x', '--force'), true)).toBeNull();
    expect(outDirError(opts('--out', 'x'), false)).toBeNull();
  });
});
