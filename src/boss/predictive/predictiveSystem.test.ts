// System validation of the predictive boss (6a, spec §10) with synthetic agents through the real stack.
// Seed 4242, BOSS_CONFIG_DEMO after one encounter, 8 runs per agent (4 sessions x 2 runs), W fixed to 0 and to 1.
// The numbers are descriptive: the V0 agents are memoryless policies, not players who learn or react to the boss.
import { describe, it, expect } from 'vitest';
import { ELITE, ELITE_TELEGRAPH_MS } from '../../combat/eliteDefs';
import { ASSALTANTE_CHASE_SPEED, LONG_LUNGE, LUNGE } from '../../combat/movementDefs';
import { SWING_MS } from '../../combat/assaltanteController';
import type { StyleId } from '../../experiments/v0/styles';
import { RESPONSE_CLASSES, ResponseTracker, type ResponseDecision } from '../../predictor/response';
import { orderEvents } from '../../telemetry/replay';
import type { LoggedEvent } from '../../telemetry/schema';
import { POS_SAMPLE_INTERVAL_MS } from '../../telemetry/telemetryRecorder';
import { PREDICTIVE_PLAY_STEP_MS, playWithPredictiveBoss } from '../../telemetry/testing/playWithPredictiveBoss';
import { BOSS_CONFIG_DEMO } from '../bossConfig';
import { PREDICTIVE, holdMaxMs } from './curves';

const SEED = 4242;
const AGENTS = ['evasivo', 'bloqueador', 'paciente'] as const satisfies readonly StyleId[];
type W = 0 | 1;

const STEP_MS = PREDICTIVE_PLAY_STEP_MS;
/** The punish recovery a lunge opens when it ends (assaltanteController RECOVERY_MS). */
const LUNGE_RECOVERY_MS = 500;
/** Chance level of (d): three of the nine response classes. */
const CHANCE = 3 / RESPONSE_CLASSES.length;

// Each (agent, W) is played once and shared by the cases below.
const cache = new Map<string, LoggedEvent[]>();
const played = (id: StyleId, w: W): LoggedEvent[] => {
  const key = `${id}:${w}`;
  let log = cache.get(key);
  if (!log) {
    log = playWithPredictiveBoss(id, { predictiveBoss: { wisdom: w }, seed: SEED, sessions: 4, runsPerSession: 2 });
    cache.set(key, log);
  }
  return log;
};
const allLogs = (): { id: StyleId; w: W; events: LoggedEvent[] }[] =>
  AGENTS.flatMap((id) => ([0, 1] as const).map((w) => ({ id, w, events: played(id, w) })));

const isEntry = (e: LoggedEvent): boolean => e.type === 'profile.snapshot' && e.at === 'boss.entry';

/** Events of each boss room: same session and run, from the boss.entry snapshot on. */
function fights(events: readonly LoggedEvent[]): LoggedEvent[][] {
  const out: LoggedEvent[][] = [];
  events.forEach((e, i) => {
    if (!isEntry(e)) return;
    const room: LoggedEvent[] = [];
    for (let j = i; j < events.length; j++) {
      const x = events[j];
      if (x.session_id !== e.session_id || x.run_idx !== e.run_idx) break;
      room.push(x);
    }
    out.push(room);
  });
  return out;
}

const predictions = (events: readonly LoggedEvent[]) => events.filter((e) => e.type === 'boss.prediction');
const acted = (events: readonly LoggedEvent[]) => predictions(events).filter((p) => p.acted === true);
const actedShare = (events: readonly LoggedEvent[]): number => acted(events).length / predictions(events).length;

/** Base dodge window opened with an attack_start: telegraph + active strike (lunges: telegraph + full travel). */
function baseWindowsMs(e: LoggedEvent): number[] {
  switch (e.kind) {
    case 'swing':
      return [ELITE_TELEGRAPH_MS.swing + SWING_MS];
    case 'combo':
      // Strike 1 telegraphs like a swing; strike 2 has the shorter combo telegraph.
      return [(e.hit === 2 ? ELITE_TELEGRAPH_MS.combo : ELITE_TELEGRAPH_MS.swing) + SWING_MS];
    case 'slam':
      return [ELITE_TELEGRAPH_MS.slam + ELITE.slamActiveMs];
    case 'lunge':
      return [
        LUNGE.telegraphMs + (LUNGE.maxTravel / LUNGE.speed) * 1000,
        LONG_LUNGE.telegraphMs + (LONG_LUNGE.maxTravel / LUNGE.speed) * 1000,
      ];
    default:
      return [];
  }
}

/** Base telegraph of the strike an attack_start announces (a lunge: the shorter of the two). */
function baseTelegraphMs(e: LoggedEvent): number {
  switch (e.kind) {
    case 'combo':
      return e.hit === 2 ? ELITE_TELEGRAPH_MS.combo : ELITE_TELEGRAPH_MS.swing;
    case 'slam':
      return ELITE_TELEGRAPH_MS.slam;
    case 'lunge':
      return Math.min(LUNGE.telegraphMs, LONG_LUNGE.telegraphMs);
    default:
      return ELITE_TELEGRAPH_MS.swing;
  }
}

