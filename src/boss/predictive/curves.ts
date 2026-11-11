// Predictive boss: W (trust in the predictor, 0..1) -> behavior parameters.
// Pure functions; constants are provisional and live only in this file.

export const PREDICTIVE = {
  tauBase: 0.9,
  tauSlope: 0.55,
  tauFloor: 0.35,
  epsilonBase: 0.5,
  weightMultSlope: 2,
  holdBaseMs: 400,
  holdSlopeMs: 400,
  queryMinMs: 400,
  predictionValidMs: 1200,
  chainMs: 6000,
  /** Minimum W when the boss reads the player profile (fixed W for tests/agents stays exact). */
  bossWisdomFloor: 0.65,
} as const;

/** Clamps W to [0, 1]; NaN counts as 0. */
export function clampW(w: number): number {
  if (Number.isNaN(w)) return 0;
  return Math.min(1, Math.max(0, w));
}

/** W the real game gives the boss from the profile: the data-driven W, but never below the floor. */
export function bossWisdom(dataW: number): number {
  return Math.max(clampW(dataW), PREDICTIVE.bossWisdomFloor);
}

/** Confidence threshold the top-1 probability must reach for the boss to act. */
export function tau(w: number): number {
  return Math.max(PREDICTIVE.tauFloor, PREDICTIVE.tauBase - PREDICTIVE.tauSlope * clampW(w));
}

/** Probability of a deliberate error (acting on a wrong class). */
export function epsilon(w: number): number {
  return PREDICTIVE.epsilonBase * (1 - clampW(w));
}

/** Anticipation lead, as a fraction. */
export function lead(w: number): number {
  return clampW(w);
}

/** Weight multiplier for the tilt counter. */
export function weightMult(w: number): number {
  return 1 + PREDICTIVE.weightMultSlope * clampW(w);
}

/** Maximum hold duration in ms. */
export function holdMaxMs(w: number): number {
  return PREDICTIVE.holdBaseMs + PREDICTIVE.holdSlopeMs * clampW(w);
}
