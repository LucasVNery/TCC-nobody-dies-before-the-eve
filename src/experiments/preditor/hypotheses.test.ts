import { describe, it, expect } from 'vitest';
import { STYLE_IDS } from '../v0/styles';
import * as H from './hypotheses';

describe('predictor pre-registered hypotheses (provisional thresholds pinned: changing them needs the author)', () => {
  it('thresholds', () => {
    expect({
      P1_MARGIN: H.P1_MARGIN,
      P1_MIN_STYLES: H.P1_MIN_STYLES,
      P2_GAIN: H.P2_GAIN,
      P2_MIN_STYLES: H.P2_MIN_STYLES,
      P3_MAX_DIFF: H.P3_MAX_DIFF,
      P4_MAX_ECE: H.P4_MAX_ECE,
      P4_MIN_DECISIONS: H.P4_MIN_DECISIONS,
      P5_RUN1_ACC_SLACK: H.P5_RUN1_ACC_SLACK,
    }).toEqual({
      P1_MARGIN: 0.05,
      P1_MIN_STYLES: 3,
      P2_GAIN: 0.03,
      P2_MIN_STYLES: 3,
      P3_MAX_DIFF: 0.03,
      P4_MAX_ECE: 0.1,
      P4_MIN_DECISIONS: 200,
      P5_RUN1_ACC_SLACK: 0.02,
    });
    expect(H.P1_STYLES).toEqual(['repetitivo', 'bloqueador', 'evasivo', 'paciente']);
    expect(H.P3_STYLE).toBe('aleatorio');
  });

  it('response-target constants (provisional, author chose P4_MIN_EVAL_STEPS)', () => {
    expect({ P4_MIN_EVAL_STEPS: H.P4_MIN_EVAL_STEPS, P4_FROM_STEP_RESPONSE: H.P4_FROM_STEP_RESPONSE }).toEqual({
      P4_MIN_EVAL_STEPS: 50,
      P4_FROM_STEP_RESPONSE: 200,
    });
  });

  it('texts speak of the response target', () => {
    const t = (id: string) => H.PREDITOR_HYPOTHESES.find((x) => x.id === id)!.criterion;
    expect(t('P1')).toMatch(/A_ctx/);
    expect(t('P1')).toContain(' B');
    expect(t('P3')).toMatch(/A_ctx/);
    expect(t('P4')).toMatch(/passo 200/);
    expect(t('P6')).toMatch(/3\/9/);
  });

  it('every style named by a hypothesis exists in STYLE_IDS', () => {
    for (const s of [...H.P1_STYLES, H.P3_STYLE]) expect(STYLE_IDS).toContain(s);
  });

  it('P1-P6 in order, each with a question and a criterion', () => {
    expect(H.PREDITOR_HYPOTHESES.map((h) => h.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6']);
    for (const h of H.PREDITOR_HYPOTHESES) {
      expect(h.question.length).toBeGreaterThan(10);
      expect(h.criterion.length).toBeGreaterThan(10);
    }
  });
});
