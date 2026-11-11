// src/telemetry/stack.ts
import { Encounter } from '../combat/encounter';
import type { ProfileAccumulator } from '../profile/profileAccumulator';
import { RunDirector, PLAYER_START } from '../game/runDirector';
import { RecordingProfile } from './recordingProfile';
import { TelemetryRecorder } from './telemetryRecorder';
import type { AbandonedRun } from './abandonedRun';
import type { LoggedEvent } from './schema';
import { ACCEPTED_GAME_VERSIONS } from './schema';
import { HabitEvidence } from '../boss/habitEvidence';
import { planBoss } from '../boss/bossPlanner';
import type { BossConfig } from '../boss/bossConfig';
import { computeWisdom } from '../enemy/wisdom';
import { LivePredictor } from '../boss/predictive/livePredictor';
import { bossWisdom } from '../boss/predictive/curves';

export interface TelemetryStackOptions {
  /** The live profile — freshly rebuilt from the stored log on load. */
  accumulator: ProfileAccumulator;
  playerId: string;
  sessionId: string;
  firstRunIdx: number;
  nextSeed: () => number;
  /** Hurtbox size of player and Assaltante (the scene passes ENTITY_SIZE). */
  entitySize: number;
  onRunEnd?: () => void;
  /** The current player's stored events (all game versions); only read when `boss` is set. */
  history?: readonly LoggedEvent[];
  /** Opt-in boss room: habit evidence from `history` + the live log drives the boss plan. */
  boss?: { config?: BossConfig; afterEncounters?: number };
  /**
   * Opt-in enemy tuning. `wisdom`: W from the live profile (`source: 'profile'`) or a fixed value, read at each
   * non-boss encounter start, plus the in-fight kiting detector. Absent: the 0.0.7 enemy, log bit-identical.
   * `archer`: from the second non-boss encounter of each run on, the enemy is the Archer with probability `chance`
   * (own PRNG from the run seed, see RunDirectorOptions.archer). Absent or chance 0: never the Archer, log identical.
   */
  enemies?: { wisdom?: { source: 'profile' } | { fixed: number }; archer?: { chance: number } };
  /**
   * Opt-in predictive boss (6a); only takes effect with `boss`. A LivePredictor is rebuilt from `history` (current
   * game version only) and trained on the live log; at each boss room entry the RunDirector reads W once (`'profile'`,
   * the default: bossWisdom of the live profile, i.e. computeWisdom with the 0.65 floor; or a fixed number), clamps and freezes it for the fight.
   * Independent of `enemies.wisdom`. Absent: no layer, no boss.prediction, log identical.
   */
  predictiveBoss?: { wisdom?: 'profile' | number };
}

export interface TelemetryStack {
  accumulator: ProfileAccumulator;
  recorder: TelemetryRecorder;
  recording: RecordingProfile;
  encounter: Encounter<RecordingProfile>;
  director: RunDirector;
  /** Habit evidence behind the boss plan; null when the boss room is off. */
  evidence: HabitEvidence | null;
  /** Live response predictor of the predictive boss; null unless both `boss` and `predictiveBoss` are set. */
  predictor: LivePredictor | null;
  /** One fixed simulation step: advance telemetry time, then the game. */
  step(stepMs: number): void;
  /**
   * Closes a run the previous session left open (see findAbandonedRun), under
   * that run's own indices: encounter.end, encounter + room boundaries (logged
   * as ordinary obs.* by the RecordingProfile, so replay stays exact),
   * profile.snapshot {partial: true}, run.end {cause: 'abandoned'}.
   */
  closeAbandonedRun(run: AbandonedRun): void;
  /** Session start: log session.start, close the abandoned run if any, start the first run. */
  startSession(sessionStart: Record<string, unknown>, abandoned: AbandonedRun | null): void;
}

