import { describe, it, expect } from 'vitest';
import type { ProfileReading, ReadingStatus } from '../../profile/profileReading';
import type { SkillId } from '../../profile/types';
import { featureVector } from './features';

function reading(skill: SkillId, status: ReadingStatus, domain: number | null, exposure = 10): ProfileReading {
  return { skill, clock: 'trait', domain, confidence: 0.5, exposure, status };
}

const NO_STATUS = { status: false, exposure: false };
const WITH_STATUS = { status: true, exposure: false };

describe('featureVector', () => {
  it('defined reading -> [d, 0, 0]', () => {
    expect(featureVector([reading('punish', 'defined', 0.4)], WITH_STATUS)).toEqual([0.4, 0, 0]);
  });

  it('insufficient -> [0, 0, 1]; absent -> [0, 1, 0]', () => {
    expect(featureVector([reading('weapon_repertoire', 'insufficient', null)], WITH_STATUS)).toEqual([0, 0, 1]);
    expect(featureVector([reading('weapon_repertoire', 'absent', null)], WITH_STATUS)).toEqual([0, 1, 0]);
  });

  it('status:false keeps only the domains (0 when not defined)', () => {
    const rs = [reading('punish', 'defined', 0.4), reading('distance', 'insufficient', null), reading('patience', 'defined', 0.9)];
    expect(featureVector(rs, NO_STATUS)).toEqual([0.4, 0, 0.9]);
  });

  it('exposure:true appends ln(1 + exposure) to each dimension block, in reading order', () => {
    const rs = [reading('punish', 'defined', 0.4, 3), reading('distance', 'absent', null, 0)];
    expect(featureVector(rs, { status: true, exposure: true })).toEqual([0.4, 0, 0, Math.log(4), 0, 1, 0, 0]);
    expect(featureVector(rs, { status: false, exposure: true })).toEqual([0.4, Math.log(4), 0, 0]);
  });

  it('a defined reading with a null domain (non-entropy, defensive) still maps to d = 0, never NaN', () => {
    expect(featureVector([reading('punish', 'defined', null)], WITH_STATUS)).toEqual([0, 0, 0]);
  });
});