/**
 * Chained lunges (B) inferred from a fight: a lunge that starts sooner after the previous lunge's end (the punish
 * window it opens) than a drawn lunge can, i.e. before the recovery plus the pattern pause. Returns their start times.
 */
function chainedLungeTimes(room: readonly LoggedEvent[]): number[] {
  const out: number[] = [];
  let lastLungeEnd: number | null = null;
  let inLunge = false;
  for (const e of room) {
    if (e.type === 'enemy.attack_start') {
      const sinceEnd = lastLungeEnd === null ? Infinity : e.t_ms - lastLungeEnd;
      if (e.kind === 'lunge' && sinceEnd < LUNGE_RECOVERY_MS + ELITE.patternPauseMs) out.push(e.t_ms);
      inLunge = e.kind === 'lunge';
      lastLungeEnd = null;
    } else if (e.type === 'opp.open' && e.opp_type === 'punish' && inLunge) {
      lastLungeEnd = e.t_ms;
      inLunge = false;
    }
  }
  return out;
}

/** Fastest boss chase measured between consecutive position samples (both chasing, no attack or hit in between). */
function maxChaseSpeed(room: readonly LoggedEvent[]): { pxPerS: number; pairs: number } {
  let pxPerS = 0;
  let pairs = 0;
  let prev: LoggedEvent | null = null;
  let disturbed = true; // the first sample after entry may still see the body growing to the boss size
  for (const e of room) {
    if (e.type === 'enemy.attack_start' || e.type === 'enemy.hurt') disturbed = true;
    if (e.type !== 'pos.sample') continue;
    if (prev && !disturbed && prev.e_state === 'chasing' && e.e_state === 'chasing') {
      const [ax, ay] = prev.e as [number, number];
      const [bx, by] = e.e as [number, number];
      const dt = e.t_ms - prev.t_ms;
      if (dt > 0 && dt <= POS_SAMPLE_INTERVAL_MS + STEP_MS) {
        pxPerS = Math.max(pxPerS, (Math.hypot(bx - ax, by - ay) * 1000) / dt);
        pairs++;
      }
    }
    prev = e;
    disturbed = false;
  }
  return { pxPerS, pairs };
}

/**
 * Longest stretch the boss stays idle across position samples (a lower bound of the guard hold: a free boss is idle
 * for a single step otherwise). Samples are 250 ms apart, so a hold shorter than that is not seen at all.
 */
function longestIdleMs(room: readonly LoggedEvent[]): number {
  let longest = 0;
  let start: number | null = null;
  for (const e of room) {
    if (e.type !== 'pos.sample') continue;
    if (e.e_state === 'idle') {
      start ??= e.t_ms;
      longest = Math.max(longest, e.t_ms - start);
    } else {
      start = null;
    }
  }
  return longest;
}

/**
 * Acted predictions whose used class equals the agent's next response decision in a telegraph context (the query asks
 * "how will the player answer my next attack"), by ResponseTracker over the log.
 */
function nextDecisionMatch(events: readonly LoggedEvent[], playerId: string): { matched: number; total: number } {
  const tracker = new ResponseTracker(playerId);
  const ordered = orderEvents(events);
  const decisions: { d: ResponseDecision; session: string }[] = [];
  for (const e of ordered) {
    const d = tracker.push(e);
    if (d) decisions.push({ d, session: e.session_id });
  }
  let matched = 0;
  let total = 0;
  for (const p of ordered) {
    if (p.type !== 'boss.prediction' || p.acted !== true) continue;
    const next = decisions.find((x) => x.session === p.session_id && x.d.runIdx === p.run_idx && x.d.tMs > p.t_ms && x.d.ctx.split('|')[1] === 'telegraph');
    if (!next) continue; // the run ended before the agent decided anything else
    total++;
    if (next.d.cls === p.used_class) matched++;
  }
  return { matched, total };
}

