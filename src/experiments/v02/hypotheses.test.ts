import { describe, it, expect } from 'vitest';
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
