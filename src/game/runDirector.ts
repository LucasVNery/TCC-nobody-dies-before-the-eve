// src/game/runDirector.ts
import type { Encounter } from '../combat/encounter';
import type { ProfileSink } from '../profile/profileSink';
import type { ProfileSnapshotPayload } from '../profile/types';
import type { Vec2 } from '../combat/types';
import { createPrng, type Prng } from '../core/prng';
import { ARENA_BOUNDS, ROOM_ENCOUNTER_COUNT, MIN_SPAWN_DISTANCE } from '../combat/movementDefs';
import type { BossPlan } from '../boss/types';
import { BOSS_AFTER_ENCOUNTERS, BOSS_CONFIG, type BossConfig } from '../boss/bossConfig';
import { advanceMult, dashCooldownMs } from '../boss/responses';
import { BossBrain } from '../boss/bossBrain';
import { wisdomTier, enemyTypeOf } from '../enemy/wisdom';
import type { EnemyVariant } from '../combat/archerDefs';
import { PredictiveBrain } from '../boss/predictive/predictiveBrain';
import { clampW } from '../boss/predictive/curves';
import type { LivePredictor } from '../boss/predictive/livePredictor';

/** Player start position of every run (center of the arena). */
export const PLAYER_START: Vec2 = {
  x: ARENA_BOUNDS.x + ARENA_BOUNDS.width / 2 - 10,
  y: ARENA_BOUNDS.y + ARENA_BOUNDS.height / 2 - 10,
};

const SPAWN_INSET = 100;

/** 8 candidate spawn points: corners and edge midpoints, inset from the arena border. */
export function spawnCandidates(): Vec2[] {
  const { x, y, width, height } = ARENA_BOUNDS;
  const left = x + SPAWN_INSET;
  const right = x + width - SPAWN_INSET;
  const top = y + SPAWN_INSET;
  const bottom = y + height - SPAWN_INSET;
  const cx = x + width / 2;
  const cy = y + height / 2;
  return [
    { x: left, y: top }, { x: cx, y: top }, { x: right, y: top }, { x: right, y: cy },
    { x: right, y: bottom }, { x: cx, y: bottom }, { x: left, y: bottom }, { x: left, y: cy },
  ];
}

/**
 * Seeded choice among the candidates at least MIN_SPAWN_DISTANCE from the
 * player. In a 1600×1200 arena at least one inset corner is always ≥ 600 px
 * away from any player position, so the filtered list is never empty.
 */
export function pickSpawn(prng: Prng, player: Vec2): Vec2 {
  const far = spawnCandidates().filter(
    (c) => Math.hypot(c.x - player.x, c.y - player.y) >= MIN_SPAWN_DISTANCE,
  );
  return far[prng.nextInt(far.length)];
}

export interface SnapshotSource {
  snapshot(at: ProfileSnapshotPayload['at']): ProfileSnapshotPayload;
}

export interface RunDirectorOptions {
  encounter: Encounter<ProfileSink>;
  /** Read side of the same profile the encounter writes to. */
  snapshots: SnapshotSource;
  /** Injected so logic stays free of Math.random; one call per run. */
  nextSeed: () => number;
  /** Continues run numbering across sessions (read from the stored log). */
  firstRunIdx?: number;
  /** Boss plan, called once at each boss room entry. Without it there is no boss room. */
  planBoss?: () => BossPlan;
  /** Encounters cleared in a run before the boss room (default BOSS_AFTER_ENCOUNTERS). */
  bossAfterEncounters?: number;
  bossConfig?: BossConfig;
  /**
   * Enemy wisdom W in [0,1], called once per non-boss encounter start (after the previous encounter's profile
   * boundaries were applied) and handed to the Assaltante. Without it the enemy keeps the neutral tuning.
   */
  wisdom?: () => number;
  /**
   * Archer mix: from the second non-boss encounter of each run on, the enemy is the Archer with probability
   * `chance`, drawn from a PRNG of its own (runSeed ^ ARCHER_SEED_SALT), once per such encounter, so the shared run
   * PRNG (spawn points) is untouched. The first encounter of a run and the boss are always the Assaltante.
   * Absent: the enemy is never switched (the 0.0.7/0.0.8 behaviour, log bit-identical).
   */
  archer?: { chance: number };
  /**
   * Predictive boss layer (6a), only used with `planBoss`. At each boss room entry `wisdom` is read once, clamped to
   * [0,1] (NaN -> 0) and frozen for the fight; a PredictiveBrain with its own PRNG (runSeed ^ PREDICTIVE_SEED_SALT)
   * queries `predictor` and hands advice to the boss. Absent: no layer, log identical.
   */
  predictive?: { predictor: Pick<LivePredictor, 'predict'>; wisdom: () => number };
}

