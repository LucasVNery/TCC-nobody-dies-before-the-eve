import { describe, it, expect } from 'vitest';
import { STYLE_IDS, type StyleId } from '../v0/styles';
import { confusion, crossFit, macroAccuracy, parityFolds, predict, trainModel, type Sample } from './classify';

/** n replicates per style, features from `f(style, replicate)`. */
function samples(styles: readonly StyleId[], n: number, f: (s: StyleId, r: number) => number[]): Sample[] {
  const out: Sample[] = [];
  for (const styleId of styles) for (let r = 0; r < n; r++) out.push({ styleId, replicate: r, features: f(styleId, r) });
  return out;
}

const TWO: readonly StyleId[] = ['agressivo', 'evasivo'];

describe('trainModel / predict', () => {
  it('two separable clusters -> macro accuracy 1', () => {
    const s = samples(TWO, 6, (st, r) => (st === 'agressivo' ? [0 + r * 0.01, 1] : [5 + r * 0.01, -1]));
    const preds = crossFit(s, TWO);
    expect(macroAccuracy(preds, TWO)).toBe(1);
  });

  it('identical clusters -> chance accuracy, no exception', () => {
    const three: StyleId[] = ['agressivo', 'evasivo', 'bloqueador'];
    const s = samples(three, 4, () => [0.3, 0.7]);
    const preds = crossFit(s, three);
    expect(preds).toHaveLength(12);
    expect(macroAccuracy(preds, three)).toBeCloseTo(1 / 3, 12);
  });

  it('a zero-sd feature does not produce NaN (sd 0 becomes 1)', () => {
    const s = samples(TWO, 4, (st) => (st === 'agressivo' ? [0, 2] : [1, 2]));
    const model = trainModel(s, TWO);
    expect(model.sd[1]).toBe(1);
    expect(model.mean.every(Number.isFinite)).toBe(true);
    expect(model.centroids.flat().every(Number.isFinite)).toBe(true);
    expect(predict(model, [0, 2])).toBe('agressivo');
    expect(predict(model, [1, 2])).toBe('evasivo');
  });

  it('ties go to the first style in STYLE_IDS order (not the classes argument order)', () => {
    const classes: StyleId[] = ['repetitivo', 'evasivo', 'agressivo'];
    const s = samples(classes, 2, () => [1]);
    const model = trainModel(s, classes);
    const first = classes.slice().sort((a, b) => STYLE_IDS.indexOf(a) - STYLE_IDS.indexOf(b))[0];
    expect(first).toBe('agressivo');
    expect(predict(model, [1])).toBe('agressivo');
  });

  it('a class with no training sample never wins; empty training set falls back to the first style, no exception', () => {
    const s = samples(['evasivo'], 2, () => [3]);
    const model = trainModel(s, TWO);
    expect(predict(model, [0])).toBe('evasivo');
    const empty = trainModel([], TWO);
    expect(predict(empty, [0])).toBe('agressivo');
  });

  it('single-class classification works (accuracy 1), no NaN', () => {
    const s = samples(['paciente'], 4, (_, r) => [r]);
    const preds = crossFit(s, ['paciente']);
    expect(macroAccuracy(preds, ['paciente'])).toBe(1);
  });
});

describe('crossFit (leakage)', () => {
  const s = samples(['agressivo', 'evasivo', 'paciente'], 5, (st, r) => [STYLE_IDS.indexOf(st) + r * 0.1]);
  const key = (x: { styleId: StyleId; replicate: number }): string => `${x.styleId}/${x.replicate}`;

  it('each fold trains and tests on opposite replicate parities; no (styleId, replicate) on both sides', () => {
    const folds = parityFolds(s);
    expect(folds).toHaveLength(2);
    for (const { train, test } of folds) {
      const trainParity = new Set(train.map((x) => x.replicate % 2));
      const testParity = new Set(test.map((x) => x.replicate % 2));
      expect(trainParity.size).toBe(1);
      expect(testParity.size).toBe(1);
      expect([...trainParity][0]).not.toBe([...testParity][0]);
      const trainKeys = new Set(train.map(key));
      expect(test.filter((x) => trainKeys.has(key(x)))).toEqual([]);
    }
  });

  it('every sample is predicted exactly once, in a stable order', () => {
    const preds = crossFit(s, ['agressivo', 'evasivo', 'paciente']);
    const seen = preds.map((p) => `${p.truth}/${p.replicate}`);
    expect(new Set(seen).size).toBe(s.length);
    expect(seen.sort()).toEqual(s.map(key).sort());
    expect(crossFit(s, ['agressivo', 'evasivo', 'paciente'])).toEqual(preds);
  });

  it('a duplicated (styleId, replicate) still never appears in train and test of the same fold', () => {
    const dup = [...s, { styleId: 'agressivo' as StyleId, replicate: 2, features: [9] }];
    for (const { train, test } of parityFolds(dup)) {
      const trainKeys = new Set(train.map(key));
      expect(test.some((x) => trainKeys.has(key(x)))).toBe(false);
    }
  });
});

describe('macroAccuracy / confusion', () => {
  it('a class with no test sample is ignored in the mean', () => {
    const preds = [
      { truth: 'agressivo' as StyleId, predicted: 'agressivo' as StyleId },
      { truth: 'agressivo' as StyleId, predicted: 'evasivo' as StyleId },
    ];
    expect(macroAccuracy(preds, ['agressivo', 'evasivo', 'paciente'])).toBe(0.5);
  });

  it('empty predictions -> null', () => {
    expect(macroAccuracy([], TWO)).toBeNull();
  });

  it('confusion is truth x predicted in class order and sums to the number of predictions', () => {
    const preds = [
      { truth: 'agressivo' as StyleId, predicted: 'agressivo' as StyleId },
      { truth: 'agressivo' as StyleId, predicted: 'evasivo' as StyleId },
      { truth: 'evasivo' as StyleId, predicted: 'evasivo' as StyleId },
    ];
    const m = confusion(preds, TWO);
    expect(m).toEqual([
      [1, 1],
      [0, 1],
    ]);
    expect(m.flat().reduce((a, b) => a + b, 0)).toBe(preds.length);
  });
});
