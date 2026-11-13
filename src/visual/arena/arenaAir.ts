// Pure module (no phaser): the arena's "light and air" (spec rework-visual-epico §5.6): golden dust floating
// slowly, very faint diagonal light shafts and a light vignette, all in screen space. The boss room gets warmer
// light and more contrast (a stronger, warmer vignette at the edges; nothing is tinted over the fight itself).
// Presentation only: motion is a function of wall time, never of the simulation; the dust layout comes from its
// own fixed-seed rng (createFloorRng), never the game PRNG or Math.random.
import { createFloorRng } from '../floor/floorSeed';

export const AIR = {
  dust: {
    count: 34,
    /** Motes wrap this far past the screen edge, so none pops in or out on screen. */
    margin: 12,
    minSpeed: 4,
    /** px per second: slow enough to read as floating. */
    maxSpeed: 12,
    /** Sideways sway amplitude in px; its period is at least 2π s, so it adds at most this many px per second. */
    swayPx: 6,
    minAlpha: 0.12,
    maxBaseAlpha: 0.24,
    /** Hard cap on any mote, boss room included: well under spec §4.6's 0.5 over an active telegraph. */
    maxAlpha: 0.32,
    minRadius: 1,
    maxRadius: 2.4,
    /** Fraction of the world camera's scroll a mote follows: a little depth, far less than the floor. */
    minParallax: 0.12,
    maxParallax: 0.35,
  },
  shaft: {
    /** Room and boss alphas of the brightest moment of a shaft; additive light over the scene. */
    roomAlpha: 0.045,
    bossAlpha: 0.07,
    maxAlpha: 0.08,
  },
  vignette: {
    roomAlpha: 0.14,
    bossAlpha: 0.26,
    maxAlpha: 0.3,
    /** Dusk violet at the edges of an ordinary room; warm umber in the boss room. */
    roomColor: 0x2a2238,
    bossColor: 0x3a1a0c,
  },
  /** Warm amber the boss room's light leans toward (not a function colour: it never fills a ground area). */
  bossWarm: 0xffa04a,
  /** Boss dust is a little denser in light. */
  bossDustScale: 1.15,
  /** Time constant of the light easing between an ordinary room and the boss room. */
  bossMixTauMs: 900,
} as const;

export interface DustMote {
  /** Start position as a fraction of the screen. */
  u: number;
  v: number;
  /** Velocity, px per second (upward and a little to the right: warm air rising). */
  vx: number;
  vy: number;
  swayPeriodMs: number;
  swayPhase: number;
  twinklePeriodMs: number;
  twinklePhase: number;
  baseAlpha: number;
  radius: number;
  parallax: number;
}

const DUST_SEED = 0xd057a1;
const TAU = Math.PI * 2;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Mixes two 0xRRGGBB colours channel by channel. */
export function mixColor(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  let out = 0;
  for (const shift of [16, 8, 0]) {
    out |= Math.round(lerp((a >> shift) & 255, (b >> shift) & 255, k)) << shift;
  }
  return out >>> 0;
}

/** The dust motes: always the same set (fixed seed), spread over the screen (positions are screen fractions). */
export function createDust(count: number = AIR.dust.count): DustMote[] {
  const rng = createFloorRng(DUST_SEED);
  const d = AIR.dust;
  const motes: DustMote[] = [];
  for (let i = 0; i < count; i++) {
    // Stratified across the width so the motes never bunch on one side.
    const u = (i + rng()) / count;
    const v = rng();
    const speed = lerp(d.minSpeed, d.maxSpeed, rng());
    const angle = -Math.PI / 2 + 0.35 + (rng() - 0.5) * 0.7; // mostly up, leaning right
    motes.push({
      u,
      v,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      swayPeriodMs: lerp(7000, 12000, rng()),
      swayPhase: rng() * TAU,
      twinklePeriodMs: lerp(2600, 5200, rng()),
      twinklePhase: rng() * TAU,
      baseAlpha: lerp(d.minAlpha, d.maxBaseAlpha, rng()),
      radius: lerp(d.minRadius, d.maxRadius, rng()),
      parallax: lerp(d.minParallax, d.maxParallax, rng()),
    });
  }
  return motes;
}

function wrap(value: number, size: number, margin: number): number {
  const span = size + 2 * margin;
  return ((((value + margin) % span) + span) % span) - margin;
}

