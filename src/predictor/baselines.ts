// src/predictor/baselines.ts
// Baseline A (most frequent) and B (repeat last). Smoothed with the uniform so every p > 0. Pure.

import { ALPHABET } from './symbols';
import type { Distribution, Predictor } from './types';

export const BASELINE_SMOOTHING = 0.05;

function mix(alphabet: readonly string[], point: (s: string) => number): Distribution {
  const u = 1 / alphabet.length;
  const out: Record<string, number> = {};
  for (const s of alphabet) out[s] = (1 - BASELINE_SMOOTHING) * point(s) + BASELINE_SMOOTHING * u;
  return out;
}

function uniform(alphabet: readonly string[]): Distribution {
  const out: Record<string, number> = {};
  for (const s of alphabet) out[s] = 1 / alphabet.length;
  return out;
}

/** Baseline A: relative frequency of everything observed so far (counts persist across runs). */
export function createMostFrequent(alphabet: readonly string[] = ALPHABET): Predictor {
  const known = new Set(alphabet);
  const counts = new Map<string, number>();
  let total = 0;
  return {
    startRun() {},
    predict() {
      if (total === 0) return uniform(alphabet);
      return mix(alphabet, (s) => (counts.get(s) ?? 0) / total);
    },
    observe(symbol) {
      if (!known.has(symbol)) return;
      counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
      total++;
    },
  };
}

/** Baseline B: predicts the last observed symbol; uniform at the start of each run. */
export function createRepeatLast(alphabet: readonly string[] = ALPHABET): Predictor {
  const known = new Set(alphabet);
  let last: string | undefined;
  return {
    startRun() {
      last = undefined;
    },
    predict() {
      if (last === undefined) return uniform(alphabet);
      const l = last;
      return mix(alphabet, (s) => (s === l ? 1 : 0));
    },
    observe(symbol) {
      if (!known.has(symbol)) return;
      last = symbol;
    },
  };
}
