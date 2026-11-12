// src/visual/fx/screenFxModel.ts
// Timing of the full-screen effects (hurt vignette, low-health pulse, parry flash). Pure: the view only applies it.
import { FX_COLORS } from './fxSpecs';

export interface ScreenFxState {
  /** Red vignette at the screen edges. */
  vignetteAlpha: number;
  /** Full-screen flash; always 0 when the player turned flashes off. */
  flashAlpha: number;
  flashColor: number;
  /** Thin frame at the screen border that stands in for the flash when flashes are off. */
  edgeAlpha: number;
  edgeColor: number;
}

const HURT = { alpha: 0.5, ms: 350 } as const;
const DEATH = { alpha: 0.6, ms: 900 } as const;
const PARRY = { alpha: 0.25, ms: 120 } as const;
const EDGE_ALPHA = 0.9;
const LOW_HP = { below: 0.25, min: 0.15, max: 0.35, periodMs: 1100 } as const;

/** Linear fade from `peak` at `startMs` to 0 after `ms`. */
function fade(nowMs: number, startMs: number, peak: number, ms: number): number {
  const t = (nowMs - startMs) / ms;
  return t < 0 || t >= 1 ? 0 : peak * (1 - t);
}

export class ScreenFxModel {
  private hurtAt = -Infinity;
  private deathAt = -Infinity;
  private parryAt = -Infinity;

  hurt(nowMs: number): void {
    this.hurtAt = nowMs;
  }

  /**
   * The logic starts the next run in the same step the player dies, so this fades over the new run's first moments.
   * The death screen of stage 2 is what will hold it.
   */
  death(nowMs: number): void {
    this.deathAt = nowMs;
  }

  parry(nowMs: number): void {
    this.parryAt = nowMs;
  }

  /** `hpFraction` is hp / max hp; `flashes` is the player's comfort option. */
  state(nowMs: number, hpFraction: number, flashes: boolean): ScreenFxState {
    let vignette = Math.max(fade(nowMs, this.hurtAt, HURT.alpha, HURT.ms), fade(nowMs, this.deathAt, DEATH.alpha, DEATH.ms));
    if (hpFraction > 0 && hpFraction < LOW_HP.below) {
      const wave = 0.5 + 0.5 * Math.sin((nowMs / LOW_HP.periodMs) * Math.PI * 2);
      vignette = Math.max(vignette, LOW_HP.min + (LOW_HP.max - LOW_HP.min) * wave);
    }
    const parry = fade(nowMs, this.parryAt, 1, PARRY.ms);
    return {
      vignetteAlpha: vignette,
      flashAlpha: flashes ? parry * PARRY.alpha : 0,
      flashColor: FX_COLORS.parry,
      edgeAlpha: flashes ? 0 : parry > 0 ? Math.max(0.25, parry * EDGE_ALPHA) : 0,
      edgeColor: FX_COLORS.parry,
    };
  }
}
