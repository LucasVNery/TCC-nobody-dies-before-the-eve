// src/experiments/v02/cumulative.ts
// The profile after the first k runs of evidence, rebuilt from the log (V1, V4, V5, V9).
import { readProfile, type ProfileReading } from '../../profile/profileReading';
import { orderEvents, rebuildProfileWithStats } from '../../telemetry/replay';
import type { LoggedEvent } from '../../telemetry/schema';

/** obs.* that add evidence (as opposed to obs.boundary / obs.reset); same set as the V0.1 windowValues. */
const EVIDENCE_TYPES: ReadonlySet<string> = new Set(['obs.record', 'obs.outcome', 'obs.action', 'obs.defense']);

/**
 * Entry k-1 = trait-clock reading (PROFILE_SKILLS order) after the first k evidence runs, for
 * k = 1..min(maxK, evidence runs). An evidence run is a run_idx with at least one evidence obs.* and not in
 * `emptyRuns`; truncated runs count. Never padded: fewer evidence runs give fewer entries.
 *
 * Entry k replays the player's obs.* whose run_idx <= the k-th evidence run_idx (in global order, so an
 * abandoned run's closing boundary logged by a later session is kept), together with every session.start
 * of the player (ordering only: the replay ignores non-obs events), plus one synthetic room fold when
 * evidence is still pending — the same final fold the V0.1 run windows apply.
 */
export function cumulativeReadings(
  events: readonly LoggedEvent[],
  playerId: string,
  emptyRuns: readonly number[],
  maxK: number,
): ProfileReading[][] {
  const ordered = orderEvents(events.filter((e) => e.player_id === playerId));
  const starts = ordered.filter((e) => e.type === 'session.start');
  const obs = ordered.filter((e) => e.type.startsWith('obs.'));
  const evidenceRuns = evidenceRunsOf(obs, emptyRuns);

  const out: ProfileReading[][] = [];
  const kMax = Math.min(Math.max(0, Math.floor(maxK)), evidenceRuns.length);
  for (let k = 1; k <= kMax; k++) {
    const lastRun = evidenceRuns[k - 1];
    const prefix = obs.filter((e) => e.run_idx <= lastRun);
    const acc = rebuildProfileWithStats([...starts, ...withFinalFold(prefix)], playerId).accumulator;
    out.push(readProfile(acc, 'trait'));
  }
  return out;
}

/** Ascending run_idx of the player's evidence runs (evidence obs.*, not in `emptyRuns`; truncated runs count). */
export function evidenceRuns(events: readonly LoggedEvent[], playerId: string, emptyRuns: readonly number[]): number[] {
  return evidenceRunsOf(events.filter((e) => e.player_id === playerId), emptyRuns);
}

function evidenceRunsOf(events: readonly LoggedEvent[], emptyRuns: readonly number[]): number[] {
  const empty = new Set(emptyRuns);
  const runs = new Set<number>();
  for (const e of events) if (EVIDENCE_TYPES.has(e.type) && !empty.has(e.run_idx)) runs.add(e.run_idx);
  return [...runs].sort((a, b) => a - b);
}

/**
 * Reimplementation of the V0.1 windowValues final fold (not exported there; V0.1 stays untouched):
 * evidence after the last room boundary (or reset) stays pending until a fold, so one synthetic room
 * boundary is appended after the last event; none when nothing is pending (no double fold).
 */
function withFinalFold(ordered: readonly LoggedEvent[]): LoggedEvent[] {
  let pending = false;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const e = ordered[i];
    if ((e.type === 'obs.boundary' && e.kind === 'room') || e.type === 'obs.reset') break;
    if (EVIDENCE_TYPES.has(e.type)) {
      pending = true;
      break;
    }
  }
  if (!pending) return [...ordered];
  const last = ordered[ordered.length - 1];
  const fold: LoggedEvent = {
    v: last.v,
    seq: last.seq + 1,
    t_ms: last.t_ms,
    player_id: last.player_id,
    session_id: last.session_id,
    run_idx: last.run_idx,
    room_idx: last.room_idx,
    enc_idx: last.enc_idx,
    type: 'obs.boundary',
    kind: 'room',
  };
  return [...ordered, fold];
}
