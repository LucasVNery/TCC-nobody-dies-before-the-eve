// Boss plan: confirmed habits (closed runs) combined with provisional ones (run in progress), keep the top-N.
import { BOSS_CONFIG, type BossConfig } from './bossConfig';
import type { HabitEvidence } from './habitEvidence';
import { evaluateHabits, evaluateProvisional, type ConfidenceSource } from './habits';
import type { BossAdaptRecord, BossPlan, HabitId } from './types';

const zeroLevels = (): BossPlan['levels'] => ({ far: 0, passive_defense: 0, dodge_abuse: 0, retreat_only: 0, reflex_dash: 0 });
const ORDER: readonly HabitId[] = ['far', 'passive_defense', 'dodge_abuse', 'retreat_only', 'reflex_dash'];

export function planBoss(
  evidence: Pick<HabitEvidence, 'runs'>,
  profile: ConfidenceSource,
  cfg: BossConfig = BOSS_CONFIG,
): BossPlan {
  const levels = zeroLevels();
  const runs = evidence.runs();
  const confirmed = evaluateHabits(runs, profile, cfg);
  const provisional = evaluateProvisional(runs, cfg);
  const candidates: BossAdaptRecord[] = [];
  ORDER.forEach((habit, i) => {
    const c = confirmed[i]!;
    const p = provisional[i]!;
    const confirmedLevel = c.valid ? c.level : 0;
    if (p.valid && p.level > confirmedLevel) {
      candidates.push({
        habit, level: p.level, runs_qualifying: p.qualifying, runs_window: p.windowRuns,
        confidence: c.confidence ?? p.confidence, active: true, provisional: true,
      });
    } else if (c.valid) {
      candidates.push({
        habit, level: c.level, runs_qualifying: c.qualifying, runs_window: c.windowRuns,
        confidence: c.confidence, active: true, provisional: false,
      });
    }
  });
  // Level descending; ties keep HabitId order (sort is stable).
  const records = candidates.sort((a, b) => b.level - a.level).slice(0, cfg.maxActive);
  for (const r of records) levels[r.habit] = r.level;
  return { gateOpen: true, levels, records };
}
