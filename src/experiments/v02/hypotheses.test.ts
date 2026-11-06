import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { V02_SMOKE } from './cliArgs';
import { V02_OFFICIAL_SEED } from './config';
import * as H from './hypotheses';

describe('V0.2 pre-registered hypotheses (pinned: changing them needs the author)', () => {
  it('thresholds', () => {
    expect({
      ACC_MACRO: H.ACC_MACRO,
      ACC_EARLY: H.ACC_EARLY,
      ACC_PAIR: H.ACC_PAIR,
      MAX_ABS_RHO: H.MAX_ABS_RHO,
      PARTIAL_RHO: H.PARTIAL_RHO,
      MEDIAN_RUNS: H.MEDIAN_RUNS,
      MAX_NOISE_DROP: H.MAX_NOISE_DROP,
      LIVE_OFFLINE: H.LIVE_OFFLINE,
      MIN_DELTA: H.MIN_DELTA,
      MIN_PLAYERS: H.MIN_PLAYERS,
      MIN_VALUES: H.MIN_VALUES,
      EARLY_K: H.EARLY_K,
    }).toEqual({
      ACC_MACRO: 0.7,
      ACC_EARLY: 0.6,
      ACC_PAIR: 0.8,
      MAX_ABS_RHO: 0.85,
      PARTIAL_RHO: 0.6,
      MEDIAN_RUNS: 20,
      MAX_NOISE_DROP: 0.15,
      LIVE_OFFLINE: 0.9,
      MIN_DELTA: 0.33,
      MIN_PLAYERS: 10,
      MIN_VALUES: 10,
      EARLY_K: 10,
    });
    expect(H.EARLY_KS).toEqual([1, 3, 5, 10]);
  });

  it('V1-V9 in order, each with a question and a criterion; V9 pairs and V7 direction', () => {
    expect(H.V02_HYPOTHESES.map((h) => h.id)).toEqual(['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9']);
    for (const h of H.V02_HYPOTHESES) {
      expect(h.question.length).toBeGreaterThan(10);
      expect(h.criterion.length).toBeGreaterThan(10);
    }
    expect(H.V9_PAIRS).toEqual([
      ['paciente', 'bloqueador'],
      ['paciente', 'evasivo'],
      ['bloqueador', 'evasivo'],
    ]);
    expect([H.V7_HIGHER, H.V7_LOWER]).toEqual(['bloqueador', 'evasivo']);
  });
});

// The pre-registration document (experiments/v0/v02-preregistro.md) and the constants must agree. Each value is
// a table row `| NAME | value |` (decimal comma in the document), compared with the exported constant, so a
// change on either side fails here.
describe('V0.2 pre-registration document matches the code', () => {
  const doc = new TextDecoder().decode(
    readFileSync(fileURLToPath(new URL('../../../experiments/v0/v02-preregistro.md', import.meta.url))),
  );

  /** The single value cell of the row `| NAME | value | ... |`; fails if the row is missing or repeated. */
  function cell(name: string): string {
    const rows = doc.split(/\r?\n/).filter((l) => new RegExp(String.raw`^\|\s*${name}\s*\|`).test(l));
    expect(rows, `row ${name}`).toHaveLength(1);
    return rows[0].split('|')[2].trim();
  }
  /** Document number format: decimal comma, two decimals for non-integers (0,70), plain integers (20). */
  const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ','));

  const thresholds: Record<string, number> = {
    ACC_MACRO: H.ACC_MACRO,
    ACC_EARLY: H.ACC_EARLY,
    ACC_PAIR: H.ACC_PAIR,
    MAX_ABS_RHO: H.MAX_ABS_RHO,
    PARTIAL_RHO: H.PARTIAL_RHO,
    MEDIAN_RUNS: H.MEDIAN_RUNS,
    MAX_NOISE_DROP: H.MAX_NOISE_DROP,
    LIVE_OFFLINE: H.LIVE_OFFLINE,
    MIN_DELTA: H.MIN_DELTA,
  };

  for (const [name, value] of Object.entries(thresholds)) {
    it(`${name} = ${value}`, () => {
      expect(cell(name)).toBe(fmt(value));
    });
  }

  it('official seed, smoke seed and the exact official command', () => {
    expect(cell('SEMENTE_OFICIAL')).toBe(String(V02_OFFICIAL_SEED));
    expect(cell('SEMENTE_FUMACA')).toBe(String(V02_SMOKE.seed));
    expect(V02_OFFICIAL_SEED).toBe(20261110);
    expect(doc).toContain('npm run v02 -- --full --reviewed-before yes');
  });
});
