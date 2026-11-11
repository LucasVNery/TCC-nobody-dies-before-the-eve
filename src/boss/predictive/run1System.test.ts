// System validation of the boss in run 1 (Perfil 1.0 part 1, spec 2026-11-11 §5): synthetic V0 agents through the real
// stack, seed 4242, profile-mode predictive layer (`predictiveBoss: {}`), a single session of two runs per agent.
// Two boss rooms are used (playWithPredictiveBoss `boss` option):
//  - DEMO1: BOSS_CONFIG_DEMO after one encounter (the helper default);
//  - DEMO5: BOSS_CONFIG_DEMO after five encounters, the only variant that gives the evasivo enough evidence (>= 8
//    labels and >= 20 s near) in fight 1 (measured in bossSystem.test.ts, same seed).
// The bloqueador reaches the minimum evidence in fight 1 (demo1 run 0: 12 labels, 23.6 s near) and splits its guard
// ~50/50 between block and parry; since a parry counts toward passive_defense (author decision 2026-11-11, D2) it
// adapts provisionally in fight 1.
import { describe, it, expect } from 'vitest';
import { ELITE, ELITE_TELEGRAPH_MS } from '../../combat/eliteDefs';
import { LONG_LUNGE, LUNGE } from '../../combat/movementDefs';
import { SWING_MS } from '../../combat/assaltanteController';
import type { StyleId } from '../../experiments/v0/styles';
import type { LoggedEvent } from '../../telemetry/schema';
import { playWithPredictiveBoss, PREDICTIVE_PLAY_STEP_MS, type PredictivePlayOptions } from '../../telemetry/testing/playWithPredictiveBoss';
import { BOSS_CONFIG_DEMO } from '../bossConfig';
import { PREDICTIVE } from './curves';

const SEED = 4242;
const STEP_MS = PREDICTIVE_PLAY_STEP_MS;
const BURST_MAX_MS = 3000;
/** Telegraph of one barrage strike (assaltanteController); the burst is strikes x (this + pause_ms). */
const BARRAGE_STRIKE_MS = 600;

const DEMO5: PredictivePlayOptions['boss'] = { config: BOSS_CONFIG_DEMO, afterEncounters: 5 };
type Setup = 'evasivo-demo5' | 'bloqueador-demo1' | 'evasivo-demo1';
const SETUPS: Record<Setup, { id: StyleId; opts: PredictivePlayOptions }> = {
  'evasivo-demo5': { id: 'evasivo', opts: { boss: DEMO5, runCapMs: 300_000 } },
  'bloqueador-demo1': { id: 'bloqueador', opts: {} },
  'evasivo-demo1': { id: 'evasivo', opts: {} },
};

const cache = new Map<string, LoggedEvent[]>();
/** One session, two runs; with the layer (`predictiveBoss: {}`) or without it (the base boss). */
function played(setup: Setup, layer: boolean): LoggedEvent[] {
  const key = `${setup}:${layer}`;
  let log = cache.get(key);
  if (!log) {
    const { id, opts } = SETUPS[setup];
    log = playWithPredictiveBoss(id, {
      ...opts,
      seed: SEED,
      sessions: 1,
      runsPerSession: 2,
      ...(layer ? { predictiveBoss: {} } : {}),
    });
    cache.set(key, log);
  }
  return log;
}
const withLayer = (): { setup: Setup; events: LoggedEvent[] }[] =>
  (Object.keys(SETUPS) as Setup[]).map((setup) => ({ setup, events: played(setup, true) }));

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