describe('predictive boss with synthetic agents (seed 4242, BOSS_CONFIG_DEMO, W fixed 0 / 1)', () => {
  // Measured (8 runs each): evasivo 8 boss fights, bloqueador 7, paciente 0 (it never clears an encounter, as in
  // bossSystem.test.ts), so the paciente logs carry no boss.prediction and only count for the fairness checks.
  it('(a) the share of acting queries is higher at W=1 than at W=0', () => {
    // Measured (query in the band x telegraph context): evasivo 34/593 = 0.06 at W=0 vs 541/549 = 0.99 at W=1;
    // bloqueador 17/205 = 0.08 at W=0 vs 192/216 = 0.89 at W=1.
    const compared: string[] = [];
    for (const id of AGENTS) {
      const [w0, w1] = [played(id, 0), played(id, 1)];
      if (predictions(w0).length === 0 || predictions(w1).length === 0) continue;
      compared.push(id);
      expect(actedShare(w1), id).toBeGreaterThan(actedShare(w0));
    }
    expect(compared).toEqual(['evasivo', 'bloqueador']);
    const pooled = (w: W) => AGENTS.flatMap((id) => predictions(played(id, w)));
    const share = (ps: LoggedEvent[]) => ps.filter((p) => p.acted === true).length / ps.length;
    expect(share(pooled(1))).toBeGreaterThan(share(pooled(0)));
  });

  it('(b) deliberate errors happen in acting queries at W=0 and never at W=1', () => {
    // Measured: W=0, evasivo 14 of 34 acting queries and bloqueador 8 of 17 (epsilon(0) = 0.5).
    const errorsAtW0 = AGENTS.flatMap((id) => acted(played(id, 0))).filter((p) => p.deliberate_error === true);
    expect(errorsAtW0.length).toBeGreaterThan(0);
    for (const p of errorsAtW0) expect(p.used_class).not.toBe(p.top1);
    for (const id of AGENTS) {
      for (const p of predictions(played(id, 1))) expect(p.deliberate_error, id).toBe(false);
      // A query that did not act never carries an error.
      for (const p of predictions(played(id, 0))) if (p.acted !== true) expect(p.deliberate_error, id).toBe(false);
    }
  });

  it('(c) fairness: telegraphs never shorter than the base, in every produced log', () => {
    let attacks = 0;
    let hurts = 0;
    for (const { id, w, events } of allLogs()) {
      events.forEach((e, i) => {
        if (e.type !== 'enemy.attack_start') return;
        attacks++;
        // The dodge window opened with the attack is its telegraph + active strike: unchanged from the base.
        const open = events[i + 1];
        expect(open.type, `${id} W=${w}`).toBe('opp.open');
        expect(open.opp_type).toBe('dodge');
        expect(baseWindowsMs(e), `${id} W=${w} ${String(e.kind)}`).toContainEqual(open.window_ms);
      });
      // No hit lands on the player sooner after its attack_start than the base telegraph. Slack: one step (the
      // attack_start tick already counts toward the telegraph, measured 450 ms -> 433.3) and the 0.1 ms log rounding.
      for (const room of fights(events)) {
        let last: LoggedEvent | null = null;
        for (const e of room) {
          if (e.type === 'enemy.attack_start') last = e;
          if (e.type === 'player.hurt' && last) {
            hurts++;
            expect(e.t_ms - last.t_ms, `${id} W=${w}`).toBeGreaterThanOrEqual(baseTelegraphMs(last) - STEP_MS - 0.1);
          }
        }
      }
    }
    expect(attacks).toBeGreaterThan(100);
    expect(hurts).toBeGreaterThan(0);
  });

  it('(c) fairness: chase speed, chained lunges and guard hold within their caps, in every boss fight', () => {
    const capPxPerS = ASSALTANTE_CHASE_SPEED * BOSS_CONFIG_DEMO.advanceMaxMult;
    // Positions are logged rounded to 0.1 px: allow that much per sample pair.
    const roundingPxPerS = (0.2 * 1000) / POS_SAMPLE_INTERVAL_MS;
    let pairs = 0;
    let fightCount = 0;
    for (const { id, w, events } of allLogs()) {
      for (const room of fights(events)) {
        fightCount++;
        const chase = maxChaseSpeed(room);
        pairs += chase.pairs;
        expect(chase.pxPerS, `${id} W=${w}`).toBeLessThanOrEqual(capPxPerS + roundingPxPerS);
        // At most one chained lunge per PREDICTIVE.chainMs (measured: none was chained in these logs).
        const chains = chainedLungeTimes(room);
        for (let k = 1; k < chains.length; k++) {
          expect(chains[k] - chains[k - 1], `${id} W=${w}`).toBeGreaterThanOrEqual(PREDICTIVE.chainMs - STEP_MS);
        }
        // Guard hold within holdMax(1) = 800 ms (measured: no idle stretch spans two samples).
        expect(longestIdleMs(room), `${id} W=${w}`).toBeLessThanOrEqual(holdMaxMs(1));
      }
    }
    expect(fightCount).toBeGreaterThan(10);
    expect(pairs).toBeGreaterThan(100);
  });

  it('(d) evasivo: acted predictions match its next decision more often at W=1 than at W=0 (spec §10)', () => {
    // Measured: 264/499 = 0.53 at W=1 vs 16/34 = 0.47 at W=0 (small n at W=0: it rarely acts). The class is the one
    // predicted for the player's answer to the next attack, compared with its next telegraph-context decision.
    const hi = nextDecisionMatch(played('evasivo', 1), 'agent-evasivo');
    const lo = nextDecisionMatch(played('evasivo', 0), 'agent-evasivo');
    expect(hi.total).toBeGreaterThan(0);
    expect(lo.total).toBeGreaterThan(0);
    const rateHi = hi.matched / hi.total;
    const rateLo = lo.matched / lo.total;
    expect(rateHi).toBeGreaterThan(rateLo);
    expect(rateHi).toBeGreaterThan(CHANCE);
  });
});
