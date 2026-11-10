// Predictive boss (6a): the advice the orchestrator hands to the boss controller, and the tilt (C) weight bias.
// Pure; the controller applies the advice it currently holds (the orchestrator owns its validity and clears it).
import type { AttackKind } from '../../combat/eliteDefs';
import type { ResponseClass } from '../../predictor/response';
import { PREDICTIVE } from './curves';
import type { Counter } from './policy';

export interface BossAdvice {
  /** Counter-measures in force (from COUNTERS_BY_CLASS of `usedClass`). */
  counters: readonly Counter[];
  /** Class the counters answer (the predicted one, or another on a deliberate error); null = none. */
  usedClass: ResponseClass | null;
  /** Shadow (A) lead, 0..1: fraction of the player's displacement over the time-to-reach added to the chase target. */
  lead: number;
  /** Tilt (C) multiplier on the weight of the punishing pattern(s); the final weight stays <= PATTERN_BIAS_CAP x the base. */
  weightMult: number;
  /** Guard hold (D) cap in ms; the controller never holds longer than HOLD_CAP_MS whatever this says. */
  holdMaxMs: number;
}

/** Hard ceiling of the guard hold (holdMaxMs(1)): 800 ms. */
export const HOLD_CAP_MS = PREDICTIVE.holdBaseMs + PREDICTIVE.holdSlopeMs;

/**
 * Weight bias for choosePatternRule under the tilt counter: the patterns that punish `usedClass` get `weightMult`.
 * Empty unless `counters` contains 'tilt', a class is given and the multiplier is a finite number >= 1.
 */
export function patternBiasFor(
  usedClass: ResponseClass | null,
  counters: readonly Counter[],
  weightMult: number,
): Partial<Record<AttackKind, number>> {
  if (usedClass === null || !counters.includes('tilt')) return {};
  if (!Number.isFinite(weightMult) || weightMult < 1) return {};
  switch (usedClass) {
    case 'dodge':
      return { combo: weightMult }; // covers the exit of the dodge
    case 'retreat':
      return { lunge: weightMult };
    case 'block':
    case 'parry':
      return { slam: weightMult };
    default:
      // light, heavy, charged, throw, utility: punish whoever closes in to attack
      return { slam: weightMult, lunge: weightMult };
  }
}
