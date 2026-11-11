// src/telemetry/testing/playWithPredictiveBoss.ts
// Synthetic agents through the real telemetry stack with the boss room on and, optionally, the predictive boss (6a).
// The V0 agent runner is frozen and cannot pass `predictiveBoss`, so this mirrors its session loop at the stack level
// (same agents, perception, humanizer and seed derivation, imported read-only from src/experiments/v0).
import { createPrng } from '../../core/prng';
import { BOSS_CONFIG_DEMO } from '../../boss/bossConfig';
import { DEFAULT_EXPERIMENT, applyIntent, gameSeed, mixSeed } from '../../experiments/v0/agentRunner';
import { DEFAULT_HUMANIZER, Humanizer } from '../../experiments/v0/humanizer';
import { PerceptionBuffer, observe } from '../../experiments/v0/perception';
import { AgentPolicy, PERCEPTION_LAG_MS } from '../../experiments/v0/policy';
import { AGENT_STYLES, STYLE_IDS, type StyleId } from '../../experiments/v0/styles';
import { findAbandonedRun } from '../abandonedRun';
import { nextRunIdx, rebuildProfileWithStats } from '../replay';
import { sessionStartPayload, type LoggedEvent } from '../schema';
import { createTelemetryStack, type TelemetryStackOptions } from '../stack';

export const PREDICTIVE_PLAY_STEP_MS = DEFAULT_EXPERIMENT.stepMs;

/** The boss room the playthroughs use: the demo boss after one encounter, like bossSystem.test.ts. */
export const DEMO_BOSS: NonNullable<TelemetryStackOptions['boss']> = { config: BOSS_CONFIG_DEMO, afterEncounters: 1 };

export interface PredictivePlayOptions {
  /** The predictive layer option passed to createTelemetryStack; omitted = the base boss. */
  predictiveBoss?: TelemetryStackOptions['predictiveBoss'];
  seed?: number;
  sessions?: number;
  runsPerSession?: number;
  /** A session stops early when a run lasts this long. */
  runCapMs?: number;
  /** The boss room; default DEMO_BOSS (demo config after one encounter). */
  boss?: TelemetryStackOptions['boss'];
}

/**
 * One agent's sessions through the real stack with the boss room on (the V0 runner's loop: profile rebuilt from the
 * accumulated log at each session start, run numbering continued, abandoned run closed, agent streams per session).
 * Returns the whole accumulated log.
 */
export function playWithPredictiveBoss(styleId: StyleId, opts: PredictivePlayOptions = {}): LoggedEvent[] {
  const { predictiveBoss, seed = 4242, sessions = 3, runsPerSession = 2, runCapMs = 120_000, boss = DEMO_BOSS } = opts;
  const agentIndex = STYLE_IDS.indexOf(styleId);
  const playerId = `agent-${styleId}`;
  const history: LoggedEvent[] = [];
  for (let n = 0; n < sessions; n++) {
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
      nextSeed: () => gameSeed(seed, agentIndex, runIdx++),
      entitySize: 20,
      onRunEnd: () => {
        runEnded = true;
      },
      boss,
      history,
      ...(predictiveBoss !== undefined ? { predictiveBoss } : {}),
    });
    stack.startSession(sessionStartPayload(new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(), true), abandoned);
    runEnded = false;
    const humanizer = new Humanizer(DEFAULT_HUMANIZER, createPrng(mixSeed(seed, agentIndex, 3, n)).next);
    const policy = new AgentPolicy(AGENT_STYLES[styleId], humanizer, createPrng(mixSeed(seed, agentIndex, 2, n)).next);
    const buffer = new PerceptionBuffer();
    const { encounter, recorder } = stack;
    let runs = 0;
    let runStartMs = recorder.nowMs;
    while (runs < runsPerSession) {
      if (!encounter.hitStop.active) {
        const t = recorder.nowMs;
        const now = observe(encounter, t, stack.director.runIdx);
        buffer.push(now);
        applyIntent(encounter, policy.decide({ now, seen: buffer.at(t, PERCEPTION_LAG_MS), nowMs: t }));
      }
      stack.step(PREDICTIVE_PLAY_STEP_MS);
      if (runEnded) {
        runEnded = false;
        runs++;
        runStartMs = recorder.nowMs;
      } else if (recorder.nowMs - runStartMs >= runCapMs) {
        break;
      }
    }
    for (const e of recorder.drain()) history.push(e);
  }
  return history;
}
