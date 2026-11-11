// Live response predictor: rebuilt from the event log, then updated decision by decision during play.
// Pure: no Phaser, no I/O. Filtering mirrors HabitEvidence (player id, session game version via session.start).

import { createContextNgram, type ContextPredictor } from '../../predictor/contextual';
import { RESPONSE_CLASSES, ResponseTracker, type ResponseClass, type ResponseContext } from '../../predictor/response';
import { top1 } from '../../predictor/types';
import { orderEvents } from '../../telemetry/replay';
import { versionAccepted, type LoggedEvent } from '../../telemetry/schema';

export interface LivePrediction {
  top1: ResponseClass;
  p1: number;
  /** Shannon entropy of the predicted distribution, in bits. */
  entropy: number;
}

export class LivePredictor {
  private readonly playerId: string;
  private readonly gameVersion: string | readonly string[];
  private readonly sessions = new Map<string, boolean>();
  private readonly tracker: ResponseTracker;
  private readonly model: ContextPredictor = createContextNgram();
  private runIdx: number | null = null;

  constructor(opts: { playerId: string; gameVersion: string | readonly string[] }) {
    this.playerId = opts.playerId;
    this.gameVersion = opts.gameVersion;
    // Runs without decisions yield none, so no empty-run list is needed for an incremental feed.
    this.tracker = new ResponseTracker(opts.playerId);
  }

  /** History feed (local store merged with the cloud may be out of order): sorted like the offline evaluation. */
  applyAll(events: readonly LoggedEvent[]): void {
    for (const e of orderEvents(events)) this.apply(e);
  }

  /** Live feed: events must arrive in log order. */
  apply(e: LoggedEvent): void {
    if (e.player_id !== this.playerId) return;
    if (e.type === 'session.start') {
      this.sessions.set(e.session_id, versionAccepted(e.game_version, this.gameVersion));
      return;
    }
    if (!this.sessions.get(e.session_id)) return;
    const d = this.tracker.push(e);
    if (d === null) return;
    if (d.runIdx !== this.runIdx) {
      if (this.runIdx !== null) this.model.startRun(); // same as the offline evaluator: not before the first decision
      this.runIdx = d.runIdx;
    }
    this.model.observe(d.ctx, d.cls);
  }

  /** Read-only: does not change the model. */
  predict(ctx: ResponseContext): LivePrediction {
    const dist = this.model.predict(ctx);
    const best = top1(dist, RESPONSE_CLASSES);
    let h = 0;
    for (const p of Object.values(dist)) if (p > 0) h -= p * Math.log2(p);
    return { top1: best.symbol as ResponseClass, p1: best.p, entropy: h };
  }
}
