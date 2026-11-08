import { ELITE } from '../combat/eliteDefs';
import { ATTACK_REACH } from '../combat/movementDefs';

/** Enemy tuning derived from wisdom W and kiting level k. Pure data, no Phaser. */
export interface EnemyTuning {
  patternPauseMs: number;
  chaseSpeedMult: number;
  lungeWeightMult: number;
  lungeCooldownScale: number;
}

/** Exact 0.0.7 values: what W = 0 must produce. */
export const NEUTRAL_TUNING: EnemyTuning = {
  patternPauseMs: ELITE.patternPauseMs,
  chaseSpeedMult: 1,
  lungeWeightMult: 1,
  lungeCooldownScale: 1,
};

export const PRESSURE_CONFIG = {
  pauseMinMs: 400,
  pauseAtMaxMs: 480,
  chaseBase: 0.10,
  chaseKiting: 0.15,
  chaseMaxMult: 1.25,
  lungeWeightKiting: 0.6,
  lungeCooldownKiting: 0.4,
  lungeCooldownFloorMs: 3000,
  /** Distance beyond ATTACK_REACH + margin counts as kiting. */
  kitingMargin: 30,
  kitingRisePerS: 0.25,
  kitingDecayPerS: 0.5,
} as const;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function tuningFor(w: number, k: number): EnemyTuning {
  const W = clamp01(w);
  const K = clamp01(k);
  const c = PRESSURE_CONFIG;
  const pauseSlope = NEUTRAL_TUNING.patternPauseMs - c.pauseAtMaxMs; // 220
  return {
    patternPauseMs: Math.max(c.pauseMinMs, NEUTRAL_TUNING.patternPauseMs - pauseSlope * W),
    chaseSpeedMult: Math.min(c.chaseMaxMult, 1 + c.chaseBase * W + c.chaseKiting * W * K),
    lungeWeightMult: 1 + c.lungeWeightKiting * W * K,
    lungeCooldownScale: 1 - c.lungeCooldownKiting * W * K,
  };
}

/** Tracks how persistently the player stays out of melee reach. level in [0,1]. */
export class KitingDetector {
  private _level = 0;

  step(stepMs: number, distance: number): void {
    if (!Number.isFinite(stepMs) || stepMs <= 0 || Number.isNaN(distance)) return;
    const dt = stepMs / 1000;
    const c = PRESSURE_CONFIG;
    const delta = distance > ATTACK_REACH + c.kitingMargin ? c.kitingRisePerS * dt : -c.kitingDecayPerS * dt;
    this._level = clamp01(this._level + delta);
  }

  get level(): number {
    return this._level;
  }

  reset(): void {
    this._level = 0;
  }
}
