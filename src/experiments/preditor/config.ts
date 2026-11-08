// src/experiments/preditor/config.ts
// Parameters of the offline predictor evaluation (5b-1; spec 2026-11-08-preditivo-boss-design §5). The agents,
// humanizer and pipeline are the V0.1/V0.2 ones, frozen (imported, never edited); normal noise only, no boss room.
import { DEFAULT_V02, type V02Config } from '../v02/config';
import { STYLE_IDS, type StyleId } from '../v0/styles';

/**
 * Seed of the predictor evaluation (the date of its spec, 2026-11-08). Distinct from the V0 pilot (20261019),
 * the V0.1 official (20261105) and the V0.2 official (20261110) seeds, which are never reused here.
 */
export const PREDITOR_OFFICIAL_SEED = 20261108;

/** Seeds of earlier experiments (V0 pilot, V0.1 official, V0.2 official): refused by the CLI. */
export const PREDITOR_FORBIDDEN_SEEDS: readonly number[] = [20261019, 20261105, 20261110];

/** Same sizes as the V0.2 (20 players per style, 30 runs, 10 runs per session, 600 s cap), on the predictor seed. */
export const DEFAULT_PREDITOR: V02Config = { ...DEFAULT_V02, seed: PREDITOR_OFFICIAL_SEED };

/** Smoke preset (plumbing check only, never a result): every style, 3 players, 6 runs, 3 runs per session. */
export const PREDITOR_SMOKE = {
  styles: STYLE_IDS as readonly StyleId[],
  playersPerStyle: 3,
  runs: 6,
  runsPerSession: 3,
  seed: 4242,
};
