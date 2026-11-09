// src/predictor/prequential.ts
// Prequential (test-then-train) evaluation of a predictor over one player's decisions. Pure.

import type { Decision } from './symbols';
import { top1, topK, type PredictorFactory } from './types';
import { RESPONSE_CLASSES, type ResponseDecision } from './response';
import type { ContextPredictorFactory } from './contextual';
import { brier, logLoss } from './scoring';

export interface StepScore {
  runIdx: number;
  /** 0-based, global to the player. */
  step: number;
  /** 0-based within the run. */
  runStep: number;
  top1Hit: boolean;
  top3Hit: boolean;
  /** Probability of the predicted top1 symbol. */
  confidence: number;
  logLoss: number;
  brier: number;
}

/**
 * For each decision (in log order): predict() -> score against the true symbol -> observe().
 * The predictor never sees the true symbol before predicting. startRun() is called whenever
 * runIdx differs from the previous decision's (not before the very first decision).
 * The first step is scored too (uniform prediction from a fresh predictor).
 */
export function evaluatePlayer(decisions: readonly Decision[], make: PredictorFactory): StepScore[] {
  const predictor = make();
  const out: StepScore[] = [];
  let prevRun: number | undefined;
  let runStep = 0;
  decisions.forEach((d, step) => {
    if (prevRun !== undefined && d.runIdx !== prevRun) {
      predictor.startRun();
      runStep = 0;
    }
    prevRun = d.runIdx;
    const dist = predictor.predict();
    const best = top1(dist);
    out.push({
      runIdx: d.runIdx,
      step,
      runStep,
      top1Hit: best.symbol === d.symbol,
      top3Hit: topK(dist, 3).includes(d.symbol),
      confidence: best.p,
      logLoss: logLoss(dist, d.symbol),
      brier: brier(dist, d.symbol),
    });
    predictor.observe(d.symbol);
    runStep += 1;
  });
  return out;
}

/** Same semantics as evaluatePlayer, for context-conditioned response predictors (ties break by RESPONSE_CLASSES). */
export function evaluateResponses(
  decisions: readonly ResponseDecision[],
  make: ContextPredictorFactory,
): StepScore[] {
  const predictor = make();
  const out: StepScore[] = [];
  let prevRun: number | undefined;
  let runStep = 0;
  decisions.forEach((d, step) => {
    if (prevRun !== undefined && d.runIdx !== prevRun) {
      predictor.startRun();
      runStep = 0;
    }
    prevRun = d.runIdx;
    const dist = predictor.predict(d.ctx);
    const best = top1(dist, RESPONSE_CLASSES);
    out.push({
      runIdx: d.runIdx,
      step,
      runStep,
      top1Hit: best.symbol === d.cls,
      top3Hit: topK(dist, 3, RESPONSE_CLASSES).includes(d.cls),
      confidence: best.p,
      logLoss: logLoss(dist, d.cls),
      brier: brier(dist, d.cls),
    });
    predictor.observe(d.ctx, d.cls);
    runStep += 1;
  });
  return out;
}

/** Mean of pick(step) over steps; 0 (not NaN) for an empty list. */
export function meanOf(steps: readonly StepScore[], pick: (s: StepScore) => number): number {
  if (steps.length === 0) return 0;
  let sum = 0;
  for (const s of steps) sum += pick(s);
  return sum / steps.length;
}
