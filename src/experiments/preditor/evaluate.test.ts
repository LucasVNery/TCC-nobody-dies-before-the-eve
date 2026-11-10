import { describe, it, expect } from 'vitest';
import type { StepScore } from '../../predictor/prequential';
import type { StyleId } from '../v0/styles';
import { defaultModels, defaultResponseModels, evaluateHypotheses, type HypothesisReport, type ModelSet, type PlayerResult } from './evaluate';
import { P4_FROM_STEP_RESPONSE, P4_MIN_EVAL_STEPS } from './hypotheses';

const evalSym = (rs: readonly PlayerResult[]) => evaluateHypotheses(rs, 'simbolo');
const evalResp = (rs: readonly PlayerResult[]) => evaluateHypotheses(rs, 'resposta');

// ------------------------------------------------------------------ fixtures

interface StepOpts {
  runIdx?: number;
  confidence?: number;
  /** top3 hits; defaults to the top1 hits. */
  top3?: readonly number[];
  /** Global step offset (for concatenating runs). */
  offset?: number;
}

/** Hand-built steps: hits[i] = 1 means top1 hit at step i. */
function mk(hits: readonly number[], o: StepOpts = {}): StepScore[] {
  return hits.map((h, i) => ({
    runIdx: o.runIdx ?? 0,
    step: (o.offset ?? 0) + i,
    runStep: i,
    top1Hit: h === 1,
    top3Hit: (o.top3 ?? hits)[i] === 1,
    confidence: o.confidence ?? 0.5,
    logLoss: 1,
    brier: 1,
  }));
}

/** n steps with k hits first, then misses. */
function acc(n: number, k: number, o: StepOpts = {}): StepScore[] {
  return mk(
    Array.from({ length: n }, (_, i) => (i < k ? 1 : 0)),
    o,
  );
}

function player(
  styleId: StyleId,
  replicate: number,
  scores: Partial<Record<keyof ModelSet, StepScore[]>>,
  decisions?: number,
): PlayerResult {
  const full = { baselineA: [], baselineB: [], ngram: [], ngramDecay: [], ...scores };
  return { target: 'simbolo', styleId, replicate, decisions: decisions ?? full.ngram.length, scores: full };
}

function get(reports: HypothesisReport[], id: HypothesisReport['id']): HypothesisReport {
  const r = reports.find((x) => x.id === id);
  expect(r, id).toBeDefined();
  return r!;
}

// ------------------------------------------------------------------ models

describe('defaultModels', () => {
  it('builds fresh predictors for the four models; decay changes the n-gram', () => {
    const m = defaultModels();
    expect(Object.keys(m).sort()).toEqual(['baselineA', 'baselineB', 'ngram', 'ngramDecay']);
    for (const f of Object.values(m)) {
      const p = f();
      expect(typeof p.predict).toBe('function');
      expect(f()).not.toBe(p);
    }
    const plain = m.ngram();
    const decayed = m.ngramDecay();
    const seq = ['a', 'b', 'a', 'b', 'a', 'a', 'a'];
    const sym = Object.keys(plain.predict());
    for (const i of seq) {
      const s = sym[i === 'a' ? 0 : 1]!;
      plain.observe(s);
      decayed.observe(s);
    }
    expect(decayed.predict()).not.toEqual(plain.predict());
  });
});

// ------------------------------------------------------------------ evaluator