/** Wires recorder → recording profile → encounter → director (used by the scene and by tests). */
export function createTelemetryStack(opts: TelemetryStackOptions): TelemetryStack {
  const recorder = new TelemetryRecorder({
    playerId: opts.playerId,
    sessionId: opts.sessionId,
    onRunEnd: opts.onRunEnd,
  });
  const recording = new RecordingProfile(opts.accumulator, (t, p) => recorder.log(t, p), () => recorder.nowMs);
  const size = opts.entitySize;
  const encounter = new Encounter(
    { x: PLAYER_START.x, y: PLAYER_START.y, width: size, height: size },
    { x: 0, y: 0, width: size, height: size },
    recording,
  );
  recorder.attach(encounter);
  const boss = opts.boss;
  let evidence: HabitEvidence | null = null;
  if (boss) {
    evidence = new HabitEvidence({ playerId: opts.playerId, gameVersion: ACCEPTED_GAME_VERSIONS, config: boss.config });
    evidence.applyAll(opts.history ?? []);
    // Subscribed before session.start is logged: the evidence learns the session's version from it.
    const live = evidence;
    recorder.subscribe((e) => live.apply(e));
  }
  let predictor: LivePredictor | null = null;
  let predictiveWisdom: (() => number) | null = null;
  if (boss && opts.predictiveBoss) {
    const model = new LivePredictor({ playerId: opts.playerId, gameVersion: ACCEPTED_GAME_VERSIONS });
    model.applyAll(opts.history ?? []);
    // Same as the evidence: subscribed before session.start, so the predictor learns the session's version from it.
    recorder.subscribe((e) => model.apply(e));
    predictor = model;
    const w = opts.predictiveBoss.wisdom ?? 'profile';
    // The RunDirector clamps (NaN -> 0) once at boss room entry.
    predictiveWisdom = w === 'profile' ? () => bossWisdom(computeWisdom(opts.accumulator)) : () => w;
  }
  const wisdomOpt = opts.enemies?.wisdom;
  let wisdom: (() => number) | undefined;
  if (wisdomOpt) {
    encounter.enemyTuningEnabled = true;
    if ('fixed' in wisdomOpt) {
      // Sanitized once so the logged and the used W agree (NaN -> 0).
      const fixed = Number.isNaN(wisdomOpt.fixed) ? 0 : Math.min(1, Math.max(0, wisdomOpt.fixed));
      wisdom = () => fixed;
    } else {
      // Common enemies only develop from the second run on (author decision 2026-11-11): the first run is the boss's alone.
      wisdom = () => (director.runIdx >= 1 ? computeWisdom(opts.accumulator) : 0);
    }
  }
  const director = new RunDirector({
    encounter,
    snapshots: opts.accumulator,
    nextSeed: opts.nextSeed,
    firstRunIdx: opts.firstRunIdx,
    ...(evidence && boss
      ? {
          planBoss: () => planBoss(evidence, opts.accumulator, boss.config),
          bossAfterEncounters: boss.afterEncounters,
          bossConfig: boss.config,
        }
      : {}),
    ...(predictor && predictiveWisdom ? { predictive: { predictor, wisdom: predictiveWisdom } } : {}),
    ...(wisdom ? { wisdom } : {}),
    ...(opts.enemies?.archer ? { archer: { chance: opts.enemies.archer.chance } } : {}),
  });
  const closeAbandonedRun = (run: AbandonedRun): void => {
    recorder.withIndices(run, () => {
      const bus = encounter.bus;
      bus.emit('encounter.end', { enc_idx: run.enc_idx });
      recording.applyEncounterBoundary();
      recording.applyRoomBoundary();
      bus.emit('profile.snapshot', { partial: true, snapshot: opts.accumulator.snapshot('room.exit') });
      bus.emit('run.end', {
        run_idx: run.run_idx,
        cause: 'abandoned',
        duration_ms: run.duration_ms,
        rooms_cleared: run.rooms_cleared,
        encounters_cleared: run.encounters_cleared,
      });
    });
  };
  return {
    accumulator: opts.accumulator,
    recorder,
    recording,
    encounter,
    director,
    evidence,
    predictor,
    step(stepMs: number) {
      // Hit-stop: a frozen step advances nothing (log time, opportunities,
      // stamina, input-buffer clock, enemy, player).
      if (encounter.hitStop.active) {
        encounter.hitStop.consume();
        return;
      }
      encounter.hitStop.tickFree();
      recorder.beginTick(stepMs);
      director.step(stepMs);
    },
    closeAbandonedRun,
    startSession(sessionStart, abandoned) {
      encounter.hitStop.reset();
      recorder.log('session.start', sessionStart);
      if (abandoned) closeAbandonedRun(abandoned);
      director.start();
    },
  };
}
