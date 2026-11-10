// src/predictor/entropy.ts
// Empirical Shannon entropies (bits) of a player's response decisions. Pure, descriptive only.

function entropyOfCounts(iter: Iterable<number>): number {
  const counts = [...iter];
  let total = 0;
  for (const c of counts) total += c;
  if (total === 0) return 0;
  let h = 0;
  for (const c of counts) {
    if (c > 0) h -= (c / total) * Math.log2(c / total);
  }
  return h;
}

export interface EntropySummary {
  /** H(R): entropy of the response class, bits. */
  h: number;
  /** H(R | C): entropy of the response class given the context, bits. */
  hCond: number;
}

/** Plug-in (maximum likelihood) entropies of `cls` and of `cls` given `ctx`; zeros for empty input. */
export function responseEntropies(items: ReadonlyArray<{ cls: string; ctx: string }>): EntropySummary {
  if (items.length === 0) return { h: 0, hCond: 0 };
  const marginal = new Map<string, number>();
  const byCtx = new Map<string, Map<string, number>>();
  for (const { cls, ctx } of items) {
    marginal.set(cls, (marginal.get(cls) ?? 0) + 1);
    let m = byCtx.get(ctx);
    if (!m) byCtx.set(ctx, (m = new Map()));
    m.set(cls, (m.get(cls) ?? 0) + 1);
  }
  let hCond = 0;
  for (const m of byCtx.values()) {
    let n = 0;
    for (const c of m.values()) n += c;
    hCond += (n / items.length) * entropyOfCounts(m.values());
  }
  return { h: entropyOfCounts(marginal.values()), hCond };
}
