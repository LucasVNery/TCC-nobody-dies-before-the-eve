// src/experiments/sabedoria/calibrate.ts
// Measures the "about 20% more attacks" criterion of enemy wisdom (spec 2026-11-08 §5, §8b.11):
// the synthetic V0 agents play at a fixed W = 0 and W = 1 and we count enemy.attack_start and
// player.hurt damage per simulated minute of run. Calibration only (seed 4242 by default); the
// V0 tree is reused through its public exports and never edited.
import { createPrng } from '../../core/prng';
import { findAbandonedRun } from '../../telemetry/abandonedRun';
import { nextRunIdx, rebuildProfileWithStats } from '../../telemetry/replay';
import { sessionStartPayload, type LoggedEvent } from '../../telemetry/schema';
import { createTelemetryStack } from '../../telemetry/stack';
import { DEFAULT_EXPERIMENT, applyIntent, gameSeed, mixSeed } from '../v0/agentRunner';
import { Humanizer } from '../v0/humanizer';
import { PerceptionBuffer, observe } from '../v0/perception';
import { AgentPolicy, PERCEPTION_LAG_MS } from '../v0/policy';
import { AGENT_STYLES, STYLE_IDS, type StyleId } from '../v0/styles';

export interface PressureReport {
  styleId: StyleId;
  w: number;
  attacksPerMin: number;
  hpLostPerMin: number;
  /** Mean simulated length of a run (ms): runs ended by death, plus runs that hit the cap (counted at the cap). */
  survivedMs: number;
}

export interface MeasureOptions {
  seed: number;
  runsPerStyle: number;
  w: number;
  styles?: readonly StyleId[];
  /** Simulated cap per run (default DEFAULT_EXPERIMENT.runCapMs, 10 min). */
  runCapMs?: number;
}

/** Seeds of the official experiments: never used for calibration. */
export const RESERVED_SEEDS: readonly number[] = [20261019, 20261105, 20261110];
export const DEFAULT_CALIBRATION_SEED = 4242;

/** Acceptance band (spec §5). */
export const CRITERION = { attacksMin: 1.15, attacksMax: 1.25, survivorDamageMax: 1.3 } as const;

/** Same values as v0/agentRunner (private there): hurtbox size, stream tags. */
const ENTITY_SIZE = 20;
const STREAM_POLICY = 2;
const STREAM_HUMANIZER = 3;

function sessionWallClock(n: number): string {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
}

export interface LogPressure {
  attacks: number;
  hpLost: number;
  /** Sum over counted runs of (last event of the run in its own session - run.start). */
  playedMs: number;
  /** Runs with at least one event besides run.start / run.end / obs.boundary in their own session. */
  runs: number;
}

/**
 * Counts enemy attacks and damage taken inside runs. Only events in the run's own session count
 * (an abandoned run.end written by a later session carries that session's clock); empty runs
 * (opened right after the session's last death) are dropped.
 */
export function pressureFromLog(events: readonly LoggedEvent[]): LogPressure {
  const start = new Map<number, LoggedEvent>();
  for (const e of events) if (e.type === 'run.start') start.set(e.run_idx, e);
  const last = new Map<number, number>();
  const busy = new Set<number>();
  let attacks = 0;
  let hpLost = 0;
  for (const e of events) {
    const s = start.get(e.run_idx);
    if (!s || e.session_id !== s.session_id) continue;
    last.set(e.run_idx, Math.max(last.get(e.run_idx) ?? s.t_ms, e.t_ms));
    if (e.type !== 'run.start' && e.type !== 'run.end' && e.type !== 'obs.boundary') busy.add(e.run_idx);
    if (e.type === 'enemy.attack_start') attacks++;
    else if (e.type === 'player.hurt') hpLost += Number(e.dmg) || 0;
  }
  let playedMs = 0;
  for (const r of busy) playedMs += last.get(r)! - start.get(r)!.t_ms;
  return { attacks, hpLost, playedMs, runs: busy.size };
}

/**
 * One style's play with a fixed enemy wisdom W, mirroring v0 playAgent (sessions, profile
 * rebuild, abandoned-run closing, seed streams) with the only difference being
 * `enemies: { wisdom: { fixed: w } }` on the stack. Same seed => same agent streams at any W.
 */
