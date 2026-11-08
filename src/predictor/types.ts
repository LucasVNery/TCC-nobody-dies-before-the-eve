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

const ORDER = new Map<string, number>(ALPHABET.map((s, i) => [s, i]));
const orderOf = (s: string): number => ORDER.get(s) ?? Infinity;

function rank(d: Distribution): string[] {
  return Object.keys(d).sort((x, y) => {
    const dp = (d[y] ?? 0) - (d[x] ?? 0);
    return dp !== 0 ? dp : orderOf(x) - orderOf(y);
  });
}

/** Most probable symbol; ties break by the global ALPHABET order, symbols outside it sort last. */
export function top1(d: Distribution): { symbol: string; p: number } {
  let best: string | undefined;
  for (const s of Object.keys(d)) {
    if (best === undefined) { best = s; continue; }
    const dp = d[s]! - d[best]!;
    if (dp > 0 || (dp === 0 && orderOf(s) < orderOf(best))) best = s;
  }
  return { symbol: best!, p: d[best!]! };
}

/** The k most probable symbols; ties break by the global ALPHABET order, symbols outside it sort last. */
export function topK(d: Distribution, k: number): string[] {
  return rank(d).slice(0, k);
}
