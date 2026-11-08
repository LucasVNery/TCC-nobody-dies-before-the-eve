// src/enemy/wisdom.ts
import { readProfile } from '../profile/profileReading';
import type { ProfileView } from '../profile/profileView';

export type WisdomTierId = 'incompetente' | 'desatento' | 'espertinho' | 'astuto' | 'sabio';

export interface WisdomTier {
  id: WisdomTierId;
  label: string;
  min: number;
}

export const WISDOM_TIERS: readonly WisdomTier[] = [
  { id: 'incompetente', label: 'Incompetente', min: 0 },
  { id: 'desatento', label: 'Desatento', min: 0.15 },
  { id: 'espertinho', label: 'Espertinho', min: 0.35 },
  { id: 'astuto', label: 'Astuto', min: 0.55 },
  { id: 'sabio', label: 'Sábio', min: 0.75 },
];

/** Mean over the six skills (trait clock) of the confidence; an 'insufficient' skill counts 0. Result in [0,1]. */
export function computeWisdom(view: ProfileView): number {
  const readings = readProfile(view, 'trait');
  if (readings.length === 0) return 0;
  let sum = 0;
  for (const r of readings) sum += r.status === 'insufficient' ? 0 : r.confidence;
  return Math.min(1, Math.max(0, sum / readings.length));
}

/** Enemy kinds named in the `encounter.enemy_wisdom` log event. */
export type EnemyTypeId = 'assaltante' | 'arqueiro';

/**
 * The logged enemy type of a controller: its `variant` when it is the archer, otherwise the Assaltante
 * (the controllers that have no variant field, as the Assaltante today, default to it).
 */
export function enemyTypeOf(enemy: object): EnemyTypeId {
  return (enemy as { variant?: unknown }).variant === 'arqueiro' ? 'arqueiro' : 'assaltante';
}

/** Highest tier whose min <= w; w is clamped to [0,1]. */
export function wisdomTier(w: number): WisdomTier {
  const c = Math.min(1, Math.max(0, Number.isNaN(w) ? 0 : w));
  let tier = WISDOM_TIERS[0];
  for (const t of WISDOM_TIERS) if (t.min <= c) tier = t;
  return tier;
}
