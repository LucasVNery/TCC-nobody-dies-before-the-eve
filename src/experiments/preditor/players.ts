// src/experiments/preditor/players.ts
// One replicated synthetic player -> its decision sequence -> prequential step scores of the four models.
// Reuses the frozen V0.1 agents through the V0.2 player plumbing (normal noise only, no boss room). PURE apart
// from the deterministic simulation: no clock, no I/O, no Math.random.
import { evaluatePlayer } from '../../predictor/prequential';
import { decisionsOf, type Decision } from '../../predictor/symbols';
import { playAgent } from '../v0/agentRunner';
import type { StyleId } from '../v0/styles';
import type { V02Config } from '../v02/config';
import { agentIndexFor, experimentConfigFor } from '../v02/playerRecord';
import { defaultModels, type ModelSet, type PlayerResult } from './evaluate';

/** Plays one player (normal noise, same seed stream as the V0.2 normal players) and keeps only its decisions. */
export function playerDecisions(
  styleId: StyleId,
  replicate: number,
  cfg: V02Config,
): { decisions: Decision[]; emptyRuns: number[] } {
  const log = playAgent(styleId, experimentConfigFor(styleId, 'normal', cfg), agentIndexFor(styleId, replicate, 'normal', cfg));
  return { decisions: decisionsOf(log.events, log.playerId, log.emptyRuns), emptyRuns: [...log.emptyRuns] };
}

/** Prequential scores of every model over one player's decisions; zero decisions give empty score lists. */
export function scorePlayer(
  styleId: StyleId,
  replicate: number,
  decisions: readonly Decision[],
  models: ModelSet = defaultModels(),
): PlayerResult {
  return {
    styleId,
    replicate,
    decisions: decisions.length,
    scores: {
      baselineA: evaluatePlayer(decisions, models.baselineA),
      baselineB: evaluatePlayer(decisions, models.baselineB),
      ngram: evaluatePlayer(decisions, models.ngram),
      ngramDecay: evaluatePlayer(decisions, models.ngramDecay),
    },
  };
}

/** Plays one player and scores the four models; the log goes out of scope on return. */
export function playerResult(styleId: StyleId, replicate: number, cfg: V02Config): PlayerResult {
  return scorePlayer(styleId, replicate, playerDecisions(styleId, replicate, cfg).decisions);
}

/** Every player, one at a time: cfg.styles order, then replicate 0..playersPerStyle-1; onProgress after each. */
export function playAllResults(cfg: V02Config, onProgress?: (done: number, total: number) => void): PlayerResult[] {
  const total = cfg.styles.length * cfg.playersPerStyle;
  const out: PlayerResult[] = [];
  for (const styleId of cfg.styles) {
    for (let replicate = 0; replicate < cfg.playersPerStyle; replicate++) {
      out.push(playerResult(styleId, replicate, cfg));
      onProgress?.(out.length, total);
    }
  }
  return out;
}
