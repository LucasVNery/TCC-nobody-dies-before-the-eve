import { describe, it, expect } from 'vitest';
import { createPrng } from '../../core/prng';
import type { ProfileReading, ReadingStatus } from '../../profile/profileReading';
import { PROFILE_SKILLS } from '../../profile/profileView';
import type { StyleId } from '../v0/styles';
import type { WindowValue } from '../v0/windowValues';
import { DEFAULT_V02, type NoiseLevel, type V02Config } from './config';
import { checkRecords, evaluateV02, pairByPlayer } from './evaluate';
import type { V02Result } from './hypotheses';
import type { PlayerRecord } from './playerRecord';

// ---------------------------------------------------------------- fixtures (hand-built, the game never runs)

type Dom = number | null;

function reading(skill: string, domain: Dom, status?: ReadingStatus, confidence = 0.9, exposure = 20): ProfileReading {
  return { skill, clock: 'trait', domain, confidence, exposure, status: status ?? (domain === null ? 'insufficient' : 'defined') };
}

/** Six readings (PROFILE_SKILLS order) from six domains; status per index optional. */
function profile(domains: readonly Dom[], statuses: readonly (ReadingStatus | undefined)[] = []): ProfileReading[] {
  return PROFILE_SKILLS.map((skill, i) => reading(skill, i < domains.length ? domains[i] : 0.5, statuses[i]));
}

function rec(
  styleId: StyleId,
  replicate: number,
  noise: NoiseLevel,
  at: (k: number) => ProfileReading[],
  runs: number,
  runWindows: WindowValue[] = [],
): PlayerRecord {
  return {
    styleId,
    replicate,
    noise,
    runsOfEvidence: runs,
    readings: Array.from({ length: runs }, (_, i) => at(i + 1)),
    runWindows,
  };
}

function cfgFor(styles: readonly StyleId[], players = 10, runs = 30): V02Config {
  return { ...DEFAULT_V02, seed: 4242, styles, playersPerStyle: players, runsPerPlayer: runs };
}

/** players x styles records, normal noise; `at(style, replicate, k)` gives the reading after k runs. */
function cohort(
  cfg: V02Config,
  at: (s: StyleId, r: number, k: number) => ProfileReading[],
  noise: NoiseLevel = 'normal',
  windows: (s: StyleId, r: number) => WindowValue[] = () => [],
): PlayerRecord[] {
  const out: PlayerRecord[] = [];
  for (const s of cfg.styles) {
    for (let r = 0; r < cfg.playersPerStyle; r++) out.push(rec(s, r, noise, (k) => at(s, r, k), cfg.runsPerPlayer, windows(s, r)));
  }
  return out;
}

const rng = (): (() => number) => {
  const p = createPrng(4242);
  return () => p.next();
};

const byId = (results: readonly V02Result[], id: string): V02Result => {
  const r = results.find((x) => x.id === id);
  if (!r) throw new Error(`no ${id}`);
  return r;
};

function win(runIdx: number, skill: string, domain: Dom, sampleSize = 10): WindowValue {
  return { runIdx, roomIdx: null, skill, domain, confidence: 0.9, sampleSize };
}

const TWO: readonly StyleId[] = ['agressivo', 'evasivo'];
const TRIO: readonly StyleId[] = ['paciente', 'bloqueador', 'evasivo'];

