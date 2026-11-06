// src/profile/profileReading.ts
import type { SkillId, Clock } from './types';
import { PROFILE_SKILLS, type ProfileView } from './profileView';

/** Minimum effective (decayed) evidence before an entropy skill's domain is trusted. */
export const MIN_EFFECTIVE_EVIDENCE = 8;

export const ENTROPY_SKILLS: readonly SkillId[] = ['weapon_repertoire', 'action_repertoire', 'defensive_repertoire'];

export type ReadingStatus = 'defined' | 'insufficient' | 'absent';

export interface ProfileReading {
  skill: SkillId;
  clock: Clock;
  domain: number | null;
  confidence: number;
  exposure: number;
  status: ReadingStatus;
}

/**
 * A null domain means two different things (V0.1 LEITURA.md): too little evidence ('insufficient')
 * or enough evidence but a single label, so no variety to measure ('absent'). The reading keeps them apart
 * and never changes the domain number when the status is 'defined'.
 */
export function readSkill(view: ProfileView, skill: SkillId, clock: Clock): ProfileReading {
  const exposure = view.sampleSize(skill, clock);
  const confidence = view.confidence(skill, clock);
  const domain = view.domain(skill, clock);
  const base = { skill, clock, confidence, exposure };

  if (ENTROPY_SKILLS.includes(skill)) {
    if (exposure < MIN_EFFECTIVE_EVIDENCE) return { ...base, domain: null, status: 'insufficient' };
    if (domain === null) return { ...base, domain: null, status: 'absent' };
    return { ...base, domain, status: 'defined' };
  }
  if (exposure === 0) return { ...base, domain: null, status: 'insufficient' };
  return { ...base, domain, status: 'defined' };
}

export function readProfile(view: ProfileView, clock: Clock): ProfileReading[] {
  return PROFILE_SKILLS.map((skill) => readSkill(view, skill, clock));
}
