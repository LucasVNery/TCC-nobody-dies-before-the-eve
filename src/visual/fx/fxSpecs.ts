// src/visual/fx/fxSpecs.ts
// Tuning of the particle bursts, one place for every cue (spec rework-visual-epico §5.1: intensity in a single file).
import type { FxId } from './fxTable';
import type { ParticleSpec } from './particles';

/** Function colours: they mean the same thing in every room. */
export const FX_COLORS = {
  block: 0x4fc3f7,
  parry: 0xe1f5fe,
  gold: 0xffd54f,
  hurt: 0xff5252,
  spark: 0xfff3c4,
  dust: 0xd7ccc8,
  heal: 0x66bb6a,
  power: 0xba68c8,
  bomb: 0xff7043,
  boss: 0xffb74d,
} as const;

const FULL = Math.PI * 2;

/** Level-1 bursts. Levels 2 and 3 only add particles (LEVEL_COUNT), never speed, so a telegraph stays readable. */
const BASE: Partial<Record<FxId, ParticleSpec>> = {
  hit_light: { count: 8, speed: [90, 240], lifeMs: [140, 280], size: [1.5, 3], color: FX_COLORS.spark, spreadRad: 1.6, gravity: 300, drag: 3 },
  hit_heavy: { count: 12, speed: [120, 340], lifeMs: [180, 380], size: [2, 4], color: FX_COLORS.gold, spreadRad: 1.9, gravity: 300, drag: 3 },
  enemy_death: { count: 22, speed: [30, 150], lifeMs: [500, 1100], size: [2, 4.5], color: FX_COLORS.gold, spreadRad: FULL, gravity: -90, drag: 1.5 },
  player_hurt: { count: 9, speed: [80, 220], lifeMs: [180, 360], size: [2, 3.5], color: FX_COLORS.hurt, spreadRad: 2.2, gravity: 350, drag: 3 },
  player_death: { count: 20, speed: [40, 190], lifeMs: [500, 1100], size: [2, 4.5], color: FX_COLORS.hurt, spreadRad: FULL, gravity: 120, drag: 1.5 },
  block: { count: 8, speed: [110, 260], lifeMs: [120, 260], size: [1.5, 3], color: FX_COLORS.block, spreadRad: 1.8, gravity: 250, drag: 4 },
  parry: { count: 10, speed: [160, 380], lifeMs: [200, 420], size: [2, 4], color: FX_COLORS.parry, spreadRad: FULL, gravity: 0, drag: 4 },
  dodge: { count: 6, speed: [20, 70], lifeMs: [220, 420], size: [2, 4], color: FX_COLORS.dust, spreadRad: FULL, gravity: -30, drag: 3 },
  perfect_dodge: { count: 10, speed: [60, 190], lifeMs: [260, 520], size: [2, 3.5], color: FX_COLORS.gold, spreadRad: FULL, gravity: -60, drag: 3 },
  guard_break: { count: 14, speed: [130, 330], lifeMs: [220, 460], size: [2, 4.5], color: FX_COLORS.block, spreadRad: FULL, gravity: 380, drag: 2.5 },
  item_pickup: { count: 8, speed: [40, 130], lifeMs: [300, 600], size: [1.5, 3], color: FX_COLORS.gold, spreadRad: 1.2, gravity: -150, drag: 2 },
  item_use_heal: { count: 12, speed: [30, 110], lifeMs: [400, 800], size: [2, 3.5], color: FX_COLORS.heal, spreadRad: 1.4, gravity: -170, drag: 2 },
  item_use_power: { count: 12, speed: [50, 150], lifeMs: [400, 800], size: [2, 3.5], color: FX_COLORS.power, spreadRad: FULL, gravity: -110, drag: 2 },
  item_use_bomb: { count: 22, speed: [150, 430], lifeMs: [250, 600], size: [2.5, 5], color: FX_COLORS.bomb, spreadRad: FULL, gravity: 200, drag: 3 },
  boss_pulse: { count: 10, speed: [50, 150], lifeMs: [300, 650], size: [2, 4], color: FX_COLORS.boss, spreadRad: FULL, gravity: -80, drag: 2 },
};

const LEVEL_COUNT = { 1: 1, 2: 1.6, 3: 2.4 } as const;
const MAX_PARTICLES = 60;

/** The burst of a cue at a level, or null for cues drawn another way (slashes, telegraphs, the stamina icon). */
export function particleSpec(id: FxId, level: 1 | 2 | 3): ParticleSpec | null {
  const base = BASE[id];
  if (!base) return null;
  return { ...base, count: Math.min(MAX_PARTICLES, Math.round(base.count * LEVEL_COUNT[level])) };
}
