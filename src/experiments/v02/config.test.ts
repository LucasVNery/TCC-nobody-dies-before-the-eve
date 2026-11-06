import { describe, it, expect } from 'vitest';
import { DEFAULT_HUMANIZER } from '../v0/humanizer';
import { STYLE_IDS } from '../v0/styles';
import { DEFAULT_V02, NOISY_HUMANIZER, V02_OFFICIAL_SEED } from './config';

describe('V0.2 config', () => {
  it('the noisy humanizer doubles reaction sd, lapses and aim noise, keeping the mean reaction (R3)', () => {
    expect(NOISY_HUMANIZER).toEqual({ reactionMeanMs: 250, reactionSdMs: 120, lapseProb: 0.1, aimNoiseRad: 0.1 });
    expect(NOISY_HUMANIZER.reactionMeanMs).toBe(DEFAULT_HUMANIZER.reactionMeanMs);
  });

  it('defaults: official seed, every style, 20 players x 30 runs, 10 runs per session, 600 s cap (R2)', () => {
    expect(DEFAULT_V02).toEqual({
      seed: V02_OFFICIAL_SEED,
      styles: STYLE_IDS,
      playersPerStyle: 20,
      runsPerPlayer: 30,
      runsPerSession: 10,
      runCapMs: 600_000,
    });
  });
});
