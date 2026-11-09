// src/predictor/contextual.ts
// Context-conditioned response predictors (A_ctx, A, B, context N-gram). Pure.
// The N-gram duplicates the PPM-C algorithm of ngram.ts with a different key structure
// (context + last k classes of the run), so ngram.ts stays untouched.

import { BASELINE_SMOOTHING } from './baselines';
import { DEFAULT_NGRAM, type NgramOptions } from './ngram';
import { RESPONSE_CLASSES, type ResponseClass, type ResponseContext } from './response';
import type { Distribution } from './types';

export interface ContextPredictor {
  /** Resets only the run history, not the learned counts. */
  startRun(): void;
  predict(ctx: ResponseContext): Distribution;
  observe(ctx: ResponseContext, cls: ResponseClass): void;
}

export type ContextPredictorFactory = () => ContextPredictor;

const KNOWN = new Set<string>(RESPONSE_CLASSES);

function uniform(): Distribution {
  const out: Record<string, number> = {};
  for (const s of RESPONSE_CLASSES) out[s] = 1 / RESPONSE_CLASSES.length;
  return out;
}

function mix(point: (s: string) => number): Distribution {
  const u = 1 / RESPONSE_CLASSES.length;
  const out: Record<string, number> = {};
  for (const s of RESPONSE_CLASSES) out[s] = (1 - BASELINE_SMOOTHING) * point(s) + BASELINE_SMOOTHING * u;
  return out;
}

/** Point mass on the most frequent class (ties by RESPONSE_CLASSES order), smoothed. */
function modeDist(counts: ReadonlyMap<string, number>): Distribution {
  let best: string = RESPONSE_CLASSES[0]!;
  let bc = -1;
  for (const s of RESPONSE_CLASSES) {
    const c = counts.get(s) ?? 0;
    if (c > bc) { best = s; bc = c; }
  }
  return mix((s) => (s === best ? 1 : 0));
}

/** A_ctx: most frequent class in this context; global mode if the context is unseen; uniform if nothing. */
export function createContextMostFrequent(): ContextPredictor {
  const byCtx = new Map<string, Map<string, number>>();
  const global = new Map<string, number>();
  let total = 0;
  return {
    startRun() {},
    predict(ctx) {
      const c = byCtx.get(ctx);
      if (c && c.size > 0) return modeDist(c);
      if (total === 0) return uniform();
      return modeDist(global);
    },
    observe(ctx, cls) {
      if (!KNOWN.has(cls)) return;
      let c = byCtx.get(ctx);
      if (!c) { c = new Map(); byCtx.set(ctx, c); }
      c.set(cls, (c.get(cls) ?? 0) + 1);
      global.set(cls, (global.get(cls) ?? 0) + 1);
      total++;
    },
  };
}

/** A (global, descriptive): relative frequency of all observed classes; ignores context. */
export function createGlobalMostFrequent(): ContextPredictor {
  const counts = new Map<string, number>();
  let total = 0;
  return {
    startRun() {},
    predict() {
      if (total === 0) return uniform();
      return mix((s) => (counts.get(s) ?? 0) / total);
    },
    observe(_ctx, cls) {
      if (!KNOWN.has(cls)) return;
      counts.set(cls, (counts.get(cls) ?? 0) + 1);
      total++;
    },
  };
}

/** B: repeats the last class of the run; uniform at the start of each run; ignores context. */
export function createClassRepeatLast(): ContextPredictor {
  let last: string | undefined;
  return {
    startRun() { last = undefined; },
    predict() {
      if (last === undefined) return uniform();
      const l = last;
      return mix((s) => (s === l ? 1 : 0));
    },
    observe(_ctx, cls) {
      if (!KNOWN.has(cls)) return;
      last = cls;
    },
  };
}

const SEP = '\u0001';
/** Context-free level (no context, no history); cannot collide with keyOf keys, which start with a digit. */
const GLOBAL_KEY = 'g';

/** PPM-C (escape C, no exclusion, per-context decay before increment) keyed by context + last k classes. */
export function createContextNgram(options: Partial<NgramOptions> = {}): ContextPredictor {
  const maxOrder = Math.max(0, Math.floor(options.maxOrder ?? DEFAULT_NGRAM.maxOrder));
  const decay = options.decay ?? DEFAULT_NGRAM.decay;
  const tables = new Map<string, Map<string, number>>();
  let history: string[] = [];

  const keyOf = (ctx: string, k: number): string =>
    `${k}|${ctx}|${history.slice(history.length - k).join(SEP)}`;

  return {
    startRun() { history = []; },
    predict(ctx) {
      const top = Math.min(maxOrder, history.length);
      let dist = new Map<string, number>();
      for (const s of RESPONSE_CLASSES) dist.set(s, 1 / RESPONSE_CLASSES.length);
      // Blend order: uniform -> global (context-free) -> ctx k=0 -> ... -> ctx k=top.
      for (let k = -1; k <= top; k++) {
        const t = tables.get(k < 0 ? GLOBAL_KEY : keyOf(ctx, k));
        if (!t) continue;
        let n = 0;
        for (const c of t.values()) n += c;
        const u = t.size;
        if (n <= 0) continue;
        const next = new Map<string, number>();
        for (const s of RESPONSE_CLASSES) {
          next.set(s, (t.get(s) ?? 0) / (n + u) + (u / (n + u)) * dist.get(s)!);
        }
        dist = next;
      }
      const out: Record<string, number> = {};
      for (const [s, p] of dist) out[s] = p;
      return out;
    },
    observe(ctx, cls) {
      if (!KNOWN.has(cls)) return;
      const top = Math.min(maxOrder, history.length);
      for (let k = -1; k <= top; k++) {
        const key = k < 0 ? GLOBAL_KEY : keyOf(ctx, k);
        let t = tables.get(key);
        if (!t) { t = new Map(); tables.set(key, t); }
        if (decay !== 1) for (const [s, c] of t) t.set(s, c * decay);
        t.set(cls, (t.get(cls) ?? 0) + 1);
      }
      history.push(cls);
      if (history.length > maxOrder) history = history.slice(history.length - maxOrder);
    },
  };
}