/** Salt of the predictive-boss PRNG seed (runSeed ^ salt), apart from the boss's 0xb055 stream (spec 6a §12.3). */
export const PREDICTIVE_SEED_SALT = 0x6a6a;

/** Salt of the archer-mix PRNG seed (runSeed ^ salt), kept apart from the items/enemy/boss salts. */
export const ARCHER_SEED_SALT = 0xa4c4e2;

/**
 * Owns the encounter → room → run lifecycle over a single Encounter (spec
 * 2026-09-30 §3.2): Assaltante death ends an encounter, ROOM_ENCOUNTER_COUNT
 * encounters end a room, player death ends the run (the interrupted room
 * still counts, flagged partial). The profile is never reset here — it is the
 * player's, not the run's (D4).
 *
 * With `planBoss`, the run's encounter number `bossAfterEncounters` closes its
 * room and opens the boss room: the plan's levels are frozen and logged at
 * boss.entry, and killing the boss ends the run as a victory.
 */
export class RunDirector {
  private _runIdx: number;
  private _roomIdx = 0;
  private _encIdx = 0;
  private runElapsedMs = 0;
  private roomsCleared = 0;
  private encountersCleared = 0;
  private prng: Prng = createPrng(0);
  /** Archer-mix draws of the current run (reseeded from the run seed in beginRun). */
  private archerPrng: Prng = createPrng(0);
  private runSeed = 0;
  private bossRoom = false;
  /** The pending boss entry comes from the playtest shortcut; marked in the boss.entry snapshot. */
  private forcedBossEntry = false;
  private started = false;
  /** W of the current encounter; null without the `wisdom` option and in the boss room. */
  private _enemyWisdom: number | null = null;

  constructor(private readonly opts: RunDirectorOptions) {
    this._runIdx = opts.firstRunIdx ?? 0;
  }

  get runIdx(): number {
    return this._runIdx;
  }

  get roomIdx(): number {
    return this._roomIdx;
  }

  get encIdx(): number {
    return this._encIdx;
  }

  get inBossRoom(): boolean {
    return this.bossRoom;
  }

  /** Wisdom W frozen for the current encounter (the HUD's "Inimigo:" line); null when off or in the boss room. */
  get enemyWisdom(): number | null {
    return this._enemyWisdom;
  }

  /**
   * Enemies the current room holds until the next boundary (end of room or the boss).
   * Irrelevant in the boss room, where it just returns the room size.
   */
  get roomEncounterTotal(): number {
    if (this.opts.planBoss === undefined || this.bossRoom) return ROOM_ENCOUNTER_COUNT;
    const bossAfter = this.opts.bossAfterEncounters ?? BOSS_AFTER_ENCOUNTERS;
    const remaining = Math.max(1, bossAfter - this.encountersCleared);
    return this._encIdx + Math.min(ROOM_ENCOUNTER_COUNT - this._encIdx, remaining);
  }

  private get bossConfig(): BossConfig {
    return this.opts.bossConfig ?? BOSS_CONFIG;
  }

  start(): void {
    if (this.started) throw new Error('RunDirector already started');
    this.started = true;
    this.beginRun();
  }

  step(stepMs: number): void {
    if (!this.started) throw new Error('RunDirector not started');
    const { encounter } = this.opts;
    encounter.step(stepMs);
    this.runElapsedMs += stepMs;
    if (encounter.player.isDead) {
      this.endRun(); // player death wins a same-tick double KO
      return;
    }
    if (!encounter.assaltante.isDead) return;
    if (this.bossRoom) this.endBossRun();
    else this.endEncounter();
  }

  /**
   * Playtest shortcut: closes the current encounter as a normal clear and opens the boss room right away
   * (the log looks like a run that cleared its encounters). No-op without a boss plan or inside the boss room.
   */
  debugEnterBoss(): void {
    if (!this.started || this.bossRoom || !this.opts.planBoss) return;
    this.encountersCleared = (this.opts.bossAfterEncounters ?? BOSS_AFTER_ENCOUNTERS) - 1;
    this.forcedBossEntry = true;
    this.endEncounter();
  }

  /**
   * Playtest shortcut: makes the boss start a barrage now (base strikes, not logged as boss.barrage).
   * Ignored outside the boss room or while the boss is busy.
   */
  debugBarrage(): void {
    if (!this.bossRoom) return;
    const cfg = this.bossConfig;
    this.opts.encounter.assaltante.startBarrage(cfg.barrageBaseStrikes, cfg.barragePauseMs);
  }

  private get bus() {
    return this.opts.encounter.bus;
  }

  private get profile(): ProfileSink {
    return this.opts.encounter.profile;
  }

