/** Tint of the player sprite: the raised guard (block and parry alike) is blue, the dash i-frames green. */
export const BLOCK_TINT = 0x4fc3f7;
export const INVULNERABLE_TINT = 0x8bc34a;
const NEUTRAL_TINT = 0xffffff;

export function playerTint(s: { blocking: boolean; invulnerable: boolean }): number {
  if (s.invulnerable) return INVULNERABLE_TINT;
  return s.blocking ? BLOCK_TINT : NEUTRAL_TINT;
}