export function playWithWisdom(styleId: StyleId, opts: MeasureOptions): LoggedEvent[] {
  const cfg = DEFAULT_EXPERIMENT;
  const runCapMs = opts.runCapMs ?? cfg.runCapMs;
  const agentIndex = STYLE_IDS.indexOf(styleId);
  const playerId = `agent-${styleId}`;
  const style = AGENT_STYLES[styleId];
  const history: LoggedEvent[] = [];
  let finished = 0;
  let sessions = 0;

  while (finished < opts.runsPerStyle) {
    const n = sessions;
    const { accumulator } = rebuildProfileWithStats(history, playerId);
    const firstRunIdx = nextRunIdx(history, playerId);
    const abandoned = findAbandonedRun(history, playerId);
    let runIdx = firstRunIdx;
    let runEnded = false;
    const stack = createTelemetryStack({
      accumulator,
      playerId,
      sessionId: `${styleId}-s${n}`,
      firstRunIdx,
      nextSeed: () => gameSeed(opts.seed, agentIndex, runIdx++),
      entitySize: ENTITY_SIZE,
      onRunEnd: () => {
        runEnded = true;
      },
      enemies: { wisdom: { fixed: opts.w } },
    });
    stack.startSession(sessionStartPayload(sessionWallClock(n), true), abandoned);
    runEnded = false; // the abandoned closing above also fires onRunEnd

    const humanizer = new Humanizer(cfg.humanizer, createPrng(mixSeed(opts.seed, agentIndex, STREAM_HUMANIZER, n)).next);
    const policy = new AgentPolicy(style, humanizer, createPrng(mixSeed(opts.seed, agentIndex, STREAM_POLICY, n)).next);
    const buffer = new PerceptionBuffer();
    const { encounter, recorder } = stack;

    let runsThisSession = 0;
    let runStartMs = recorder.nowMs;
    while (runsThisSession < cfg.runsPerSession && finished < opts.runsPerStyle) {
      if (!encounter.hitStop.active) {
        const t = recorder.nowMs;
        const now = observe(encounter, t, stack.director.runIdx);
        buffer.push(now);
        applyIntent(encounter, policy.decide({ now, seen: buffer.at(t, PERCEPTION_LAG_MS), nowMs: t }));
      }
      stack.step(cfg.stepMs);
      if (runEnded) {
        runEnded = false;
        finished++;
        runsThisSession++;
        runStartMs = recorder.nowMs;
      } else if (recorder.nowMs - runStartMs >= runCapMs) {
        finished++;
        break; // tab closed mid-run: no run.end
      }
    }

    for (const e of recorder.drain()) history.push(e);
    sessions++;
  }
  return history;
}

const perMin = (n: number, ms: number): number => (ms > 0 ? n / (ms / 60_000) : 0);

export function measurePressure(opts: MeasureOptions): PressureReport[] {
  const styles = opts.styles ?? STYLE_IDS;
  return styles.map((styleId) => {
    const p = pressureFromLog(playWithWisdom(styleId, opts));
    return {
      styleId,
      w: opts.w,
      attacksPerMin: perMin(p.attacks, p.playedMs),
      hpLostPerMin: perMin(p.hpLost, p.playedMs),
      survivedMs: p.runs > 0 ? p.playedMs / p.runs : 0,
    };
  });
}

const ratio = (a: number, b: number): number => (b > 0 ? a / b : NaN);

/** W=1 / W=0 per style, in w0's order. */
export function pressureRatios(w0: PressureReport[], w1: PressureReport[]): { styleId: StyleId; attacks: number; damage: number }[] {
  return w0.map((base) => {
    const hi = w1.find((r) => r.styleId === base.styleId);
    if (!hi) throw new Error(`pressureRatios: no W=1 report for ${base.styleId}`);
    return { styleId: base.styleId, attacks: ratio(hi.attacksPerMin, base.attacksPerMin), damage: ratio(hi.hpLostPerMin, base.hpLostPerMin) };
  });
}

export function median(xs: readonly number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface CriterionResult {
  medianAttacks: number;
  survivorStyle: StyleId;
  survivorDamage: number;
  pass: boolean;
}

/** Spec §5: median attacks ratio in [1.15, 1.25]; the style with the highest survivedMs at W=0 has damage ratio <= 1.30. */
export function checkCriterion(w0: PressureReport[], w1: PressureReport[]): CriterionResult {
  const ratios = pressureRatios(w0, w1);
  const medianAttacks = median(ratios.map((r) => r.attacks));
  const survivor = w0.reduce((a, b) => (b.survivedMs > a.survivedMs ? b : a));
  const survivorDamage = ratios.find((r) => r.styleId === survivor.styleId)!.damage;
  const eps = 1e-9;
  const pass =
    medianAttacks >= CRITERION.attacksMin - eps &&
    medianAttacks <= CRITERION.attacksMax + eps &&
    survivorDamage <= CRITERION.survivorDamageMax + eps;
  return { medianAttacks, survivorStyle: survivor.styleId, survivorDamage, pass };
}
