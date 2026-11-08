// src/predictor/ngram.ts
// N-gram predictor with PPM-C style backoff (escape = distinct/(total+distinct), no exclusion). Pure.

import { ALPHABET } from './symbols';
import { top1, type Distribution, type Predictor } from './types';

export interface NgramOptions {
  maxOrder: number;
  /** In (0,1]; 1 = no decay. Applied per used context before each increment. */
  decay: number;
}

export const DEFAULT_NGRAM: NgramOptions = { maxOrder: 3, decay: 1 };

const SEP = '\u0001';

/** Confidence of a distribution = probability of its top1 symbol. */
export function ngramConfidence(d: Distribution): number {
  return top1(d).p;
}

export function createNgram(
  options: Partial<NgramOptions> = {},
  alphabet: readonly string[] = ALPHABET,
): Predictor {
  const maxOrder = Math.max(0, Math.floor(options.maxOrder ?? DEFAULT_NGRAM.maxOrder));
  const decay = options.decay ?? DEFAULT_NGRAM.decay;
  const known = new Set(alphabet);
  const tables = new Map<string, Map<string, number>>();
  let history: string[] = [];

  const keyFor = (k: number): string => history.slice(history.length - k).join(SEP);
  const keyOf = (k: number): string => `${k}|${keyFor(k)}`;

  return {
    startRun() {
      history = [];
    },
    predict() {
      const top = Math.min(maxOrder, history.length);
      let dist = new Map<string, number>();
      for (const s of alphabet) dist.set(s, 1 / alphabet.length);
      for (let k = 0; k <= top; k++) {
        const ctx = tables.get(keyOf(k));
        if (!ctx) continue;
        let n = 0;
        for (const c of ctx.values()) n += c;
        const u = ctx.size;
        if (n <= 0) continue;
        const next = new Map<string, number>();
        for (const s of alphabet) {
          next.set(s, (ctx.get(s) ?? 0) / (n + u) + (u / (n + u)) * dist.get(s)!);
        }
        dist = next;
      }
      const out: Record<string, number> = {};
      for (const [s, p] of dist) out[s] = p;
      return out;
    },
    observe(symbol) {
      if (!known.has(symbol)) return;
      const top = Math.min(maxOrder, history.length);
      for (let k = 0; k <= top; k++) {
        const key = keyOf(k);
        let ctx = tables.get(key);
        if (!ctx) {
          ctx = new Map();
          tables.set(key, ctx);
        }
        if (decay !== 1) for (const [s, c] of ctx) ctx.set(s, c * decay);
        ctx.set(symbol, (ctx.get(symbol) ?? 0) + 1);
      }
      history.push(symbol);
      if (history.length > maxOrder) history = history.slice(history.length - maxOrder);
    },
  };
}