/** Base dodge window opened with an attack_start: telegraph + active strike (lunges: telegraph + full travel). */
function baseWindowsMs(e: LoggedEvent): number[] {
  switch (e.kind) {
    case 'swing':
      return [ELITE_TELEGRAPH_MS.swing + SWING_MS];
    case 'combo':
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

const adapts = (events: readonly LoggedEvent[]) => events.filter((e) => e.type === 'boss.adapt');
const predictions = (events: readonly LoggedEvent[]) => events.filter((e) => e.type === 'boss.prediction');

describe('boss in run 1 with synthetic agents (seed 4242, one session of two runs, predictiveBoss: {})', () => {
  it('(a) the first fight of the evasivo adapts provisionally and the effective W never drops below 0.65', () => {
    // Measured: evasivo-demo5 adapts in fight 1 (run_idx 0) with provisional: true; the other setups do not.
    const first = fights(played('evasivo-demo5', true))[0];
    const firstAdapts = adapts(first);
    expect(firstAdapts.length).toBeGreaterThan(0);
    for (const a of firstAdapts) expect(a.provisional).toBe(true);
    // Profile mode: the floor holds in every query of every log (measured: 0.65 up to ~0.77).
    let queries = 0;
    for (const { setup, events } of withLayer()) {
      for (const p of predictions(events)) {
        queries++;
        expect(p.w as number, setup).toBeGreaterThanOrEqual(PREDICTIVE.bossWisdomFloor);
      }
    }
    expect(queries).toBeGreaterThan(100);
  });

  it('(b) fairness in the produced logs: advance, telegraph, adapts per entry and barrage burst', () => {
    let attacks = 0;
    let hurts = 0;
    let adaptCount = 0;
    for (const { setup, events } of withLayer()) {
      events.forEach((e, i) => {
        if (e.type !== 'enemy.attack_start') return;
        attacks++;
        // The dodge window opened with the attack is telegraph + active strike: unchanged from the base.
        const open = events[i + 1];
        expect(open.type, setup).toBe('opp.open');
        expect(baseWindowsMs(e), `${setup} ${String(e.kind)}`).toContainEqual(open.window_ms);
      });
      for (const room of fights(events)) {
        // At most maxActive (2) adaptations per boss entry; advance never above 1.4x.
        const roomAdapts = adapts(room);
        adaptCount += roomAdapts.length;
        expect(roomAdapts.length, setup).toBeLessThanOrEqual(2);
        for (const a of roomAdapts) {
          // boss.adapt spreads the applied values (dash_cooldown_ms, advance_mult) at the top level.
          expect(a.advance_mult as number, setup).toBeLessThanOrEqual(1.4);
        }
        // No hit lands sooner after its attack_start than the base telegraph (one step of slack, 0.1 ms rounding).
        let last: LoggedEvent | null = null;
        for (const e of room) {
          if (e.type === 'enemy.attack_start') last = e;
          if (e.type === 'player.hurt' && last) {
            hurts++;
            expect(e.t_ms - last.t_ms, setup).toBeGreaterThanOrEqual(baseTelegraphMs(last) - STEP_MS - 0.1);
          }
        }
      }
      // Conditional guard: no boss.barrage fires in these logs (the passive_defense habit does not qualify in
      // fight 1), so this loop is currently idle. The ms bound itself (1-3 s at levels 0, 0.75, 1) is covered by
      // src/combat/assaltanteController.boss.test.ts.
      for (const b of events.filter((e) => e.type === 'boss.barrage')) {
        expect((b.strikes as number) * (BARRAGE_STRIKE_MS + (b.pause_ms as number)), setup).toBeLessThanOrEqual(BURST_MAX_MS);
      }
    }
    expect(attacks).toBeGreaterThan(100);
    expect(hurts).toBeGreaterThan(0);
    expect(adaptCount).toBeGreaterThan(0);
  });

  it('(c) the layer stays finite and, when it adapts in fight 1, only provisionally (and nothing is NaN)', () => {
    // The "no minimum evidence, no adapt" rule is covered by the evaluateProvisional units (habits.test.ts). With the
    // 0.0.11 guard (held standing still) the evasivo after one encounter now reaches the retreat_only evidence, so a
    // real no-evidence run is no longer reproducible with this agent; here fight 1 may adapt, but never beyond provisional.
    for (const setup of ['evasivo-demo1'] as const) {
      const events = played(setup, true);
      expect(fights(events).length, setup).toBeGreaterThan(0);
      for (const a of adapts(events).filter((x) => x.run_idx === 0)) expect(a.provisional, setup).toBe(true);
    }
    for (const { setup, events } of withLayer()) {
      for (const e of events.filter((x) => x.type.startsWith('boss.') || isEntry(x))) {
        for (const [k, v] of Object.entries(e)) {
          if (typeof v === 'number') expect(Number.isFinite(v), `${setup} ${e.type}.${k}`).toBe(true);
        }
        const levels = e.levels as Record<string, number> | undefined;
        if (levels) for (const v of Object.values(levels)) expect(Number.isFinite(v), `${setup} levels`).toBe(true);
      }
    }
  });

  it('the bloqueador adapts provisionally in fight 1 (block + parry count as guard)', () => {
    const events = played('bloqueador-demo1', true);
    const first = adapts(events).filter((a) => a.habit === 'passive_defense');
    expect(first.length).toBeGreaterThan(0);
    for (const a of first) expect(a.provisional).toBe(true);
  });

  it('(d) the common enemies of the run follow the base: the log before the boss entry equals the one without the layer', () => {
    // Everything before the first boss.entry (the common encounters of run 1) is identical with and without the
    // predictive layer. No divergence found. The stack here is built without `enemies.wisdom`, so this only shows
    // that the predictive layer does not alter common enemies (it acts inside the boss room, own PRNG); in the real
    // game enemy wisdom is on and already tunes the third common encounter of run 1 (spec section 6, D1).
    for (const setup of ['evasivo-demo5', 'bloqueador-demo1'] as const) {
      const [a, b] = [played(setup, true), played(setup, false)];
      const [ia, ib] = [a.findIndex(isEntry), b.findIndex(isEntry)];
      expect(ia, setup).toBeGreaterThan(0);
      expect(ia, setup).toBe(ib);
      for (let i = 0; i < ia; i++) expect(JSON.stringify(a[i]), `${setup} #${i}`).toBe(JSON.stringify(b[i]));
    }
  });
});
