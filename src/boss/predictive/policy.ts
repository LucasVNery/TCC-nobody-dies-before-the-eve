// Predictive boss decision policy: act, stay quiet, or err on purpose.
// Pure; the PRNG is consumed only when the policy acts.
import type { Prng } from '../../core/prng';
import { RESPONSE_CLASSES, type ResponseClass } from '../../predictor/response';
import { epsilon, tau } from './curves';

export type Counter = 'chain' | 'shadow' | 'tilt' | 'hold';

export const COUNTERS_BY_CLASS: Readonly<Record<ResponseClass, readonly Counter[]>> = {
  dodge: ['chain', 'tilt'],
  retreat: ['shadow', 'tilt'],
  block: ['hold', 'tilt'],
  parry: ['hold', 'tilt'],
  light: ['tilt'],
  heavy: ['tilt'],
  charged: ['tilt'],
  throw: ['tilt'],
  utility: ['tilt'],
};

export interface PolicyDecision {
  acted: boolean;
  deliberateError: boolean;
  usedClass: ResponseClass | null;
  counters: readonly Counter[];
}

export function decide(args: {
  top1: ResponseClass;
  p1: number;
  w: number;
  prng: Prng;
}): PolicyDecision {
  const { top1, p1, w, prng } = args;
  if (Number.isNaN(p1) || p1 < tau(w)) {
    return { acted: false, deliberateError: false, usedClass: null, counters: [] };
  }
  let usedClass: ResponseClass = top1;
  let deliberateError = false;
  if (prng.next() < epsilon(w)) {
    const others = RESPONSE_CLASSES.filter((c) => c !== top1);
    usedClass = others[Math.min(others.length - 1, Math.floor(prng.next() * others.length))];
    deliberateError = true;
  }
  return { acted: true, deliberateError, usedClass, counters: COUNTERS_BY_CLASS[usedClass] };
}
