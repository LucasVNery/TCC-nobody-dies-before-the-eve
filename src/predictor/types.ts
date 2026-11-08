// src/predictor/types.ts
// Predictor contract shared by baselines, n-gram and the prequential evaluator. Pure.

import { ALPHABET } from './symbols';

/** One key per alphabet symbol, sums to 1, every entry > 0. */
export type Distribution = Readonly<Record<string, number>>;

export interface Predictor {
  /** Resets only the run context, not the learned counts. */
  startRun(): void;
  predict(): Distribution;
  observe(symbol: string): void;
}

export type PredictorFactory = () => Predictor;

function rank(d: Distribution): string[] {
  const order = new Map<string, number>();
  ALPHABET.forEach((s, i) => order.set(s, i));
  return Object.keys(d).sort((x, y) => {
    const dp = (d[y] ?? 0) - (d[x] ?? 0);
    if (dp !== 0) return dp;
    return (order.get(x) ?? Infinity) - (order.get(y) ?? Infinity);
  });
}

/** Most probable symbol; ties resolved by ALPHABET order. */
export function top1(d: Distribution): { symbol: string; p: number } {
  const symbol = rank(d)[0]!;
  return { symbol, p: d[symbol]! };
}

/** The k most probable symbols; ties resolved by ALPHABET order. */
export function topK(d: Distribution, k: number): string[] {
  return rank(d).slice(0, k);
}
