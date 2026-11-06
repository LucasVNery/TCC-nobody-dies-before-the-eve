// src/experiments/v02/playerRecord.ts
// One replicated player = one V0.1 agent run under its own agentIndex, reduced at once to a compact record.
import type { ProfileReading } from '../../profile/profileReading';
import { DEFAULT_EXPERIMENT, playAgent, type ExperimentConfig } from '../v0/agentRunner';
import { dropEmptyRuns } from '../v0/evaluate';
import { DEFAULT_HUMANIZER } from '../v0/humanizer';
import { STYLE_IDS, type StyleId } from '../v0/styles';
import { runWindowValues, type WindowValue } from '../v0/windowValues';
import { NOISY_HUMANIZER, type NoiseLevel, type V02Config } from './config';
import { cumulativeReadings, evidenceRuns } from './cumulative';

export interface PlayerRecord {
  styleId: StyleId;
  replicate: number;
  noise: NoiseLevel;
  /** Runs with evidence (empty runs left out, truncated runs in). */
  runsOfEvidence: number;
  /** readings[k-1] = trait profile after the first k evidence runs; length = min(runsOfEvidence, runsPerPlayer). */
  readings: ProfileReading[][];
  /** V0.1 run windows, empty runs dropped. */
  runWindows: WindowValue[];
}

/**
 * Seed stream of one player: the style's position in STYLE_IDS (so a subset of styles reproduces the same
 * players), shifted by |STYLE_IDS| per replicate; double-noise players come after the normal ones.
 */
export function agentIndexFor(styleId: StyleId, replicate: number, noise: NoiseLevel, cfg: V02Config): number {
  return STYLE_IDS.indexOf(styleId) + STYLE_IDS.length * (replicate + (noise === 'double' ? cfg.playersPerStyle : 0));
}

/** The V0.1 experiment config one player is played with (pre-registered pipeline: no boss room). */
export function experimentConfigFor(styleId: StyleId, noise: NoiseLevel, cfg: V02Config): ExperimentConfig {
  return {
    ...DEFAULT_EXPERIMENT,
    seed: cfg.seed,
    agents: [styleId],
    runsPerAgent: cfg.runsPerPlayer,
    runsPerSession: cfg.runsPerSession,
    runCapMs: cfg.runCapMs,
    humanizer: noise === 'double' ? NOISY_HUMANIZER : DEFAULT_HUMANIZER,
  };
}

/** Plays one player and keeps only the compact record; the log goes out of scope on return. */
export function playerRecord(styleId: StyleId, replicate: number, noise: NoiseLevel, cfg: V02Config): PlayerRecord {
  const log = playAgent(styleId, experimentConfigFor(styleId, noise, cfg), agentIndexFor(styleId, replicate, noise, cfg));
  return {
    styleId,
    replicate,
    noise,
    runsOfEvidence: evidenceRuns(log.events, log.playerId, log.emptyRuns).length,
    readings: cumulativeReadings(log.events, log.playerId, log.emptyRuns, cfg.runsPerPlayer),
    runWindows: dropEmptyRuns(runWindowValues(log.events, log.playerId), log.emptyRuns),
  };
}

/**
 * Every player, one at a time: normal noise first, then double; inside each, cfg.styles order, then
 * replicate 0..playersPerStyle-1. `onProgress(done, total)` after each player.
 */
export function playAllPlayers(cfg: V02Config, onProgress?: (done: number, total: number) => void): PlayerRecord[] {
  const total = 2 * cfg.styles.length * cfg.playersPerStyle;
  const out: PlayerRecord[] = [];
  for (const noise of ['normal', 'double'] as const) {
    for (const styleId of cfg.styles) {
      for (let replicate = 0; replicate < cfg.playersPerStyle; replicate++) {
        out.push(playerRecord(styleId, replicate, noise, cfg));
        onProgress?.(out.length, total);
      }
    }
  }
  return out;
}