describe('evaluateHypotheses', () => {
  it('empty input: P1..P6 in order, all sem-dados, no throw', () => {
    const r = evalSym([]);
    expect(r.map((x) => x.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6']);
    for (const x of r) expect(x.verdict).toBe('sem-dados');
  });

  describe('P1 (n-gram top-1 - baseline A >= P1_MARGIN in >= P1_MIN_STYLES of P1_STYLES)', () => {
    const win = (s: StyleId, rep = 0) => player(s, rep, { ngram: acc(20, 12), baselineA: acc(20, 10) }); // +0.10
    const tie = (s: StyleId, rep = 0) => player(s, rep, { ngram: acc(20, 10), baselineA: acc(20, 10) }); // 0

    it('confirmada with 3 of 4 styles', () => {
      const r = get(evalSym([win('repetitivo'), win('bloqueador'), win('evasivo'), tie('paciente')]), 'P1');
      expect(r.verdict).toBe('confirmada');
      expect(r.numbers.stylesPassing).toBe(3);
      expect(r.numbers['diff.repetitivo']).toBeCloseTo(0.1);
      expect(r.numbers['diff.paciente']).toBeCloseTo(0);
    });

    it('refutada with 2 of 4 styles', () => {
      const r = get(evalSym([win('repetitivo'), win('bloqueador'), tie('evasivo'), tie('paciente')]), 'P1');
      expect(r.verdict).toBe('refutada');
      expect(r.numbers.stylesPassing).toBe(2);
    });

    it('per style uses the median over replicates (an outlier replicate does not flip it)', () => {
      const outlier = (s: StyleId) => player(s, 2, { ngram: acc(20, 0), baselineA: acc(20, 20) }); // -1.0
      const rs = (['repetitivo', 'bloqueador', 'evasivo'] as StyleId[]).flatMap((s) => [win(s, 0), win(s, 1), outlier(s)]);
      expect(get(evalSym([...rs, tie('paciente')]), 'P1').verdict).toBe('confirmada');
      // the mean would be about -0.27 per style; with two outliers out of three the median flips
      const rs2 = (['repetitivo', 'bloqueador', 'evasivo'] as StyleId[]).flatMap((s) => [
        win(s, 0),
        player(s, 1, { ngram: acc(20, 0), baselineA: acc(20, 20) }),
        outlier(s),
      ]);
      expect(get(evalSym([...rs2, tie('paciente')]), 'P1').verdict).toBe('refutada');
    });

    it('a difference exactly at the margin passes (floating-point tolerance)', () => {
      const edge = (s: StyleId) => player(s, 0, { ngram: acc(20, 12), baselineA: acc(20, 11) }); // 0.6 - 0.55
      const r = get(evalSym([edge('repetitivo'), edge('bloqueador'), edge('evasivo')]), 'P1');
      expect(r.verdict).toBe('confirmada');
    });

    it('styles outside P1_STYLES do not count; fewer than P1_MIN_STYLES evaluable styles is sem-dados', () => {
      expect(get(evalSym([win('repetitivo'), win('bloqueador'), win('agressivo')]), 'P1').verdict).toBe(
        'sem-dados',
      );
    });
  });

  describe('P2 (last third - first third of top-1, median over players >= P2_GAIN in >= P2_MIN_STYLES)', () => {
    const rising = (s: StyleId) => player(s, 0, { ngram: mk([0, 0, 0, 0, 1, 0, 1, 1, 1]) }); // +1.0
    const flat = (s: StyleId) => player(s, 0, { ngram: mk([1, 0, 0, 1, 0, 0, 1, 0, 0]) }); // 0
    const tiny = (s: StyleId) => player(s, 1, { ngram: mk([1, 1]) }); // < 3 decisions

    it('confirmada when 3 P1 styles rise; players with < 3 decisions are excluded without throwing', () => {
      const r = get(
        evalSym([rising('repetitivo'), rising('bloqueador'), rising('evasivo'), tiny('paciente'), tiny('evasivo')]),
        'P2',
      );
      expect(r.verdict).toBe('confirmada');
      expect(r.numbers['gain.repetitivo']).toBeCloseTo(1);
      expect(r.numbers.excludedShort).toBe(2);
      expect(r.numbers['gain.paciente']).toBeUndefined();
    });

    it('refutada when only 2 rise', () => {
      const r = get(evalSym([rising('repetitivo'), rising('bloqueador'), flat('evasivo'), flat('paciente')]), 'P2');
      expect(r.verdict).toBe('refutada');
      expect(r.numbers.stylesPassing).toBe(2);
    });

    it('a decline is not a gain', () => {
      const falling = (s: StyleId) => player(s, 0, { ngram: mk([1, 1, 1, 0, 0, 0, 0, 0, 0]) });
      expect(
        get(evalSym([falling('repetitivo'), falling('bloqueador'), falling('evasivo')]), 'P2').verdict,
      ).toBe('refutada');
    });
  });

  describe('P3 (negative control: aleatorio n-gram - A <= P3_MAX_DIFF)', () => {
    const al = (k: number, rep = 0) => player('aleatorio', rep, { ngram: acc(100, k), baselineA: acc(100, 50) });

    it('confirmada when the difference is within the limit (0.03 exactly passes)', () => {
      const r = get(evalSym([al(53), al(50, 1), al(53, 2)]), 'P3');
      expect(r.verdict).toBe('confirmada');
      expect(r.numbers.diff).toBeCloseTo(0.03);
    });

    it('refutada when larger, and the detail mentions leakage / measurement error', () => {
      const r = get(evalSym([al(60), al(55, 1)]), 'P3');
      expect(r.verdict).toBe('refutada');
      expect(r.detail).toMatch(/vazamento/);
      expect(r.detail).toMatch(/erro de medida/);
      expect(r.detail).toMatch(/estrutura do jogo no símbolo/);
    });

    it('sem-dados without aleatorio players', () => {
      const r = get(evalSym([player('repetitivo', 0, { ngram: acc(10, 5), baselineA: acc(10, 5) })]), 'P3');
      expect(r.verdict).toBe('sem-dados');
    });
  });

  describe('P4 (ECE of the n-gram <= P4_MAX_ECE, only players with >= P4_MIN_DECISIONS)', () => {
    const good = (rep: number, decisions: number) =>
      player('variado', rep, { ngram: mk([1, 0, 1, 0, 1, 0, 1, 0], { confidence: 0.5 }) }, decisions); // ECE 0
    const bad = (rep: number, decisions: number) =>
      player('variado', rep, { ngram: mk([0, 0, 0, 0, 0, 0, 0, 0], { confidence: 0.9 }) }, decisions); // ECE 0.9

    it('sem-dados when no player reaches the minimum', () => {
      expect(get(evalSym([bad(0, 199), good(1, 50)]), 'P4').verdict).toBe('sem-dados');
    });

    it('confirmada with a calibrated long player; the short badly calibrated one is ignored', () => {
      const r = get(evalSym([bad(0, 199), good(1, 200)]), 'P4');
      expect(r.verdict).toBe('confirmada');
      expect(r.numbers.players).toBe(1);
      expect(r.numbers.ece).toBeCloseTo(0);
    });

    it('refutada when the long players are badly calibrated', () => {
      const r = get(evalSym([bad(0, 200), bad(1, 300), good(2, 400)]), 'P4');
      expect(r.verdict).toBe('refutada');
      expect(r.numbers.ece).toBeCloseTo(0.9);
    });
  });

  describe('P5 (run 1: lower n-gram confidence than later AND accuracy >= A - P5_RUN1_ACC_SLACK)', () => {
    /** Run 3 is the first run (the first run index need not be 0). */
    function p5(o: { conf1: number; confLater: number; ngramHits: number; aHits: number; n?: number }, rep = 0) {
      const n = o.n ?? 10;
      const ngram = [
        ...acc(n, o.ngramHits, { runIdx: 3, confidence: o.conf1 }),
        ...acc(n, n, { runIdx: 4, confidence: o.confLater, offset: n }),
      ];
      const baselineA = [...acc(n, o.aHits, { runIdx: 3 }), ...acc(n, 0, { runIdx: 4, offset: n })];
      return player('repetitivo', rep, { ngram, baselineA });
    }

    it('confirmada when confidence is lower in run 1 and accuracy matches baseline A', () => {
      const r = get(evalSym([p5({ conf1: 0.1, confLater: 0.5, ngramHits: 5, aHits: 5 })]), 'P5');
      expect(r.verdict).toBe('confirmada');
      expect(r.numbers.confRun1).toBeCloseTo(0.1);
      expect(r.numbers.confLater).toBeCloseTo(0.5);
    });

    it('float noise (~1e-17) between run-1 and later confidence does not count as lower', () => {
      const r = get(evalSym([p5({ conf1: 0.3, confLater: 0.1 + 0.2, ngramHits: 5, aHits: 5 })]), 'P5');
      expect(r.numbers.confDiff).toBeLessThan(0);
      expect(r.numbers.confDiff).toBeGreaterThan(-1e-12);
      expect(r.verdict).toBe('refutada');
    });

    it('refutada when run-1 confidence is not lower', () => {
      expect(get(evalSym([p5({ conf1: 0.6, confLater: 0.5, ngramHits: 5, aHits: 5 })]), 'P5').verdict).toBe(
        'refutada',
      );
    });

    it('refutada when run-1 accuracy is worse than A by more than the slack; exactly the slack passes', () => {
      expect(get(evalSym([p5({ conf1: 0.1, confLater: 0.5, ngramHits: 2, aHits: 5 })]), 'P5').verdict).toBe(
        'refutada',
      );
      expect(
        get(evalSym([p5({ conf1: 0.1, confLater: 0.5, ngramHits: 24, aHits: 25, n: 50 })]), 'P5').verdict,
      ).toBe('confirmada');
    });

    it('sem-dados when no player has steps after run 1', () => {
      const one = player('repetitivo', 0, { ngram: acc(10, 5, { confidence: 0.1 }), baselineA: acc(10, 5) });
      expect(get(evalSym([one]), 'P5').verdict).toBe('sem-dados');
    });
  });

  describe('P6 (descriptive: top-3 in run 1 vs chance 3/90)', () => {
    it('descritiva with numbers.top3Run1 and numbers.chance', () => {
      const ngram = [
        ...mk([0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { runIdx: 0, top3: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0] }),
        ...mk([0, 0], { runIdx: 1, top3: [0, 0], offset: 10 }),
      ];
      const r = get(evalSym([player('variado', 0, { ngram })]), 'P6');
      expect(r.verdict).toBe('descritiva');
      expect(r.numbers.top3Run1).toBeCloseTo(0.4);
      expect(r.numbers.chance).toBeCloseTo(3 / 90);
    });
  });
});

// ------------------------------------------------------------------ response target

function rplayer(
  styleId: StyleId,
  replicate: number,
  scores: Record<string, StepScore[]>,
  decisions?: number,
): PlayerResult {
  const n = (scores.ngramCtx ?? []).length;
  return { target: 'resposta', styleId, replicate, decisions: decisions ?? n, scores };
}

describe('defaultResponseModels', () => {
  it('has the five response models, each building fresh context predictors', () => {
    const m = defaultResponseModels();
    expect(Object.keys(m).sort()).toEqual(['baselineACtx', 'baselineAGlobal', 'baselineB', 'ngramCtx', 'ngramCtxDecay']);
    for (const f of Object.values(m)) expect(f()).not.toBe(f());
  });
});

describe('evaluateHypotheses, target resposta', () => {
  it('ignores results of the other target', () => {
    const sym = player('aleatorio', 0, { ngram: acc(20, 20), baselineA: acc(20, 0) });
    expect(get(evalResp([sym]), 'P3').verdict).toBe('sem-dados');
    const resp = rplayer('aleatorio', 0, { ngramCtx: acc(20, 10), baselineACtx: acc(20, 10) });
    expect(get(evalSym([resp]), 'P3').verdict).toBe('sem-dados');
  });

  describe('P1 needs the margin against A_ctx AND against B', () => {
    const mkP = (s: StyleId, vsA: number, vsB: number) =>
      rplayer(s, 0, {
        ngramCtx: acc(100, 60),
        baselineACtx: acc(100, 60 - vsA),
        baselineAGlobal: acc(100, 40),
        baselineB: acc(100, 60 - vsB),
      });

    it('confirmada when 3 styles beat both by 0.05; numbers carry both diffs and the AGlobal descriptive', () => {
      const r = get(evalResp([mkP('repetitivo', 5, 5), mkP('bloqueador', 10, 8), mkP('evasivo', 6, 9), mkP('paciente', 0, 0)]), 'P1');
      expect(r.verdict).toBe('confirmada');
      expect(r.numbers.stylesPassing).toBe(3);
      expect(r.numbers['diff.repetitivo']).toBeCloseTo(0.05);
      expect(r.numbers['diffB.bloqueador']).toBeCloseTo(0.08);
      expect(r.numbers.diffAGlobal).toBeDefined();
    });

    it('a style with 0.04 against either baseline does not pass', () => {
      const base = [mkP('repetitivo', 5, 5), mkP('bloqueador', 10, 10), mkP('paciente', 0, 0)];
      expect(get(evalResp([...base, mkP('evasivo', 4, 9)]), 'P1').verdict).toBe('refutada');
      expect(get(evalResp([...base, mkP('evasivo', 9, 4)]), 'P1').verdict).toBe('refutada');
      expect(get(evalResp([...base, mkP('evasivo', 5, 5)]), 'P1').verdict).toBe('confirmada');
    });
  });

  it('P3 uses baselineACtx', () => {
    const al = (k: number, rep = 0) =>
      rplayer('aleatorio', rep, { ngramCtx: acc(100, k), baselineACtx: acc(100, 50), baselineAGlobal: acc(100, 0) });
    expect(get(evalResp([al(53)]), 'P3').verdict).toBe('confirmada');
    const bad = get(evalResp([al(60)]), 'P3');
    expect(bad.verdict).toBe('refutada');
    expect(bad.detail).toMatch(/vazamento/);
  });

  describe('P4 only over steps >= 200 of players with >= 250 decisions', () => {
    it('pins the provisional constants', () => {
      expect(P4_MIN_EVAL_STEPS).toBe(50);
      expect(P4_FROM_STEP_RESPONSE).toBe(200);
    });
    // 250 steps: high ECE only before step 200 (confidence .9, always wrong), calibrated after (conf .5, alternate)
    const early = (rep: number, decisions = 250) =>
      rplayer(
        'variado',
        rep,
        {
          ngramCtx: [
            ...mk(Array(200).fill(0), { confidence: 0.9 }),
            ...mk([1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0], {
              confidence: 0.5,
              offset: 200,
            }),
          ],
        },
        decisions,
      );

    it('a player bad only before step 200 counts as calibrated; detail states the cutoff', () => {
      const r = get(evalResp([early(0)]), 'P4');
      expect(r.verdict).toBe('confirmada');
      expect(r.numbers.ece).toBeCloseTo(0);
      expect(r.detail).toMatch(/200/);
    });

    it('sem-dados when nobody reaches 250 decisions', () => {
      expect(get(evalResp([early(0, 249)]), 'P4').verdict).toBe('sem-dados');
    });
  });

  it('P6 reports chance 3/9', () => {
    const ngramCtx = mk([0, 0, 0, 0], { top3: [1, 1, 0, 0] });
    const r = get(evalResp([rplayer('variado', 0, { ngramCtx })]), 'P6');
    expect(r.verdict).toBe('descritiva');
    expect(r.numbers.top3Run1).toBeCloseTo(0.5);
    expect(r.numbers.chance).toBeCloseTo(3 / 9);
  });
});

describe('quartiles (IQR, descriptive)', () => {
  it('uses linear interpolation and handles small inputs', async () => {
    const { quartiles } = await import('./evaluate');
    expect(quartiles([])).toBeNull();
    expect(quartiles([5])).toEqual([5, 5]);
    expect(quartiles([1, 2, 3, 4, 5])).toEqual([2, 4]);
    expect(quartiles([4, 1, 3, 2])).toEqual([1.75, 3.25]);
  });
});
