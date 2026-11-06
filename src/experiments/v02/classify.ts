// src/experiments/v02/classify.ts
// Nearest-centroid style classifier with a 2-part cross-fit by replicate parity (ruling R6).
import { STYLE_IDS, type StyleId } from '../v0/styles';

export interface Sample {
  styleId: StyleId;
  replicate: number;
  features: number[];
}

export interface Pred {
  truth: StyleId;
  predicted: StyleId;
}

export interface Model {
  /** Candidate classes, in STYLE_IDS order (the tie-break order). */
  classes: readonly StyleId[];
  /** Training mean and sd per feature (sd 0 or non-finite becomes 1). */
  mean: number[];
  sd: number[];
  /** Standardized centroid per class (aligned with `classes`); empty for a class with no training sample. */
  centroids: number[][];
  /** Training samples per class (aligned with `classes`); a class with 0 never wins. */
  counts: number[];
}

const byStyleOrder = (a: StyleId, b: StyleId): number => STYLE_IDS.indexOf(a) - STYLE_IDS.indexOf(b);

function standardize(features: readonly number[], mean: readonly number[], sd: readonly number[]): number[] {
  return mean.map((m, j) => ((features[j] ?? 0) - m) / sd[j]);
}

/**
 * Standardizes by the training mean and (population) sd, then averages each class. Samples whose
 * class is not in `classes` are ignored. Never throws: an empty training set gives an empty model.
 */
export function trainModel(train: readonly Sample[], classes: readonly StyleId[]): Model {
  const ordered = [...new Set(classes)].sort(byStyleOrder);
  const used = train.filter((s) => ordered.includes(s.styleId));
  const dim = used.reduce((d, s) => Math.max(d, s.features.length), 0);
  const mean = new Array<number>(dim).fill(0);
  const sd = new Array<number>(dim).fill(1);
  if (used.length > 0) {
    for (let j = 0; j < dim; j++) {
      let sum = 0;
      for (const s of used) sum += s.features[j] ?? 0;
      mean[j] = sum / used.length;
      let ss = 0;
      for (const s of used) ss += ((s.features[j] ?? 0) - mean[j]) ** 2;
      const v = Math.sqrt(ss / used.length);
      sd[j] = v > 0 && Number.isFinite(v) ? v : 1;
    }
  }
  const centroids: number[][] = [];
  const counts: number[] = [];
  for (const c of ordered) {
    const members = used.filter((s) => s.styleId === c).map((s) => standardize(s.features, mean, sd));
    counts.push(members.length);
    centroids.push(
      members.length === 0 ? [] : mean.map((_, j) => members.reduce((a, z) => a + z[j], 0) / members.length),
    );
  }
  return { classes: ordered, mean, sd, centroids, counts };
}

/**
 * Nearest centroid (Euclidean, standardized space); exact ties go to the first class in STYLE_IDS order.
 * Classes without training samples never win; with no trained class at all, the first class
 * (STYLE_IDS order) is returned, and with no class at all, STYLE_IDS[0].
 */
export function predict(model: Model, features: readonly number[]): StyleId {
  const z = standardize(features, model.mean, model.sd);
  let best: StyleId | null = null;
  let bestD = Infinity;
  for (let i = 0; i < model.classes.length; i++) {
    if (model.counts[i] === 0) continue;
    const c = model.centroids[i];
    let d = 0;
    for (let j = 0; j < z.length; j++) d += (z[j] - c[j]) ** 2;
    if (best === null || d < bestD) {
      best = model.classes[i];
      bestD = d;
    }
  }
  return best ?? model.classes[0] ?? STYLE_IDS[0];
}

/** The two folds: train on even replicates / test odd, then the reverse. A (styleId, replicate) never sits on both sides. */
export function parityFolds(samples: readonly Sample[]): { train: Sample[]; test: Sample[] }[] {
  const even = samples.filter((s) => s.replicate % 2 === 0);
  const odd = samples.filter((s) => s.replicate % 2 !== 0);
  return [
    { train: even, test: odd },
    { train: odd, test: even },
  ];
}

/**
 * Two-part cross-fit by replicate parity: every sample predicted exactly once, by a model that never saw
 * its player. Order: fold A's test samples (odd replicates) then fold B's (even), each in input order.
 */
export function crossFit(
  samples: readonly Sample[],
  classes: readonly StyleId[],
): { truth: StyleId; predicted: StyleId; replicate: number }[] {
  const out: { truth: StyleId; predicted: StyleId; replicate: number }[] = [];
  for (const { train, test } of parityFolds(samples)) {
    if (test.length === 0) continue;
    const model = trainModel(train, classes);
    for (const s of test) out.push({ truth: s.styleId, predicted: predict(model, s.features), replicate: s.replicate });
  }
  return out;
}

/** Mean recall over the classes that have at least one prediction with that truth; null when none has. */
export function macroAccuracy(preds: readonly Pred[], classes: readonly StyleId[]): number | null {
  let sum = 0;
  let n = 0;
  for (const c of new Set(classes)) {
    let total = 0;
    let hit = 0;
    for (const p of preds) {
      if (p.truth !== c) continue;
      total++;
      if (p.predicted === c) hit++;
    }
    if (total === 0) continue;
    sum += hit / total;
    n++;
  }
  return n === 0 ? null : sum / n;
}

/** Rows = truth, columns = predicted, both in `classes` order; predictions outside `classes` are left out. */
export function confusion(preds: readonly Pred[], classes: readonly StyleId[]): number[][] {
  const m = classes.map(() => classes.map(() => 0));
  for (const p of preds) {
    const i = classes.indexOf(p.truth);
    const j = classes.indexOf(p.predicted);
    if (i >= 0 && j >= 0) m[i][j]++;
  }
  return m;
}
