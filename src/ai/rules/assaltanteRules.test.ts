import { describe, expect, it } from 'vitest';
import { createPrng } from '../../core/prng';
import { ELITE_PATTERN_WEIGHTS } from '../../combat/eliteDefs';
import { ASSALTANTE_RULES, choosePatternRule, type Blackboard } from './assaltanteRules';

const bb = (distanceToPlayer: number, lungeReady = false, patternReady = true, chargeReady = false): Blackboard => ({
  distanceToPlayer,
  state: 'idle',
  lungeReady,
  chargeReady,
  patternReady,
});

/** Ids of the rules whose precondition holds (the eligible patterns, then chase). */
const eligible = (b: Blackboard) => ASSALTANTE_RULES.filter((r) => r.precond(b)).map((r) => r.id);

describe('ASSALTANTE_RULES', () => {
  it('lists the patterns and chase, in that order', () => {
    expect(ASSALTANTE_RULES.map((r) => r.id)).toEqual([
      'assaltante.attack',
      'assaltante.combo',
      'assaltante.slam',
      'assaltante.lunge',
      'assaltante.chase',
    ]);
  });

  it('tags every attack pattern as a dodge opportunity and chase as none', () => {
    for (const r of ASSALTANTE_RULES) {
      expect(r.opportunity_tags).toEqual(r.id === 'assaltante.chase' ? {} : { dodge: 1 });
    }
  });

  it('swing and combo need d <= 60; the slam d <= 60 (melee only); the lunge a ready cooldown and d in [150, 260]', () => {
    expect(eligible(bb(60))).toEqual(['assaltante.attack', 'assaltante.combo', 'assaltante.slam', 'assaltante.chase']);
    expect(eligible(bb(61))).toEqual(['assaltante.chase']);
    expect(eligible(bb(140))).toEqual(['assaltante.chase']);
    expect(eligible(bb(149, true))).toEqual(['assaltante.chase']);
    expect(eligible(bb(150, true))).toEqual(['assaltante.lunge', 'assaltante.chase']);
    expect(eligible(bb(260, true))).toEqual(['assaltante.lunge', 'assaltante.chase']);
    expect(eligible(bb(261, true))).toEqual(['assaltante.chase']);
    expect(eligible(bb(200, false))).toEqual(['assaltante.chase']);
  });

  it('the long charge needs its own ready cooldown and d in (260, 520]', () => {
    expect(eligible(bb(261, false, true, true))).toEqual(['assaltante.lunge', 'assaltante.chase']);
    expect(eligible(bb(520, false, true, true))).toEqual(['assaltante.lunge', 'assaltante.chase']);
    expect(eligible(bb(521, false, true, true))).toEqual(['assaltante.chase']);
    expect(eligible(bb(400, true, true, false))).toEqual(['assaltante.chase']);
    expect(eligible(bb(200, false, true, true))).toEqual(['assaltante.chase']);
    expect(eligible(bb(400, false, false, true))).toEqual(['assaltante.chase']);
  });

  it('nothing but chase while the pause or the opening delay is running', () => {
    for (const d of [30, 100, 200]) expect(eligible(bb(d, true, false))).toEqual(['assaltante.chase']);
  });
});

describe('choosePatternRule', () => {
  it('chases when no pattern is eligible, without consuming the PRNG', () => {
    const prng = createPrng(1);
    const peek = createPrng(1).next();
    expect(choosePatternRule(bb(300, true), prng).id).toBe('assaltante.chase');
    expect(prng.next()).toBe(peek);
  });

  it('a single eligible pattern is always the one chosen', () => {
    const prng = createPrng(9);
    for (let i = 0; i < 50; i++) {
      expect(choosePatternRule(bb(100), prng).id).toBe('assaltante.chase');
      expect(choosePatternRule(bb(200, true), prng).id).toBe('assaltante.lunge');
    }
  });

  it('is deterministic by seed', () => {
    const draw = (seed: number) => {
      const prng = createPrng(seed);
      return Array.from({ length: 200 }, () => choosePatternRule(bb(50), prng).id);
    };
    expect(draw(42)).toEqual(draw(42));
    expect(draw(42)).not.toEqual(draw(43));
  });

  it('pins the literal pattern weights', () => {
    expect(ELITE_PATTERN_WEIGHTS).toEqual({ swing: 4, combo: 2, lunge: 2, slam: 1.5 });
  });

  it('at 50 u the swing, combo and slam follow 4 : 2 : 1.5 over 4000 draws (+-5% absolute, literal shares)', () => {
    const prng = createPrng(2026);
    const counts: Record<string, number> = {};
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const id = choosePatternRule(bb(50), prng).id;
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(Object.keys(counts).sort()).toEqual(['assaltante.attack', 'assaltante.combo', 'assaltante.slam']);
    expect(Math.abs(counts['assaltante.attack'] / N - 0.5333)).toBeLessThan(0.05); // 4 / 7.5
    expect(Math.abs(counts['assaltante.combo'] / N - 0.2667)).toBeLessThan(0.05); // 2 / 7.5
    expect(Math.abs(counts['assaltante.slam'] / N - 0.2)).toBeLessThan(0.05); // 1.5 / 7.5
  });
});