/** Screen position of a mote at wall time `tMs`; `scroll` is the world camera's scroll (parallax). */
export function dustPosition(
  m: DustMote,
  tMs: number,
  width: number,
  height: number,
  scroll: { x: number; y: number } = { x: 0, y: 0 },
): { x: number; y: number } {
  const s = tMs / 1000;
  const sway = AIR.dust.swayPx * Math.sin((tMs / m.swayPeriodMs) * TAU + m.swayPhase);
  const x = m.u * width + m.vx * s + sway - scroll.x * m.parallax;
  const y = m.v * height + m.vy * s - scroll.y * m.parallax;
  return { x: wrap(x, width, AIR.dust.margin), y: wrap(y, height, AIR.dust.margin) };
}

/**
 * A mote's alpha: a slow twinkle while flashes are on, a steady glow with flashes off (the comfort option turns
 * off pulsing light). `scale` is the room's dust light (airLight). Never above AIR.dust.maxAlpha.
 */
export function dustAlpha(m: DustMote, tMs: number, flashes: boolean, scale: number): number {
  const twinkle = flashes ? 0.6 + 0.4 * (0.5 + 0.5 * Math.sin((tMs / m.twinklePeriodMs) * TAU + m.twinklePhase)) : 0.8;
  return Math.min(AIR.dust.maxAlpha, Math.max(0, m.baseAlpha * twinkle * scale));
}

export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * The light shafts: three long bands from above the top edge to below the bottom edge, leaning down-right (light
 * from the upper left), wider at the bottom. Corners in order top-left, top-right, bottom-right, bottom-left.
 */
export function lightShafts(width: number, height: number): ScreenPoint[][] {
  const bands = [
    { top: 0.1, w: 70 },
    { top: 0.38, w: 110 },
    { top: 0.66, w: 60 },
  ];
  const lean = height * 0.55;
  const y0 = -20;
  const y1 = height + 20;
  return bands.map(({ top, w }) => {
    const x = top * width;
    const spread = w * 1.6;
    return [
      { x, y: y0 },
      { x: x + w, y: y0 },
      { x: x + lean + spread, y: y1 },
      { x: x + lean, y: y1 },
    ];
  });
}

/** Alpha of shaft `i`: breathes slowly while flashes are on; steady at `base` with flashes off. */
export function shaftAlpha(i: number, tMs: number, flashes: boolean, base: number): number {
  const a = flashes ? base * (0.7 + 0.3 * Math.sin((tMs / (8000 + 1700 * i)) * TAU + i * 2.1)) : base;
  return Math.min(AIR.shaft.maxAlpha, Math.max(0, a));
}

export interface AirLight {
  dustColor: number;
  /** Multiplier of every mote's alpha. */
  dustAlpha: number;
  shaftColor: number;
  shaftAlpha: number;
  vignetteColor: number;
  vignetteAlpha: number;
}

/**
 * The room's light: the theme's light colour in an ordinary room (`bossMix` 0); warmer, brighter shafts and a
 * stronger warm vignette in the boss room (`bossMix` 1, eased in by approachMix).
 */
export function airLight(themeLight: number, bossMix: number): AirLight {
  const k = Math.min(1, Math.max(0, bossMix));
  const v = AIR.vignette;
  return {
    dustColor: mixColor(themeLight, AIR.bossWarm, 0.6 * k),
    dustAlpha: lerp(1, AIR.bossDustScale, k),
    shaftColor: mixColor(themeLight, AIR.bossWarm, 0.7 * k),
    shaftAlpha: Math.min(AIR.shaft.maxAlpha, lerp(AIR.shaft.roomAlpha, AIR.shaft.bossAlpha, k)),
    vignetteColor: mixColor(v.roomColor, v.bossColor, k),
    vignetteAlpha: Math.min(v.maxAlpha, lerp(v.roomAlpha, v.bossAlpha, k)),
  };
}

/**
 * Eases the boss-light mix toward `target` over wall time; a zero, negative or non-finite delta (a stalled or
 * odd frame) leaves it unchanged.
 */
export function approachMix(current: number, target: number, dtMs: number, tauMs: number = AIR.bossMixTauMs): number {
  if (!(dtMs > 0) || !Number.isFinite(dtMs)) return current;
  const next = current + (target - current) * (1 - Math.exp(-dtMs / tauMs));
  return Math.abs(target - next) < 1e-3 ? target : next;
}
