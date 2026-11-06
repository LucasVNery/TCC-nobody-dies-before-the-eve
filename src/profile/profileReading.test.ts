import { describe, it, expect } from 'vitest';
import { readSkill, readProfile, MIN_EFFECTIVE_EVIDENCE, ENTROPY_SKILLS } from './profileReading';
import { PROFILE_SKILLS, type ProfileView } from './profileView';
import { ProfileAccumulator } from './profileAccumulator';

function fake(domain: number | null, sampleSize: number, confidence = 0.4): ProfileView {
  return {
    domain: () => domain,
    confidence: () => confidence,
    deficit: () => (domain === null ? null : 1 - domain),
    omission: () => null,
    sampleSize: () => sampleSize,
  };
}

describe('readSkill (entropy skills)', () => {
  it('exposes the evidence floor and the three entropy skills', () => {
    expect(MIN_EFFECTIVE_EVIDENCE).toBe(8);
    expect([...ENTROPY_SKILLS]).toEqual(['weapon_repertoire', 'action_repertoire', 'defensive_repertoire']);
  });

  it('below the floor is insufficient with a null domain, keeping the exposure', () => {
    const r = readSkill(fake(0.7, 7.9), 'weapon_repertoire', 'trait');
    expect(r).toMatchObject({ status: 'insufficient', domain: null, exposure: 7.9 });
  });

  it('at the floor with 2+ labels is defined and keeps the view domain', () => {
    const r = readSkill(fake(0.7, 8.0), 'action_repertoire', 'state');
    expect(r).toMatchObject({ status: 'defined', domain: 0.7, exposure: 8, clock: 'state', skill: 'action_repertoire' });
  });

  it('plenty of evidence but a single label is absent, not insufficient', () => {
    expect(readSkill(fake(null, 20), 'defensive_repertoire', 'trait')).toMatchObject({ status: 'absent', domain: null });
  });

  it('no evidence at all is insufficient', () => {
    expect(readSkill(fake(null, 0), 'weapon_repertoire', 'trait')).toMatchObject({ status: 'insufficient', domain: null });
  });
});

describe('readSkill (ratio skills)', () => {
  it.each(['punish', 'distance', 'patience'])('%s with no sample is insufficient', (skill) => {
    expect(readSkill(fake(0.5, 0, 0), skill, 'trait')).toMatchObject({ status: 'insufficient', domain: null, exposure: 0 });
  });

  it.each(['punish', 'distance', 'patience'])('%s with a small sample is defined using the prior domain', (skill) => {
    const r = readSkill(fake(0.6, 3, 0.23), skill, 'trait');
    expect(r).toMatchObject({ status: 'defined', domain: 0.6, confidence: 0.23, exposure: 3 });
  });
});

describe('readProfile', () => {
  it('returns one reading per skill in PROFILE_SKILLS order and does not mutate the accumulator', () => {
    const acc = new ProfileAccumulator();
    acc.recordOutcome('punish', 'taken');
    acc.recordAction('light', 'bow');
    const a = readProfile(acc, 'trait');
    const b = readProfile(acc, 'trait');
    expect(a).toHaveLength(6);
    expect(a.map((r) => r.skill)).toEqual([...PROFILE_SKILLS]);
    expect(b).toEqual(a);
  });

  it('is equivalent to the offline domain whenever the status is defined', () => {
    const acc = new ProfileAccumulator();
    const types = ['light', 'heavy'] as const;
    const weapons = ['sword_shield', 'bow', 'heavy_weapon'];
    for (let i = 0; i < 50; i++) {
      acc.recordAction(types[i % 2], weapons[i % 3]);
      if (i % 10 === 9) { acc.applyEncounterBoundary(); acc.applyRoomBoundary(); }
    }
    for (const skill of ['weapon_repertoire', 'action_repertoire'] as const) {
      for (const clock of ['trait', 'state'] as const) {
        const r = readSkill(acc, skill, clock);
        if (acc.sampleSize(skill, clock) >= MIN_EFFECTIVE_EVIDENCE) {
          expect(r.status).toBe('defined');
          expect(r.domain).toBe(acc.domain(skill, clock));
        }
      }
    }
    expect(readSkill(acc, 'weapon_repertoire', 'trait').status).toBe('defined');
  });
});
