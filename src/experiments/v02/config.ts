// src/experiments/v02/config.ts
// V0.2 parameters (Perfil v1 plan, rulings R2 and R3). Agents, humanizer and pipeline are the V0.1 ones, frozen.
import { DEFAULT_HUMANIZER, type HumanizerConfig } from '../v0/humanizer';
import { STYLE_IDS, type StyleId } from '../v0/styles';

/** The official V0.2 seed: only the pre-registered full run uses it (never tests). */
export const V02_OFFICIAL_SEED = 20261110;

export type NoiseLevel = 'normal' | 'double';

/** R3: "2x noise" = reaction sd, lapse probability and aim noise doubled; the mean reaction time stays. */
export const NOISY_HUMANIZER: HumanizerConfig = {
  reactionMeanMs: DEFAULT_HUMANIZER.reactionMeanMs,
  reactionSdMs: DEFAULT_HUMANIZER.reactionSdMs * 2,
  lapseProb: DEFAULT_HUMANIZER.lapseProb * 2,
  aimNoiseRad: DEFAULT_HUMANIZER.aimNoiseRad * 2,
};

export interface V02Config {
  seed: number;
  styles: readonly StyleId[];
  /** Replicated players per style (and per noise level). */
  playersPerStyle: number;
  runsPerPlayer: number;
  runsPerSession: number;
  runCapMs: number;
}

/** R2: 20 players per style, 30 runs each, 10 runs per session, 600 s cap. */
export const DEFAULT_V02: V02Config = {
  seed: V02_OFFICIAL_SEED,
  styles: STYLE_IDS,
  playersPerStyle: 20,
  runsPerPlayer: 30,
  runsPerSession: 10,
  runCapMs: 600_000,
};
