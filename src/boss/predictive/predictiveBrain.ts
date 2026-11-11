// Predictive boss (6a) orchestrator: queries the live predictor while the boss is free, decides, hands advice to the
// boss controller and expires it. Pure of the engine: everything it touches comes through the options.
import type { Prng } from '../../core/prng';
import type { BossPredictionPayload } from '../../core/events';
import { contextString } from '../../predictor/response';
import type { BossAdvice } from './advice';
import { PREDICTIVE, holdMaxMs, lead, tau, weightMult } from './curves';
import type { LivePredictor } from './livePredictor';
import { decide } from './policy';

export interface PredictiveBrainOptions {
  predictor: Pick<LivePredictor, 'predict'>;
  /** Trust in the predictor, 0..1. */
  w: number;
  /** The layer's own PRNG: never the boss's, so the base boss draws stay bit-identical. */
  prng: Prng;
  setAdvice: (advice: BossAdvice | null) => void;
  emit: (payload: BossPredictionPayload) => void;
}

export interface PredictiveBrainView {
  bossFree: boolean;
  distance: number;
  playerBlocking: boolean;
  /** The player's current stamina (same units as the stamina pool). */
  stamina: number;
}

export class PredictiveBrain {
  private nowMs = 0;
  private lastQueryMs: number | null = null;
  private adviceAtMs: number | null = null;

  constructor(private readonly opts: PredictiveBrainOptions) {}

  step(stepMs: number, view: PredictiveBrainView): void {
    this.expire(view.bossFree);
    if (view.bossFree && (this.lastQueryMs === null || this.nowMs - this.lastQueryMs >= PREDICTIVE.queryMinMs)) {
      this.lastQueryMs = this.nowMs;
      this.query(view.distance, view.stamina);
    }
    this.nowMs += stepMs;
  }

  /** Clears the advice after predictionValidMs, or as soon as an attack pattern starts. The controller latches a chain at the lunge its own draw picks, which happens
   * (a tick before this clears) while the boss is still free, so the chain needs no exception. */
  private expire(bossFree: boolean): void {
    if (this.adviceAtMs === null) return;
    const aged = this.nowMs - this.adviceAtMs >= PREDICTIVE.predictionValidMs;
    if (aged || !bossFree) {
      this.adviceAtMs = null;
      this.opts.setAdvice(null);
    }
  }

  private query(distance: number, stamina: number): void {
    const { predictor, w, prng, setAdvice, emit } = this.opts;
    // "How will the player answer my next attack from this band": block/parry/retreat are logged in the telegraph
    // context (rule D1), which is also where the counters act.
    const pred = predictor.predict(contextString(distance, 'attacking', stamina));
    const d = decide({ top1: pred.top1, p1: pred.p1, w, prng });
    emit({
      top1: pred.top1,
      p1: pred.p1,
      entropy: pred.entropy,
      w,
      tau: tau(w),
      acted: d.acted,
      move: [...d.counters],
      deliberate_error: d.deliberateError,
      used_class: d.usedClass,
    });
    if (!d.acted) return;
    this.adviceAtMs = this.nowMs;
    setAdvice({
      counters: d.counters,
      usedClass: d.usedClass,
      lead: lead(w),
      weightMult: weightMult(w),
      holdMaxMs: holdMaxMs(w),
    });
  }
}
