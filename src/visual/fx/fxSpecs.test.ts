import { describe, expect, it } from 'vitest';
import { FX_IDS, type FxId } from './fxTable';
import { FX_COLORS, particleSpec } from './fxSpecs';

const WITH_PARTICLES: FxId[] = [
  'block', 'parry', 'hit_light', 'hit_heavy', 'enemy_death', 'dodge', 'perfect_dodge', 'guard_break',
  'item_pickup', 'item_use_heal', 'item_use_power', 'item_use_bomb', 'player_hurt', 'player_death', 'boss_pulse',
];

describe('particleSpec', () => {
  it('has a burst for every impact-like cue and none for the others', () => {
    for (const id of FX_IDS) {
      const spec = particleSpec(id, 1);
      if (WITH_PARTICLES.includes(id)) expect(spec, id).not.toBeNull();
      else expect(spec, id).toBeNull();
    }
  });

  it('grows with the level and never passes 60 particles', () => {
    for (const id of WITH_PARTICLES) {
      const [a, b, c] = ([1, 2, 3] as const).map((l) => particleSpec(id, l)!.count);
      expect(b, id).toBeGreaterThanOrEqual(a);
      expect(c, id).toBeGreaterThan(a);
      expect(c, id).toBeLessThanOrEqual(60);
    }
  });

  it('keeps the function colours', () => {
    expect(particleSpec('block', 1)!.color).toBe(0x4fc3f7);
    expect(particleSpec('parry', 3)!.color).toBe(0xe1f5fe);
    expect(particleSpec('enemy_death', 2)!.color).toBe(0xffd54f);
    expect(particleSpec('perfect_dodge', 2)!.color).toBe(0xffd54f);
    expect(particleSpec('player_hurt', 2)!.color).toBe(0xff5252);
    expect(FX_COLORS).toMatchObject({ block: 0x4fc3f7, parry: 0xe1f5fe, gold: 0xffd54f, hurt: 0xff5252 });
  });

  it('has sane ranges', () => {
    for (const id of WITH_PARTICLES) {
      const s = particleSpec(id, 2)!;
      expect(s.speed[0]).toBeLessThanOrEqual(s.speed[1]);
      expect(s.lifeMs[0]).toBeGreaterThan(0);
      expect(s.lifeMs[1]).toBeLessThanOrEqual(1200);
      expect(s.size[0]).toBeGreaterThan(0);
    }
  });
});
