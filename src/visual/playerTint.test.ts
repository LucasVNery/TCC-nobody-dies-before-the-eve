import { describe, it, expect } from 'vitest';
import { playerTint, BLOCK_TINT, INVULNERABLE_TINT } from './playerTint';

describe('playerTint', () => {
  it('is blue while blocking and neutral otherwise', () => {
    expect(playerTint({ blocking: true, invulnerable: false })).toBe(BLOCK_TINT);
    expect(playerTint({ blocking: false, invulnerable: false })).toBe(0xffffff);
  });
  it('the dash i-frames win over the guard', () => {
    expect(playerTint({ blocking: true, invulnerable: true })).toBe(INVULNERABLE_TINT);
  });
});