  private beginRun(): void {
    const { encounter } = this.opts;
    const seed = this.opts.nextSeed() >>> 0;
    this.prng = createPrng(seed);
    this.runSeed = seed;
    this.archerPrng = createPrng((seed ^ ARCHER_SEED_SALT) >>> 0);
    this.bossRoom = false;
    encounter.boss = null;
    // The boss room (if any) ended: drop the predictive layer and its advice (the respawn already cleared boss mode).
    encounter.predictiveBoss = null;
    encounter.assaltante.setBossAdvice(null);
    this._roomIdx = 0;
    this._encIdx = 0;
    this.runElapsedMs = 0;
    this.roomsCleared = 0;
    this.encountersCleared = 0;
    encounter.items.reset((seed ^ 0x1e7e55) >>> 0);
    encounter.assaltante.reseed((seed ^ 0x5eed11) >>> 0);
    encounter.resetPlayer(PLAYER_START); // also restores the base dash cooldown
    encounter.respawnEnemy(pickSpawn(this.prng, PLAYER_START), 'source_interrupted');
    this.applyWisdom();
    this.applyVariant('assaltante'); // the first encounter of every run (no draw)
    this.bus.emit('run.start', { run_idx: this._runIdx, seed });
    this.bus.emit('room.enter', { room_idx: 0 });
    this.bus.emit('encounter.start', { enc_idx: 0 });
    this.emitWisdom();
  }

  private endEncounter(): void {
    const { encounter } = this.opts;
    this.bus.emit('enemy.death', {});
    encounter.respawnEnemy(pickSpawn(this.prng, encounter.player.position), 'source_interrupted');
    this.bus.emit('encounter.end', { enc_idx: this._encIdx });
    this.profile.applyEncounterBoundary();
    this.encountersCleared += 1;
    this._encIdx += 1;
    const toBoss =
      this.opts.planBoss !== undefined &&
      !this.bossRoom &&
      this.encountersCleared >= (this.opts.bossAfterEncounters ?? BOSS_AFTER_ENCOUNTERS);
    if (toBoss || this._encIdx >= ROOM_ENCOUNTER_COUNT) {
      // The boss closes the current room early; it always holds at least the encounter just ended.
      this.profile.applyRoomBoundary();
      this.emitSnapshot(false);
      this.roomsCleared += 1;
      this._roomIdx += 1;
      this._encIdx = 0;
      this.bus.emit('room.enter', { room_idx: this._roomIdx });
    }
    if (toBoss) {
      this.applyVariant('assaltante'); // the boss is always the Assaltante body (configureBoss also forces it)
      this.enterBossRoom();
    } else {
      this.applyWisdom();
      this.applyVariant(this.drawVariant());
    }
    this.bus.emit('encounter.start', { enc_idx: this._encIdx });
    this.emitWisdom();
  }

  /**
   * Archer draw for a non-boss encounter after the run's first one: one call of the archer PRNG per encounter
   * (none without the `archer` option).
   */
  private drawVariant(): EnemyVariant {
    const archer = this.opts.archer;
    if (!archer) return 'assaltante';
    return this.archerPrng.next() < archer.chance ? 'arqueiro' : 'assaltante';
  }

  /**
   * Puts the encounter's enemy in `variant` (the respawn just made kept the previous one), handing the Archer the W
   * applyWisdom froze for this encounter. Only acts when the Archer is involved (switching to it, re-arming it with the
   * new W, or leaving it), so without the option or at chance 0 nothing is ever called. The respawn keeps the
   * position and clears the enemy shots in flight.
   */
  private applyVariant(variant: EnemyVariant): void {
    if (!this.opts.archer) return;
    const { encounter } = this.opts;
    if (variant !== 'arqueiro' && encounter.assaltante.variant !== 'arqueiro') return;
    encounter.respawnEnemy(encounter.assaltante.position, 'source_interrupted', variant, this._enemyWisdom ?? undefined);
  }

  /** Non-boss encounter start: reads W once and hands it to the enemy (no-op without the `wisdom` option). */
  private applyWisdom(): void {
    if (!this.opts.wisdom) return;
    const w = this.opts.wisdom();
    this._enemyWisdom = w;
    this.opts.encounter.assaltante.setWisdom(w);
  }

  /**
   * Logs the W frozen for the encounter that just started (right after its encounter.start, so the envelope carries
   * its indices). Only for wisdom-tuned encounters: never without the option, never for the boss.
   */
  private emitWisdom(): void {
    const w = this._enemyWisdom;
    if (w === null) return;
    this.bus.emit('encounter.enemy_wisdom', {
      w,
      tier: wisdomTier(w).id,
      enemy_type: enemyTypeOf(this.opts.encounter.assaltante),
      enc_idx: this._encIdx,
    });
  }

