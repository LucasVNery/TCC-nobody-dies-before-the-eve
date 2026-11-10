// src/experiments/preditor/players.ts
// One replicated synthetic player -> its decision sequence -> prequential step scores of the four models.
// Reuses the frozen V0.1 agents through the V0.2 player plumbing (normal noise only, no boss room). PURE apart
// from the deterministic simulation: no clock, no I/O, no Math.random.
import { responseEntropies } from '../../predictor/entropy';
import { evaluatePlayer, evaluateResponses } from '../../predictor/prequential';
import { responseDecisionsOf, type ResponseDecision } from '../../predictor/response';
import { decisionsOf, type Decision } from '../../predictor/symbols';
import { playAgent } from '../v0/agentRunner';
import type { StyleId } from '../v0/styles';
import type { V02Config } from '../v02/config';
import { agentIndexFor, experimentConfigFor } from '../v02/playerRecord';
import {
  defaultModels,
  defaultResponseModels,
  type ModelSet,
  type PlayerResult,
  type ResponseModelSet,
} from './evaluate';

/** Plays one player (normal noise, same seed stream as the V0.2 normal players) and keeps only its decisions. */
export function playerDecisions(
  styleId: StyleId,
  replicate: number,
  cfg: V02Config,
): { decisions: Decision[]; responses: ResponseDecision[]; emptyRuns: number[] } {
  const log = playAgent(styleId, experimentConfigFor(styleId, 'normal', cfg), agentIndexFor(styleId, replicate, 'normal', cfg));
  return {
    decisions: decisionsOf(log.events, log.playerId, log.emptyRuns),
    responses: responseDecisionsOf(log.events, log.playerId, log.emptyRuns),
    emptyRuns: [...log.emptyRuns],
  };
}

/**
 * Prequential scores of every model over one player's decisions, one PlayerResult per target (resposta first, then
 * simbolo); zero decisions give empty score lists.
 */
export function scorePlayer(
  styleId: StyleId,
  replicate: number,
  decisions: readonly Decision[],
  responses: readonly ResponseDecision[],
  models: ModelSet = defaultModels(),
  responseModels: ResponseModelSet = defaultResponseModels(),
): [PlayerResult, PlayerResult] {
  const resposta: PlayerResult = {
    target: 'resposta',
    styleId,
    replicate,
    decisions: responses.length,
    entropy: responseEntropies(responses),
    scores: {
      baselineACtx: evaluateResponses(responses, responseModels.baselineACtx),
      baselineAGlobal: evaluateResponses(responses, responseModels.baselineAGlobal),
      baselineB: evaluateResponses(responses, responseModels.baselineB),
      ngramCtx: evaluateResponses(responses, responseModels.ngramCtx),
      ngramCtxDecay: evaluateResponses(responses, responseModels.ngramCtxDecay),
    },
  };
  const simbolo: PlayerResult = {
    target: 'simbolo',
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
  return [resposta, simbolo];
}

/** Plays one player and scores the models of both targets; the log goes out of scope on return. */
export function playerResult(styleId: StyleId, replicate: number, cfg: V02Config): [PlayerResult, PlayerResult] {
  const { decisions, responses } = playerDecisions(styleId, replicate, cfg);
  return scorePlayer(styleId, replicate, decisions, responses);
}

/** Every player, one at a time: cfg.styles order, then replicate 0..playersPerStyle-1 (both targets per player); onProgress after each player. */
export function playAllResults(cfg: V02Config, onProgress?: (done: number, total: number) => void): PlayerResult[] {
  const total = cfg.styles.length * cfg.playersPerStyle;
  const out: PlayerResult[] = [];
  let done = 0;
  for (const styleId of cfg.styles) {
    for (let replicate = 0; replicate < cfg.playersPerStyle; replicate++) {
      out.push(...playerResult(styleId, replicate, cfg));
      onProgress?.(++done, total);
    }
  }
  return out;
}