describe('choosePatternRule patternBias (predictive tilt)', () => {
  /** A prng that always rolls `r` (to probe the cumulative weights). */
  const fixed = (r: number) => ({ next: () => r, nextInt: (n: number) => Math.floor(r * n) });
  // reachScale 3: melee ranges 180, so at 160 u swing, combo, slam and the short lunge are all eligible (4+2+1.5+2).
  const all: Blackboard = { ...bb(160, true), reachScale: 3 };

  it('without patternBias the 50-draw sequence and the PRNG consumption are bit-identical', () => {
    for (const b of [bb(50), bb(200, true), all, bb(300, true)]) {
      const a = createPrng(77);
      const u = createPrng(77);
      const e = createPrng(77);
      for (let i = 0; i < 50; i++) {
        const ref = choosePatternRule(b, a).id;
        expect(choosePatternRule(b, u, 1, undefined).id).toBe(ref);
        expect(choosePatternRule(b, e, 1, {}).id).toBe(ref);
      }
      const next = a.next();
      expect(u.next()).toBe(next);
      expect(e.next()).toBe(next);
    }
  });

  it('{ combo: 3 } triples the combo weight in the sum and the roll', () => {
    // base 4 : 2 : 1.5 (total 7.5); tilted 4 : 6 : 1.5 (total 11.5): combo for roll in [4/11.5, 10/11.5)
    expect(choosePatternRule(bb(50), fixed(0.4)).id).toBe('assaltante.attack');
    expect(choosePatternRule(bb(50), fixed(0.4), 1, { combo: 3 }).id).toBe('assaltante.combo');
    expect(choosePatternRule(bb(50), fixed(0.86), 1, { combo: 3 }).id).toBe('assaltante.combo');
    expect(choosePatternRule(bb(50), fixed(0.88), 1, { combo: 3 }).id).toBe('assaltante.slam');
    const prng = createPrng(2026);
    const N = 4000;
    let combos = 0;
    for (let i = 0; i < N; i++) if (choosePatternRule(bb(50), prng, 1, { combo: 3 }).id === 'assaltante.combo') combos++;
    expect(Math.abs(combos / N - 6 / 11.5)).toBeLessThan(0.05);
  });

  it('the bias times the habit lungeWeightMult is capped at 3x the base weight', () => {
    // capped: lunge weight 6 of 13.5, chosen for roll >= 7.5/13.5 = 0.556; uncapped (12) it would start at 0.385
    expect(choosePatternRule(all, fixed(0.45), 2, { lunge: 3 }).id).toBe('assaltante.slam');
    expect(choosePatternRule(all, fixed(0.56), 2, { lunge: 3 }).id).toBe('assaltante.lunge');
    expect(choosePatternRule(all, fixed(0.45), 1, { lunge: 3 }).id).toBe('assaltante.slam');
    // below the cap the product applies: 2 x 1.25 = 2.5x (weight 5 of 12.5), lunge from 0.6
    expect(choosePatternRule(all, fixed(0.59), 2, { lunge: 1.25 }).id).toBe('assaltante.slam');
    expect(choosePatternRule(all, fixed(0.61), 2, { lunge: 1.25 }).id).toBe('assaltante.lunge');
    // a bias on another pattern leaves the habit multiplier exactly as before
    expect(choosePatternRule(all, fixed(0.45), 2, { combo: 1 }).id).toBe(choosePatternRule(all, fixed(0.45), 2).id);
  });
});