  /**
   * Boss setup on the enemy endEncounter just respawned. The plan is read once
   * and its levels stay frozen for the whole fight. Logs, in order:
   * profile.snapshot{at:'boss.entry'} (always, the boss-entry profile
   * snapshot; the old facedBoss gate no longer depends on it), then one boss.adapt per active response.
   */
  private enterBossRoom(): void {
    const { encounter } = this.opts;
    const cfg = this.bossConfig;
    const plan = this.opts.planBoss!();
    const levels = { ...plan.levels };
    const dodgeLevel = Math.max(levels.dodge_abuse, levels.reflex_dash);
    const applied = {
      dash_cooldown_ms: dashCooldownMs(dodgeLevel, cfg),
      advance_mult: Math.max(advanceMult(levels.far, cfg), advanceMult(levels.retreat_only, cfg), advanceMult(dodgeLevel, cfg)),
    };
    this.bossRoom = true;
    this._enemyWisdom = null; // the boss is not wisdom-tuned
    this.bus.emit('profile.snapshot', {
      partial: false,
      snapshot: {
        ...this.opts.snapshots.snapshot('boss.entry'),
        levels: { ...levels },
        applied: { ...applied },
        ...(this.forcedBossEntry ? { debug_jump: true as const } : {}),
      },
    });
    this.forcedBossEntry = false;
    const assaltante = encounter.assaltante;
    assaltante.configureBoss({ maxHp: cfg.bossMaxHp, advanceMult: applied.advance_mult, bodyScale: cfg.bodyScale });
    encounter.player.setDodgeCooldownMs(applied.dash_cooldown_ms);
    // After configureBoss: the boss.adapt ctx describes the boss, not the respawned elite.
    for (const record of plan.records) {
      if (record.active) this.bus.emit('boss.adapt', { ...record, ...applied });
    }
    encounter.boss = new BossBrain({
      barrageLevel: levels.passive_defense,
      prng: createPrng((this.runSeed ^ 0xb055) >>> 0),
      config: cfg,
      onBarrage: (strikes, info) => {
        assaltante.startBarrage(strikes, info.pauseMs);
        this.bus.emit('boss.barrage', {
          strikes,
          chance: info.chance,
          duration_mult: info.durationMult,
          level: info.level,
          pause_ms: info.pauseMs,
        });
      },
    });
    const predictive = this.opts.predictive;
    if (predictive) {
      // W is read once here and frozen for the whole fight, like the habit levels.
      const w = clampW(predictive.wisdom());
      encounter.predictiveBoss = new PredictiveBrain({
        predictor: predictive.predictor,
        w,
        prng: createPrng((this.runSeed ^ PREDICTIVE_SEED_SALT) >>> 0),
        setAdvice: (advice) => assaltante.setBossAdvice(advice),
        emit: (payload) => this.bus.emit('boss.prediction', payload),
      });
    }
  }

  /** The boss died (the player did not, same tick): the run ends as a victory. */
  private endBossRun(): void {
    const { encounter } = this.opts;
    this.bus.emit('enemy.death', {});
    // Close the dead boss's open windows inside the run that is ending, as any enemy death does.
    encounter.respawnEnemy(encounter.assaltante.position, 'source_interrupted');
    this.bus.emit('encounter.end', { enc_idx: this._encIdx });
    this.profile.applyEncounterBoundary();
    this.encountersCleared += 1;
    this.profile.applyRoomBoundary(); // the boss room is cleared
    this.emitSnapshot(false);
    this.roomsCleared += 1;
    encounter.items.endRun();
    this.bus.emit('run.end', {
      run_idx: this._runIdx,
      cause: 'victory',
      duration_ms: this.runElapsedMs,
      rooms_cleared: this.roomsCleared,
      encounters_cleared: this.encountersCleared,
    });
    this._runIdx += 1;
    this.beginRun();
  }

  private endRun(): void {
    const { encounter } = this.opts;
    this.bus.emit('player.death', {});
    // Close the enemy's open windows inside the run that is ending.
    encounter.respawnEnemy(encounter.assaltante.position, 'player_dead');
    this.bus.emit('encounter.end', { enc_idx: this._encIdx });
    this.profile.applyEncounterBoundary();
    this.profile.applyRoomBoundary(); // the interrupted room counts, flagged partial
    this.emitSnapshot(true);
    encounter.items.endRun(); // ground items expire as run_end before the run closes
    this.bus.emit('run.end', {
      run_idx: this._runIdx,
      cause: 'death',
      duration_ms: this.runElapsedMs,
      rooms_cleared: this.roomsCleared,
      encounters_cleared: this.encountersCleared,
    });
    this._runIdx += 1;
    this.beginRun();
  }

  private emitSnapshot(partial: boolean): void {
    this.bus.emit('profile.snapshot', { partial, snapshot: this.opts.snapshots.snapshot('room.exit') });
  }
}