// separable on dimension 1 (0.1 vs 0.9), everything else equal
const SEP = (s: StyleId): ProfileReading[] => profile([s === 'agressivo' ? 0.1 : 0.9, 0.5, 0.5, 0.5, 0.5, 0.5]);
const SAME = (): ProfileReading[] => profile([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);

// ---------------------------------------------------------------- tests

describe('evaluateV02: V1 and V2 (style recovery, status)', () => {
  it('(a) two perfectly separable styles -> V1 accuracy 1, confirmada', () => {
    const cfg = cfgFor(TWO);
    const { results, tables } = evaluateV02(cohort(cfg, (s) => SEP(s)), cfg, rng());
    const v1 = byId(results, 'V1');
    expect(v1.value).toBe(1);
    expect(v1.verdict).toBe('confirmada');
    expect(tables.confusion).toEqual([
      [10, 0],
      [0, 10],
    ]);
  });

  it('(b) indistinguishable styles -> V1 refutada at chance, confused pair listed', () => {
    const cfg = cfgFor(TWO);
    const v1 = byId(evaluateV02(cohort(cfg, SAME), cfg, rng()).results, 'V1');
    expect(v1.value).toBeCloseTo(0.5, 12);
    expect(v1.verdict).toBe('refutada');
    expect(v1.detail).toContain('evasivo→agressivo');
  });

  it('(d) status that carries the style -> V2 lo > 0 reported; useless status -> hi >= 0 -> confirmada', () => {
    const cfg = cfgFor(TWO);
    // dimension 1 undefined for both: absent for agressivo, insufficient for evasivo (d = 0 for both)
    const helping = cohort(cfg, (s) => profile([null, 0.5, 0.5, 0.5, 0.5, 0.5], [s === 'agressivo' ? 'absent' : 'insufficient']));
    const v2 = byId(evaluateV02(helping, cfg, rng()).results, 'V2');
    expect(v2.value).toBeCloseTo(0.5, 12);
    expect(v2.lo).toBeGreaterThan(0);
    expect(v2.verdict).toBe('confirmada');
    expect(v2.detail).toContain('lo > 0');

    const useless = byId(evaluateV02(cohort(cfg, (s) => SEP(s)), cfg, rng()).results, 'V2');
    expect(useless.value).toBe(0);
    expect(useless.hi).toBeGreaterThanOrEqual(0);
    expect(useless.verdict).toBe('confirmada');
    expect(useless.detail).not.toContain('lo > 0');
  });

  it('(k) fewer than 10 players per style -> V1, V2, V5, V9 indefinida, never an exception', () => {
    const cfg = cfgFor(['paciente', 'bloqueador', 'evasivo'], 5);
    const { results } = evaluateV02(cohort(cfg, (s) => SEP(s)), cfg, rng());
    for (const id of ['V1', 'V2', 'V5', 'V9']) expect(byId(results, id).verdict).toBe('indefinida');
    expect(byId(results, 'V1').detail).toContain('< 10');
    expect(results.map((r) => r.id)).toEqual(['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9']);
  });

  it('(m1) a style with replicates of one parity only (empty training side) -> indefinida, no fake accuracy', () => {
    const cfg = cfgFor(TWO, 20);
    const recs = cohort(cfg, (s) => SEP(s)).filter((r) => !(r.styleId === 'evasivo' && r.replicate % 2 === 1));
    const v1 = byId(evaluateV02(recs, cfg, rng()).results, 'V1');
    expect(v1.verdict).toBe('indefinida');
    expect(v1.value).toBeNull();
    expect(v1.detail).toContain('paridade');
  });

  it('(m3) a player with fewer evidence runs than runsPerPlayer is excluded from V1 and counted, never indexed', () => {
    const cfg = cfgFor(TWO, 11);
    const recs = cohort(cfg, (s) => SEP(s));
    const short = recs.findIndex((r) => r.styleId === 'evasivo' && r.replicate === 10);
    recs[short] = { ...recs[short], runsOfEvidence: 29, readings: recs[short].readings.slice(0, 29) };
    const { results, tables } = evaluateV02(recs, cfg, rng());
    const v1 = byId(results, 'V1');
    expect(v1.verdict).toBe('confirmada');
    expect(v1.detail).toContain('1 jogador(es) excluído(s)');
    expect(tables.excluded).toContainEqual({ noise: 'normal', styleId: 'evasivo', players: 11, short: 1 });
    expect(tables.excluded).toContainEqual({ noise: 'normal', styleId: 'agressivo', players: 11, short: 0 });
  });

  it('is deterministic for the same input and rng seed', () => {
    const cfg = cfgFor(TWO);
    const recs = cohort(cfg, (s, r) => profile([s === 'agressivo' ? 0.1 + r * 0.03 : 0.4 + r * 0.03, r * 0.1]));
    expect(evaluateV02(recs, cfg, rng())).toEqual(evaluateV02(recs, cfg, rng()));
  });
});

describe('evaluateV02: V9 (paciente, bloqueador, evasivo by pair)', () => {
  it('(c) one identical pair -> refutada, the detail names the failed pair', () => {
    const cfg = cfgFor(TRIO);
    const at = (s: StyleId): ProfileReading[] => profile([s === 'evasivo' ? 0.9 : 0.1]);
    const { results, tables } = evaluateV02(cohort(cfg, at), cfg, rng());
    const v9 = byId(results, 'V9');
    expect(v9.verdict).toBe('refutada');
    expect(v9.detail).toContain('paciente×bloqueador');
    expect(v9.detail).not.toContain('paciente×evasivo 0,5');
    expect(v9.value).toBeCloseTo(0.5, 12);
    expect(tables.pairs.map((p) => [p.a, p.b, p.accuracy])).toEqual([
      ['paciente', 'bloqueador', 0.5],
      ['paciente', 'evasivo', 1],
      ['bloqueador', 'evasivo', 1],
    ]);
  });

  it('three separable styles -> confirmada; k = 10 and exposure variants reported', () => {
    const cfg = cfgFor(TRIO);
    const at = (s: StyleId): ProfileReading[] => profile([TRIO.indexOf(s) * 0.4]);
    const { results, tables } = evaluateV02(cohort(cfg, at), cfg, rng());
    expect(byId(results, 'V9').verdict).toBe('confirmada');
    expect(tables.pairs.every((p) => p.accuracyK10 === 1 && p.accuracyExposure === 1)).toBe(true);
  });

  it('V9 is indefinida when a style of the trio is not in the run', () => {
    const cfg = cfgFor(TWO);
    expect(byId(evaluateV02(cohort(cfg, (s) => SEP(s)), cfg, rng()).results, 'V9').verdict).toBe('indefinida');
  });
});

describe('evaluateV02: V3 (independence of the dimensions)', () => {
  it('(e) two identical dimensions -> |rho| = 1 -> refutada naming the pair', () => {
    const cfg = cfgFor(TWO, 2);
    const windows = (s: StyleId, r: number): WindowValue[] => {
      const out: WindowValue[] = [];
      for (let run = 0; run < 10; run++) {
        const v = ((run * 7 + r * 3 + (s === 'evasivo' ? 1 : 0)) % 11) / 11;
        out.push(win(run, 'weapon_repertoire', v), win(run, 'action_repertoire', v), win(run, 'punish', null));
      }
      return out;
    };
    const { results, tables } = evaluateV02(cohort(cfg, SAME, 'normal', windows), cfg, rng());
    const v3 = byId(results, 'V3');
    expect(v3.verdict).toBe('refutada');
    expect(v3.value).toBeCloseTo(1, 12);
    expect(v3.detail).toContain('weapon_repertoire×action_repertoire');
    expect(tables.correlations).toHaveLength(15);
    const pair = tables.correlations.find((c) => c.a === 'weapon_repertoire' && c.b === 'action_repertoire');
    expect(pair?.n).toBe(40);
    expect(pair?.withinStyleMean).toBeCloseTo(1, 12);
  });

  it('no run windows -> indefinida', () => {
    const cfg = cfgFor(TWO);
    expect(byId(evaluateV02(cohort(cfg, SAME), cfg, rng()).results, 'V3').verdict).toBe('indefinida');
  });
});

describe('evaluateV02: V4 (convergence)', () => {
  // domain far from the final before run 6, at the final from run 6 on, confidence high
  const conv6 = (k: number): Dom => (k < 6 ? 0 : 0.5);

  it('(f) every dimension converging at run 6 -> confirmada', () => {
    const cfg = cfgFor(TWO);
    const at = (_s: StyleId, _r: number, k: number): ProfileReading[] => profile(Array(6).fill(conv6(k)));
    const { results, tables } = evaluateV02(cohort(cfg, at), cfg, rng());
    const v4 = byId(results, 'V4');
    expect(v4.verdict).toBe('confirmada');
    expect(v4.value).toBe(6);
    const overall = tables.convergence.filter((c) => c.styleId === null);
    expect(overall).toHaveLength(6);
    expect(overall.every((c) => c.median === 6 && c.players === 20 && c.never === 0)).toBe(true);
  });

  it('(f) a dimension that never converges -> refutada and listed', () => {
    const cfg = cfgFor(TWO);
    const at = (_s: StyleId, _r: number, k: number): ProfileReading[] =>
      profile([conv6(k), conv6(k), conv6(k), conv6(k), k % 2 === 0 ? 0.9 : 0.1, conv6(k)]);
    const v4 = byId(evaluateV02(cohort(cfg, at), cfg, rng()).results, 'V4');
    expect(v4.verdict).toBe('refutada');
    expect(v4.value).toBe(31);
    const failing = v4.detail.split('dentro do critério')[0];
    expect(failing).toContain('distance');
    expect(failing).not.toContain('punish');
  });

  it('(f) a dimension with fewer than 10 players with a defined final domain is skipped and said', () => {
    const cfg = cfgFor(TWO);
    // patience ends undefined except for 4 players
    const at = (s: StyleId, r: number, k: number): ProfileReading[] =>
      profile([conv6(k), conv6(k), conv6(k), conv6(k), conv6(k), s === 'agressivo' && r < 4 ? conv6(k) : null]);
    const v4 = byId(evaluateV02(cohort(cfg, at), cfg, rng()).results, 'V4');
    expect(v4.verdict).toBe('confirmada');
    expect(v4.detail).toContain('patience');
    expect(v4.detail).toContain('4 < 10');
  });

  it('never converging is never a pass even when runsPerPlayer + 1 <= 20 (short runs)', () => {
    const cfg = cfgFor(TWO, 10, 12);
    const at = (_s: StyleId, _r: number, k: number): ProfileReading[] => profile(Array(6).fill(k % 2 === 0 ? 0.9 : 0.1));
    const v4 = byId(evaluateV02(cohort(cfg, at), cfg, rng()).results, 'V4');
    expect(v4.verdict).toBe('refutada');
  });
});

describe('evaluateV02: V5 (early recovery)', () => {
  it('(g) curve by k; separation from run 10 on -> accuracy 1 at k = 10 -> confirmada', () => {
    const cfg = cfgFor(TWO);
    const at = (s: StyleId, _r: number, k: number): ProfileReading[] => (k >= 10 ? SEP(s) : SAME());
    const { results, tables } = evaluateV02(cohort(cfg, at), cfg, rng());
    expect(tables.earlyCurve.map((p) => [p.k, p.players, p.accuracy])).toEqual([
      [1, 20, 0.5],
      [3, 20, 0.5],
      [5, 20, 0.5],
      [10, 20, 1],
    ]);
    const v5 = byId(results, 'V5');
    expect(v5.value).toBe(1);
    expect(v5.verdict).toBe('confirmada');
  });

  it('(g) separation only from run 11 -> refutada at k = 10', () => {
    const cfg = cfgFor(TWO);
    const at = (s: StyleId, _r: number, k: number): ProfileReading[] => (k >= 11 ? SEP(s) : SAME());
    const v5 = byId(evaluateV02(cohort(cfg, at), cfg, rng()).results, 'V5');
    expect(v5.value).toBeCloseTo(0.5, 12);
    expect(v5.verdict).toBe('refutada');
  });

  it('runsPerPlayer < 10 -> V5 indefinida (k = 10 not available)', () => {
    const cfg = cfgFor(TWO, 10, 5);
    const { results, tables } = evaluateV02(cohort(cfg, (s) => SEP(s)), cfg, rng());
    expect(byId(results, 'V5').verdict).toBe('indefinida');
    expect(tables.earlyCurve.map((p) => p.k)).toEqual([1, 3, 5]);
  });
});

describe('evaluateV02: V6 (double noise)', () => {
  const cfg = cfgFor(TWO);
  const normal = cohort(cfg, (s) => SEP(s));

  it('(h) trained on normal players, tested on double-noise ones with the same profile -> drop 0 -> confirmada', () => {
    const v6 = byId(evaluateV02([...normal, ...cohort(cfg, (s) => SEP(s), 'double')], cfg, rng()).results, 'V6');
    expect(v6.value).toBe(0);
    expect(v6.verdict).toBe('confirmada');
  });

  it('(h) a drop above 0.15 -> refutada', () => {
    const swapped = cohort(cfg, (s) => SEP(s === 'agressivo' ? 'evasivo' : 'agressivo'), 'double');
    const v6 = byId(evaluateV02([...normal, ...swapped], cfg, rng()).results, 'V6');
    expect(v6.value).toBe(1);
    expect(v6.verdict).toBe('refutada');
  });

  it('(h) no double-noise players -> indefinida', () => {
    expect(byId(evaluateV02(normal, cfg, rng()).results, 'V6').verdict).toBe('indefinida');
  });

  it('(m4) double-noise players never enter the V1 cross-fit', () => {
    const garbage = cohort(cfg, (s, r) => profile([r % 2 === 0 ? 0.9 : 0.1, s === 'agressivo' ? 1 : 0]), 'double');
    const alone = evaluateV02(normal, cfg, rng()).results;
    const mixed = evaluateV02([...normal, ...garbage], cfg, rng()).results;
    expect(byId(mixed, 'V1')).toEqual(byId(alone, 'V1'));
  });

  it('(m4) the V6 bootstrap is paired by (styleId, replicate), whatever the record order', () => {
    // half of the double-noise players are swapped: drop 0.5 with a non-degenerate interval
    const partial = cohort(cfg, (s, r) => SEP(r < 5 ? s : s === 'agressivo' ? 'evasivo' : 'agressivo'), 'double');
    const ordered = [...normal, ...partial];
    const reversed = [...ordered].reverse();
    const a = byId(evaluateV02(ordered, cfg, rng()).results, 'V6');
    const b = byId(evaluateV02(reversed, cfg, rng()).results, 'V6');
    expect(a.value).toBeCloseTo(0.5, 12);
    expect(b).toEqual(a);
  });
});

describe('pairByPlayer', () => {
  it('pairs by (styleId, replicate) regardless of order and drops unmatched players', () => {
    const v1 = [
      { truth: 'evasivo' as StyleId, predicted: 'evasivo' as StyleId, replicate: 1 },
      { truth: 'agressivo' as StyleId, predicted: 'evasivo' as StyleId, replicate: 0 },
      { truth: 'agressivo' as StyleId, predicted: 'agressivo' as StyleId, replicate: 2 },
    ];
    const noisy = [
      { styleId: 'agressivo' as StyleId, replicate: 0, a: 'agressivo' as StyleId, b: 'evasivo' as StyleId },
      { styleId: 'evasivo' as StyleId, replicate: 1, a: 'agressivo' as StyleId, b: 'agressivo' as StyleId },
      { styleId: 'evasivo' as StyleId, replicate: 7, a: 'evasivo' as StyleId, b: 'evasivo' as StyleId },
    ];
    const pairs = pairByPlayer(v1, noisy);
    expect(pairs.map((p) => [p.styleId, p.replicate, p.v1.predicted, p.a.predicted, p.b.predicted])).toEqual([
      ['agressivo', 0, 'evasivo', 'agressivo', 'evasivo'],
      ['evasivo', 1, 'evasivo', 'agressivo', 'agressivo'],
    ]);
    expect(pairs.every((p) => p.v1.truth === p.styleId && p.a.truth === p.styleId && p.b.truth === p.styleId)).toBe(true);
  });
});

describe('evaluateV02: V7 (exposure, bloqueador vs evasivo in punish)', () => {
  const cfg = cfgFor(['bloqueador', 'evasivo'], 2);
  const windows = (high: number, low: number) => (s: StyleId, r: number): WindowValue[] =>
    Array.from({ length: 6 }, (_, run) => win(run, 'punish', 0.5, (s === 'bloqueador' ? high : low) + run + r));

  it('(i) bloqueador with clearly more valid windows per run -> delta >= 0.33 with lo > 0 -> confirmada', () => {
    const v7 = byId(evaluateV02(cohort(cfg, SAME, 'normal', windows(30, 1)), cfg, rng()).results, 'V7');
    expect(v7.value).toBe(1);
    expect(v7.lo).toBeGreaterThan(0);
    expect(v7.verdict).toBe('confirmada');
  });

  it('(i) equal exposure -> refutada', () => {
    const v7 = byId(evaluateV02(cohort(cfg, SAME, 'normal', windows(5, 5)), cfg, rng()).results, 'V7');
    expect(v7.value).toBe(0);
    expect(v7.verdict).toBe('refutada');
  });

  it('fewer than 10 run windows on a side -> indefinida', () => {
    const one = cfgFor(['bloqueador', 'evasivo'], 1);
    expect(byId(evaluateV02(cohort(one, SAME, 'normal', windows(30, 1)), one, rng()).results, 'V7').verdict).toBe('indefinida');
  });
});

describe('evaluateV02: V8 (live vs offline rule)', () => {
  it('(j) offline-defined windows with sampleSize 7 count as disagreement', () => {
    const cfg = cfgFor(TWO, 1);
    const windows = (): WindowValue[] => {
      const out: WindowValue[] = [];
      for (let run = 0; run < 10; run++) {
        out.push(win(run, 'weapon_repertoire', 0.5, run < 5 ? 7 : 9)); // 5 disagree
        out.push(win(run, 'action_repertoire', 0.5, 12));
        out.push(win(run, 'defensive_repertoire', null, 3)); // offline undefined: not counted
        out.push(win(run, 'punish', 0.5, 2)); // not an entropy dimension
      }
      return out;
    };
    const { results, tables } = evaluateV02(cohort(cfg, SAME, 'normal', windows), cfg, rng());
    const v8 = byId(results, 'V8');
    // 2 players x (10 weapon + 10 action) = 40 offline-defined; 10 disagree
    expect(v8.value).toBeCloseTo(30 / 40, 12);
    expect(v8.verdict).toBe('refutada');
    expect(v8.detail).toContain('10 discordância(s)');
    expect(tables.live).toEqual([
      { skill: 'weapon_repertoire', offlineDefined: 20, liveDefined: 10 },
      { skill: 'action_repertoire', offlineDefined: 20, liveDefined: 20 },
      { skill: 'defensive_repertoire', offlineDefined: 0, liveDefined: 0 },
    ]);
  });

  it('all offline-defined windows with sampleSize >= 8 -> confirmada; none -> indefinida', () => {
    const cfg = cfgFor(TWO, 1);
    const ok = (): WindowValue[] => Array.from({ length: 10 }, (_, run) => win(run, 'action_repertoire', 0.4, 8));
    expect(byId(evaluateV02(cohort(cfg, SAME, 'normal', ok), cfg, rng()).results, 'V8').verdict).toBe('confirmada');
    expect(byId(evaluateV02(cohort(cfg, SAME), cfg, rng()).results, 'V8').verdict).toBe('indefinida');
  });
});

describe('checkRecords', () => {
  const cfg = cfgFor(TWO, 1, 3);
  it('a short player is a warning, not a failure; NaN and inconsistent lengths are failures', () => {
    const good = rec('agressivo', 0, 'normal', () => SAME(), 3);
    const short = { ...rec('evasivo', 0, 'normal', () => SAME(), 2) };
    const nan = rec('evasivo', 0, 'double', () => profile([Number.NaN]), 3);
    const bad = { ...rec('agressivo', 0, 'double', () => SAME(), 3), runsOfEvidence: 5 };
    const r = checkRecords([good, short, nan, bad], cfg);
    expect(r.short).toEqual(['evasivo #0 (normal): 2 de 3 runs com evidência']);
    expect(r.failures).toHaveLength(2);
    expect(r.failures.join(' ')).toContain('NaN');
    expect(r.failures.join(' ')).toContain('agressivo #0 (double)');
    expect(checkRecords([good], cfg)).toEqual({ failures: [], short: [] });
  });
});
