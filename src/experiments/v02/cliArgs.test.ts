import { describe, it, expect } from 'vitest';
import { STYLE_IDS } from '../v0/styles';
import { V02_SMOKE, defaultV02OutName, outDirError, parseV02Args, type V02Options } from './cliArgs';
import { DEFAULT_V02, V02_OFFICIAL_SEED } from './config';

// The V0 and V0.1 seeds, built from parts (they must never appear literally in a test).
const V0_PILOT = ['2026', '1019'].join('');
const V01_OFFICIAL = ['2026', '1105'].join('');

const errs = (...a: string[]): string[] => {
  const r = parseV02Args(a);
  if (r.ok) throw new Error('expected rejection');
  return r.errors;
};
const opts = (...a: string[]): V02Options => {
  const r = parseV02Args(a);
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.options;
};

describe('parseV02Args', () => {
  it('without --full the official seed is refused, naming what is missing', () => {
    expect(V02_OFFICIAL_SEED).toBe(DEFAULT_V02.seed);
    const e = errs().join(' ');
    expect(e).toContain('--full');
    expect(e).toContain('--reviewed-before');
    expect(errs('--seed', String(V02_OFFICIAL_SEED)).join(' ')).toContain('--full');
    expect(errs('--reviewed-before', 'yes').join(' ')).toContain('--full');
  });

  it('--full requires --reviewed-before yes|no and then uses the pre-registered parameters', () => {
    expect(errs('--full').join(' ')).toContain('--reviewed-before');
    expect(errs('--full', '--reviewed-before', 'maybe').join(' ')).toContain('yes or no');
    const o = opts('--full', '--reviewed-before', 'yes');
    expect(o).toMatchObject({
      seed: V02_OFFICIAL_SEED,
      full: true,
      reviewedBefore: true,
      styles: [...STYLE_IDS],
      playersPerStyle: DEFAULT_V02.playersPerStyle,
      runs: DEFAULT_V02.runsPerPlayer,
      runsPerSession: DEFAULT_V02.runsPerSession,
      capMs: DEFAULT_V02.runCapMs,
    });
    expect(opts('--full', '--reviewed-before', 'no').reviewedBefore).toBe(false);
  });

  it('--full refuses another seed and any change of the pre-registered parameters', () => {
    expect(errs('--full', '--reviewed-before', 'yes', '--seed', '7').join(' ')).toContain('--full');
    expect(errs('--full', '--reviewed-before', 'yes', '--players', '5').join(' ')).toContain('--players');
    expect(errs('--full', '--reviewed-before', 'yes', '--styles', 'evasivo').join(' ')).toContain('--styles');
  });

  it('--smoke: seed 4242, 2 styles, 4 players per style, 5 runs, 60 000 ms cap; refused with --full', () => {
    const o = opts('--smoke');
    expect(o).toMatchObject({ seed: 4242, playersPerStyle: 4, runs: 5, capMs: 60_000, smoke: true, full: false });
    expect(o.styles).toHaveLength(2);
    expect(o.styles).toEqual(V02_SMOKE.styles);
    expect(errs('--smoke', '--full', '--reviewed-before', 'yes').join(' ')).toContain('--smoke');
    expect(errs('--smoke', '--seed', String(V02_OFFICIAL_SEED)).join(' ')).toContain('pre-registered');
  });

  it('the V0 and V0.1 seeds are always refused', () => {
    expect(errs('--seed', V0_PILOT).join(' ')).toContain('V0');
    expect(errs('--seed', V01_OFFICIAL).join(' ')).toContain('V0');
    expect(errs('--smoke', '--seed', V01_OFFICIAL).join(' ')).toContain('V0');
  });

  it('another seed needs neither --full nor --reviewed-before', () => {
    expect(opts('--seed', '7', '--players', '2', '--runs', '3', '--styles', 'paciente,evasivo')).toMatchObject({
      seed: 7,
      playersPerStyle: 2,
      runs: 3,
      styles: ['paciente', 'evasivo'],
    });
  });

  it('(m1) fewer than 2 players per style is refused (a cross-fit fold would train on nothing)', () => {
    expect(errs('--seed', '7', '--players', '1').join(' ')).toContain('--players');
    expect(errs('--seed', '7', '--players', '0').join(' ')).toContain('--players');
  });

  it('rejects unknown, repeated, positional and --flag=value arguments, and missing values', () => {
    expect(errs('--smoke', '--bogus').join(' ')).toContain('unknown argument "--bogus"');
    expect(errs('--smoke', 'extra').join(' ')).toContain('unexpected argument');
    expect(errs('--smoke', '--runs=5').join(' ')).toContain('--flag=value');
    expect(errs('--smoke', '--smoke').join(' ')).toContain('twice');
    expect(errs('--seed', '7', '--seed', '8').join(' ')).toContain('twice');
    expect(errs('--smoke', '--out').join(' ')).toContain('needs a value');
    expect(errs('--smoke', '--runs', '--force').join(' ')).toContain('needs a value');
    expect(errs('--smoke', '--runs', '0').join(' ')).toContain('--runs');
    expect(errs('--smoke', '--runs', '2.5').join(' ')).toContain('--runs');
    expect(errs('--smoke', '--styles', 'nobody').join(' ')).toContain('unknown style');
    expect(errs('--smoke', '--styles', 'evasivo,evasivo').join(' ')).toContain('duplicate');
  });
});

describe('outDirError', () => {
  it('a folder with content is refused unless --force', () => {
    expect(outDirError(opts('--smoke'), true)).toContain('--force');
    expect(outDirError(opts('--smoke', '--force'), true)).toBeNull();
    expect(outDirError(opts('--smoke'), false)).toBeNull();
  });
});

describe('defaultV02OutName', () => {
  it('local date and time, v02, seed and smoke marker', () => {
    const now = new Date(2026, 10, 5, 9, 7);
    expect(defaultV02OutName(4242, true, now)).toBe('2026-11-05-0907-v02-seed4242-smoke');
    expect(defaultV02OutName(7, false, now)).toBe('2026-11-05-0907-v02-seed7');
  });
});
