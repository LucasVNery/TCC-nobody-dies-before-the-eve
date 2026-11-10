// src/ai/rules/assaltanteRules.ts
import type { EnemyState } from '../../combat/types';
import { LUNGE, LONG_LUNGE } from '../../combat/movementDefs';
import { ELITE, ELITE_PATTERN_WEIGHTS, type AttackKind } from '../../combat/eliteDefs';
import type { Prng } from '../../core/prng';

export const ATTACK_RANGE = 60;

/** Ceiling of a biased pattern weight (habit multiplier x predictive tilt), as a multiple of its base weight. */
export const PATTERN_BIAS_CAP = 3;

export interface Blackboard {
  distanceToPlayer: number;
  state: EnemyState;
  lungeReady: boolean;
  /** Long-charge cooldown is over (separate from the short lunge's). */
  chargeReady: boolean;
  /** Mandatory pause since the last pattern is over and the first-attack delay since birth has passed. */
  patternReady: boolean;
  /**
   * Boss body scale: the melee decision ranges (ATTACK_RANGE, ELITE.slamMaxDistance) grow with the strike reach.
   * Absent = 1 (the plain elite). The lunge distances are not scaled.
   */
  reachScale?: number;
}

/** Melee decision range for the blackboard's body: `base` × reachScale (exactly `base` without one). */
const meleeRange = (bb: Blackboard, base: number): number => (bb.reachScale === undefined ? base : base * bb.reachScale);

export interface Rule {
  id: string;
  archetype: 'assaltante';
  opportunity_tags: Partial<Record<'dodge' | 'punish', number>>;
  precond: (bb: Blackboard) => boolean;
  /** Set on the attack patterns: those compete in the weighted draw. Absent on chase. */
  pattern?: AttackKind;
}

export const ASSALTANTE_RULES: Rule[] = [
  {
    id: 'assaltante.attack',
    archetype: 'assaltante',
    opportunity_tags: { dodge: 1 },
    pattern: 'swing',
    precond: (bb) => bb.patternReady && bb.distanceToPlayer <= meleeRange(bb, ATTACK_RANGE),
  },
  {
    id: 'assaltante.combo',
    archetype: 'assaltante',
    opportunity_tags: { dodge: 1 },
    pattern: 'combo',
    precond: (bb) => bb.patternReady && bb.distanceToPlayer <= meleeRange(bb, ATTACK_RANGE),
  },
  {
    id: 'assaltante.slam',
    archetype: 'assaltante',
    opportunity_tags: { dodge: 1 },
    pattern: 'slam',
    precond: (bb) => bb.patternReady && bb.distanceToPlayer <= meleeRange(bb, ELITE.slamMaxDistance),
  },
  {
    id: 'assaltante.lunge',
    archetype: 'assaltante',
    opportunity_tags: { dodge: 1 },
    pattern: 'lunge',
    precond: (bb) =>
      bb.patternReady &&
      ((bb.lungeReady && bb.distanceToPlayer >= LUNGE.minDistance && bb.distanceToPlayer <= LUNGE.maxDistance) ||
        (bb.chargeReady &&
          bb.distanceToPlayer > LUNGE.maxDistance &&
          bb.distanceToPlayer <= LONG_LUNGE.maxDistance)),
  },
  {
    id: 'assaltante.chase',
    archetype: 'assaltante',
    opportunity_tags: {},
    precond: () => true,
  },
];

/**
 * Weighted draw among the attack rules whose precondition holds; chase when none is eligible.
 * The PRNG is consumed only when at least one pattern is eligible (one draw, whatever the multiplier).
 * `lungeWeightMult` scales the lunge's weight inside the sum and the roll only; omitted (or 1) it is the 0.0.7 draw.
 * `patternBias` (predictive tilt) multiplies the weight of the patterns it names, after the habit multiplier, with
 * the product capped at PATTERN_BIAS_CAP x the base weight. Patterns it does not name keep the weight above; absent,
 * the draw and the PRNG consumption are exactly the ones without it.
 */
export function choosePatternRule(
  bb: Blackboard,
  prng: Prng,
  lungeWeightMult = 1,
  patternBias?: Partial<Record<AttackKind, number>>,
): Rule {
  const eligible = ASSALTANTE_RULES.filter((r) => r.pattern !== undefined && r.precond(bb));
  if (eligible.length === 0) return ASSALTANTE_RULES.find((r) => r.id === 'assaltante.chase')!;
  // At mult 1 the weight is the shared constant itself (no arithmetic), so the default draw stays bit-identical.
  const habitWeight = (r: Rule): number =>
    r.pattern === 'lunge' && lungeWeightMult !== 1
      ? ELITE_PATTERN_WEIGHTS.lunge * lungeWeightMult
      : ELITE_PATTERN_WEIGHTS[r.pattern!];
  const weight = (r: Rule): number => {
    const bias = patternBias?.[r.pattern!];
    if (bias === undefined) return habitWeight(r);
    const habitMult = r.pattern === 'lunge' ? lungeWeightMult : 1;
    return ELITE_PATTERN_WEIGHTS[r.pattern!] * Math.min(PATTERN_BIAS_CAP, habitMult * bias);
  };
  const total = eligible.reduce((sum, r) => sum + weight(r), 0);
  let roll = prng.next() * total;
  for (const r of eligible) {
    roll -= weight(r);
    if (roll < 0) return r;
  }
  return eligible[eligible.length - 1];
}
