// src/combat/assaltanteController.ts
import type { EventBus } from '../core/eventBus';
import type { GameEvents } from '../core/events';
import type { OpportunitySystem } from '../opportunity/opportunitySystem';
import type { AABB, EnemyState, Vec2 } from './types';
import type { ActionId, InvalidReason } from '../opportunity/types';
import { ATTACK_RANGE, choosePatternRule, type Blackboard } from '../ai/rules/assaltanteRules';
import { createPrng, type Prng } from '../core/prng';
import { ASSALTANTE_CHASE_SPEED, ARENA_BOUNDS, ATTACK_REACH, ATTACK_HALF_ANGLE_RAD, ASSALTANTE_MAX_HP, LUNGE, LONG_LUNGE } from './movementDefs';
import { normalizeVelocity, applyMovement, clampToArena } from './movement';
import { directionalSector, sectorOverlapsBox, type AttackSector } from './sector';
import { PARRY_BONUS_RECOVERY_MS } from './actionDefs';
import { ELITE, ELITE_TELEGRAPH_MS, type AttackKind } from './eliteDefs';
import { predictThreatMs, type ChaseTelegraphConfig, type ChaseTelegraphSnapshot } from './threatPrediction';
import type { ThreatAssessor } from './patience';
import { NEUTRAL_TUNING, PRESSURE_CONFIG, tuningFor, type EnemyTuning } from '../enemy/pressure';
import { ARCHER, ARCHER_PROGRESS_EPSILON, ARCHER_RECOVERY_MS, type EnemyVariant } from './archerDefs';
import { aimShot, archerCooldownMs, archerMove, archerShotSpeed, canShoot, shotWindowMs } from './archerBehavior';
import { HOLD_CAP_MS, patternBiasFor, type BossAdvice } from '../boss/predictive/advice';
import { PREDICTIVE } from '../boss/predictive/curves';
import type { Counter } from '../boss/predictive/policy';

/** The plain swing's telegraph; the real value logged as windows_ms.telegraph_swing. */
export const TELEGRAPH_MS = ELITE_TELEGRAPH_MS.swing;
export const SWING_MS = 150;
const RECOVERY_MS = 500; // = punish window
/** Dodge window of a lunge: its telegraph plus the full travel (the window closes early if the charge ends sooner). */
const lungeWindowMs = (long: boolean): number =>
  long
    ? LONG_LUNGE.telegraphMs + (LONG_LUNGE.maxTravel / LUNGE.speed) * 1000
    : LUNGE.telegraphMs + (LUNGE.maxTravel / LUNGE.speed) * 1000;

/** Travel of a long charge toward a player `distance` away: past them by the overshoot, never below the short lunge's. */
const longTravelFor = (distance: number): number =>
  Math.min(LONG_LUNGE.maxTravel, Math.max(LUNGE.maxTravel, distance + LONG_LUNGE.overshoot));

/** Lunge cooldown under a tuning scale: the shared constant untouched at scale 1, never below the floor otherwise. */
const scaledCooldownMs = (baseMs: number, scale: number): number =>
  scale === 1 ? baseMs : Math.max(PRESSURE_CONFIG.lungeCooldownFloorMs, baseMs * scale);

/** A fired archer shot, handed to Encounter once (like the player's takeLaunch). */
export interface ArcherShot {
  /** Archer centre. */
  origin: Vec2;
  /** Unit vector. */
  dir: Vec2;
  speed: number;
  damage: number;
  range: number;
  /** Duration of the dodge window opened with the shot. */
  windowMs: number;
}

/** Presentation view of the archer's aim line; progress runs 0..1 across the 600 ms telegraph. */
export interface ShotTelegraphView {
  progress: number;
  /** Archer centre. */
  origin: Vec2;
  direction: Vec2;
}

/** Presentation view of the wind-up in progress; progress runs 0..1 across the current telegraph. */
export interface TelegraphView {
  kind: AttackKind;
  progress: number;
  /** Enemy centre. */
  origin: Vec2;
  direction: Vec2;
  /** Same reach as the logical hitbox (centre-based). */
  reach: number;
  halfAngleRad: number;
  /** Slam radius. */
  radius?: number;
  /** Lunge travel distance. */
  travel?: number;
  /** Lunge danger radius around the body's path (LUNGE.contactDistance). */
  contactDistance?: number;
  /** Combo strike (1 or 2). */
  hit?: 1 | 2;
}

export class AssaltanteController implements ThreatAssessor {
  state: EnemyState = 'idle';
  hp = ASSALTANTE_MAX_HP;
  private phaseElapsedMs = 0;
  private activeOppId: string | null = null;
  private _activeRuleId: string | null = null;
  private _position: Vec2;
  /** Hurtbox size: the base size times `_bodyScale` (the boss is drawn and hit as a bigger body). */
  private width: number;
  private height: number;
  private readonly baseWidth: number;
  private readonly baseHeight: number;
  /** Boss body scale (1 outside boss mode): scales the hurtbox, the strike reaches and the decision ranges. */
  private _bodyScale = 1;
  private _attackDirection: Vec2 = { x: -1, y: 0 };
  private playerWasInRangeDuringPunish = false;
  private lungeCooldownMs: number = Math.max(ELITE.firstAttackDelayMs, LUNGE.cooldownMs);
  /** Time since birth/respawn (first attack only after ELITE.firstAttackDelayMs). */
  private ageMs = 0;
  /** Time spent idle/chasing since the last pattern, stagger or parry recovery ended (mandatory pause). */
  private sincePatternMs = 0;
  /** Pattern draw; deterministic (seed 0) until RunDirector reseeds it per run. */
  private prng: Prng = createPrng(0);
  private chargeCooldownMs: number = Math.max(ELITE.firstAttackDelayMs, LONG_LUNGE.cooldownMs);
  /** The lunge in progress started beyond LUNGE.maxDistance (long charge): longer telegraph and travel. */
  private lungeLong = false;
  private lungeTelegraphMs: number = LUNGE.telegraphMs;
  private lungeMaxTravel: number = LUNGE.maxTravel;
  private lungeMoving = false;
  private lungeTravelled = 0;
  private lungeLandedThisTick = false;
  /** Player position when the telegraph locked: a sideways dash timed at the strike still counts as a dodge. */
  private lungeLockPlayerPosition: Vec2 = { x: 0, y: 0 };
  /** Lunge dodge window, kept so it can be closed if the lunge ends early (wall) while it is still open. */
  private lungeDodgeOppId: string | null = null;
  private recoveryDurationMs = RECOVERY_MS;
  private playerPosition: Vec2 = { x: 0, y: 0 };
  /** Kind of the pattern while `attacking`; the lunge has its own state. */
  private patternKind: 'swing' | 'combo' | 'slam' = 'swing';
  /** Which strike of the combo is in progress. */
  private comboStrike: 1 | 2 = 1;
  /** Boss mode: max hp (null = normal elite) and chase speed multiplier. */
  private bossMaxHp: number | null = null;
  private advanceMult = 1;
  /** Barrage: swings still to start, the pause between them, and whether a barrage swing is in progress. */
  private barrageRemaining = 0;
  private barragePauseMs = 0;
  private barrageStrikeActive = false;
  /** Per-encounter enemy tuning (wisdom W × kiting k); NEUTRAL_TUNING keeps the 0.0.7 behavior exactly. */
  private _tuning: EnemyTuning = NEUTRAL_TUNING;
  private _wisdom = 0;
  private _kitingLevel = 0;
  /** Archer variant (configureArcher/clearArcher; kept across respawn). 'assaltante' = the melee enemy as before. */
  private _variant: EnemyVariant = 'assaltante';
  /** Archer: time until the next telegraph may start (reset when a telegraph starts). */
  private archerCooldown: number = ARCHER.cooldownMs;
  private strafeSign: 1 | -1 = 1;
  /** Archer: the last retreat made no progress (arena edge/corner), so it shoots instead of fleeing. */
  private cornered = false;
  /** Player position on the previous step and the velocity measured from it (px/s): the archer's lead, the boss's shadow. */
  private prevPlayerPosition: Vec2 | null = null;
  private playerVelocity: Vec2 = { x: 0, y: 0 };
  /** Archer: the shot fired and not yet taken by Encounter, and its open dodge window. */
  private pendingShot: ArcherShot | null = null;
  private shotOppId: string | null = null;
  /**
   * Predictive boss (6a), boss mode only. The advice in force (its validity is the orchestrator's: it clears it),
   * the player's guard (same signal as BossBrain's playerBlocking), the chained lunge (B) armed at a drawn lunge and
   * its own cooldown, and the guard hold (D) served for the current attack.
   */
  private bossAdvice: BossAdvice | null = null;
  private playerBlocking = false;
  private chainQueued = false;
  private chainCooldownMs = 0;
  private holdElapsedMs = 0;
  /** A guard hold is in progress (boss.counter hold_start was logged) and its total time, for the hold_end event. */
  private holdActive = false;
  private holdTotalMs = 0;

  constructor(
    private bus: EventBus<GameEvents>,
    private opp: OpportunitySystem,
    initialHurtbox: AABB,
  ) {
    this._position = { x: initialHurtbox.x, y: initialHurtbox.y };
    this.width = initialHurtbox.width;
    this.height = initialHurtbox.height;
    this.baseWidth = initialHurtbox.width;
    this.baseHeight = initialHurtbox.height;
  }

  get position(): Vec2 {
    return { x: this._position.x, y: this._position.y };
  }

  /** 1 outside boss mode. */
  get bodyScale(): number {
    return this._bodyScale;
  }

  /** Current hurtbox size (the base size times bodyScale). */
  get bodySize(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  /**
   * Top-left a base-size body with the same centre would have. Every distance to the player is measured from
   * here (the player position is a base-size top-left too), so a grown body keeps measuring centre to centre.
   * Exactly `_position` at scale 1, so the plain elite's arithmetic is untouched.
   */
  private get anchor(): Vec2 {
    // Scale 1: the very `_position` numbers (no `+ 0` arithmetic), so the plain elite stays bit-identical.
    if (this._bodyScale === 1) return { x: this._position.x, y: this._position.y };
    return {
      x: this._position.x + (this.width - this.baseWidth) / 2,
      y: this._position.y + (this.height - this.baseHeight) / 2,
    };
  }

  /**
   * Public copy of the centre-consistent reference above, for distances measured outside the controller
   * (profile distance, boss brain, item use / spawn, agent perception). Exactly `position` at bodyScale 1.
   */
  get distanceAnchor(): Vec2 {
    return this.anchor;
  }

  /**
   * How much farther from the centre the boss's body edge is than the ordinary enemy's (0 outside boss mode).
   * Added to the "near" distances so that reaching the bigger body counts like reaching the normal one.
   */
  get bodyReachBonus(): number {
    return (this.width - this.baseWidth) / 2;
  }

  /** Plain swing / combo strike reach from the centre. */
  private get swingReach(): number {
    return ATTACK_REACH * this._bodyScale + this.width / 2;
  }

  /** Slam radius past the body (the telegraph's ring) and the slam reach from the centre. */
  private get slamRadius(): number {
    return ELITE.slamRadius * this._bodyScale;
  }

  private get slamReach(): number {
    return this.slamRadius + this.width / 2;
  }

  private get lungeContactDistance(): number {
    return LUNGE.contactDistance * this._bodyScale;
  }

  /** Resizes the body to `scale` × base around its current centre, kept inside the arena. */
  private setBodyScale(scale: number): void {
    const cx = this._position.x + this.width / 2;
    const cy = this._position.y + this.height / 2;
    this._bodyScale = scale;
    this.width = this.baseWidth * scale;
    this.height = this.baseHeight * scale;
    this._position = clampToArena(
      { x: cx - this.width / 2, y: cy - this.height / 2 },
      this.width,
      this.height,
      ARENA_BOUNDS,
    );
  }

  get maxHp(): number {
    return this.bossMaxHp ?? (this._variant === 'arqueiro' ? ARCHER.maxHp : ASSALTANTE_MAX_HP);
  }

  /** Which enemy this controller plays: the melee Assaltante (default) or the ranged Archer. */
  get variant(): EnemyVariant {
    return this._variant;
  }

  /**
   * Archer mode: a fresh enemy (as after respawn, position kept) playing the Archer with ARCHER.maxHp, its shot
   * cooldown and aim lead driven by `wisdom`. Open windows are closed as source_interrupted, like respawn.
   * respawn() keeps the variant until clearArcher().
   */
  configureArcher(opts: { wisdom: number }): void {
    this._variant = 'arqueiro';
    this.setWisdom(opts.wisdom);
    this.respawn(this._position, 'source_interrupted');
  }

  /**
   * Back to the Assaltante: a fresh one at the same position (its windows closed as source_interrupted), since
   * the archer's states would not carry over. No-op when the controller is not the archer.
   */
  clearArcher(): void {
    if (this._variant !== 'arqueiro') return;
    this._variant = 'assaltante';
    this.respawn(this._position, 'source_interrupted');
  }

  /** The shot fired since the last call, once; null otherwise (always null for the Assaltante). */
  takeShot(): ArcherShot | null {
    const shot = this.pendingShot;
    this.pendingShot = null;
    return shot;
  }

  /** The archer's aim line while it telegraphs a shot; null otherwise (always null for the Assaltante). */
  get shotTelegraph(): ShotTelegraphView | null {
    if (this._variant !== 'arqueiro' || this.state !== 'attacking') return null;
    return {
      progress: Math.min(1, this.phaseElapsedMs / ARCHER.telegraphMs),
      origin: { x: this._position.x + this.width / 2, y: this._position.y + this.height / 2 },
      direction: { x: this._attackDirection.x, y: this._attackDirection.y },
    };
  }

  /** A barrage is queued or one of its swings is in progress. */
  get isBarraging(): boolean {
    return this.barrageRemaining > 0 || this.barrageStrikeActive;
  }

  private get chaseSpeed(): number {
    return ASSALTANTE_CHASE_SPEED * this.advanceMult * this.tuning.chaseSpeedMult;
  }

  /** Chase speed in px/s right now (boss advance and enemy tuning included). */
  get currentChaseSpeed(): number {
    return this.chaseSpeed;
  }

  /** Tuning in effect: always NEUTRAL_TUNING in boss mode (the boss ignores W/k). */
  get tuning(): EnemyTuning {
    return this.bossMaxHp !== null ? NEUTRAL_TUNING : this._tuning;
  }

  /** Wisdom W last received (0 by default). */
  get wisdom(): number {
    return this._wisdom;
  }

  /** Kiting level k last received (0 by default, back to 0 on respawn). */
  get kitingLevel(): number {
    return this._kitingLevel;
  }

  /** Sets the tuning directly. Ignored in boss mode (bossMaxHp !== null). */
  setTuning(t: EnemyTuning): void {
    if (this.bossMaxHp !== null) return;
    this._tuning = t;
  }

  /** New wisdom W (once per non-boss encounter start, from RunDirector): recomputes tuningFor(W, k). */
  setWisdom(w: number): void {
    this._wisdom = w;
    this.retune();
  }

  /** New kiting level k (every step from Encounter, when enabled): recomputes tuningFor(W, k). */
  setKitingLevel(k: number): void {
    this._kitingLevel = k;
    this.retune();
  }

  private retune(): void {
    this.setTuning(this._wisdom === 0 && this._kitingLevel === 0 ? NEUTRAL_TUNING : tuningFor(this._wisdom, this._kitingLevel));
  }

  /**
   * Boss mode: a fresh enemy (as after respawn, position kept) with `maxHp` and the chase speed scaled
   * by `advanceMult`, its body grown to `bodyScale` × the base size around the same centre (then clamped
   * to the arena). Open windows are closed as source_interrupted, like respawn.
   */
  configureBoss(opts: { maxHp: number; advanceMult: number; bodyScale: number }): void {
    this._variant = 'assaltante'; // the boss is always the Assaltante body
    this.respawn(this._position, 'source_interrupted');
    this.bossMaxHp = opts.maxHp;
    this.advanceMult = opts.advanceMult;
    this.hp = opts.maxHp;
    this.setBodyScale(opts.bodyScale);
  }

  /** Back to the normal elite tuning and base body (same centre); hp untouched. */
  clearBoss(): void {
    this.bossMaxHp = null;
    this.advanceMult = 1;
    this.clearBarrage();
    this.bossAdvice = null;
    this.clearPredictive();
    if (this._bodyScale !== 1) this.setBodyScale(1);
  }

  /**
   * Predictive boss advice (null = none: the base boss, bit-identical, PRNG included). Ignored outside boss mode.
   * The controller applies whatever advice it holds; expiring it is the caller's job. A chained lunge already
   * armed stays queued when the advice is cleared (it was decided at the drawn lunge).
   */
  setBossAdvice(advice: BossAdvice | null): void {
    if (this.bossMaxHp === null) return;
    this.bossAdvice = advice;
  }

  /** The player's guard, as BossBrain sees it (Encounter sends it every step); only the guard hold (D) reads it. */
  setPlayerBlocking(blocking: boolean): void {
    this.playerBlocking = blocking;
  }

  /** The player went down: drop the queued chained lunge and the hold, like a stagger does. */
  onPlayerDown(): void {
    this.clearPredictive();
  }

  /** Clears the chained-lunge queue and the guard hold (the chain cooldown keeps running). */
  private clearPredictive(): void {
    this.dropChain();
    this.holdElapsedMs = 0;
    this.endHold();
  }

  /** Drops a queued chained lunge, logging it only when one was actually queued. */
  private dropChain(): void {
    if (!this.chainQueued) return;
    this.chainQueued = false;
    this.bus.emit('boss.counter', { kind: 'chain_dropped' });
  }

  /** Closes a guard hold in progress (no-op when none). */
  private endHold(): void {
    if (!this.holdActive) return;
    this.holdActive = false;
    this.bus.emit('boss.counter', { kind: 'hold_end', held_ms: this.holdTotalMs });
    this.holdTotalMs = 0;
  }

  private hasCounter(c: Counter): boolean {
    return this.bossMaxHp !== null && this.bossAdvice !== null && this.bossAdvice.counters.includes(c);
  }

  /** Shadow lead (A) in force, 0..1; 0 without the shadow counter. */
  private get shadowLead(): number {
    if (this.bossAdvice === null || !this.hasCounter('shadow')) return 0;
    const lead = this.bossAdvice.lead;
    return Number.isFinite(lead) ? Math.min(1, Math.max(0, lead)) : 0;
  }

  /** Guard hold cap (D) in ms: the advice's, never above HOLD_CAP_MS; 0 without the hold counter. */
  private get holdCapMs(): number {
    if (this.bossAdvice === null || !this.hasCounter('hold')) return 0;
    const ms = this.bossAdvice.holdMaxMs;
    return Number.isFinite(ms) ? Math.min(HOLD_CAP_MS, Math.max(0, ms)) : 0;
  }

  /** Tilt bias (C) for the pattern draw; undefined (the untouched draw) without the tilt counter. */
  private get tiltBias(): Partial<Record<AttackKind, number>> | undefined {
    if (this.bossAdvice === null || !this.hasCounter('tilt')) return undefined;
    const a = this.bossAdvice;
    return patternBiasFor(a.usedClass, a.counters, a.weightMult);
  }

  /**
   * Queues `strikes` consecutive swings, `pauseMs` apart (instead of the pattern pause), chasing into range
   * as needed. Ignored unless idle/chasing and not already barraging. Stagger, parry, respawn and
   * configureBoss/clearBoss cancel it.
   */
  startBarrage(strikes: number, pauseMs: number): void {
    if (this.state !== 'idle' && this.state !== 'chasing') return;
    if (this.isBarraging || strikes < 1) return;
    this.barrageRemaining = Math.floor(strikes);
    this.barragePauseMs = pauseMs;
  }

  private clearBarrage(): void {
    this.barrageRemaining = 0;
    this.barrageStrikeActive = false;
  }

  get activeRuleId(): string | null {
    return this._activeRuleId;
  }

  get attackDirection(): Vec2 {
    return { x: this._attackDirection.x, y: this._attackDirection.y };
  }

  /** Lunge phase for presentation; null outside a lunge. */
  get lungePhase(): 'telegraph' | 'charge' | null {
    if (this.state !== 'lunging') return null;
    return this.lungeMoving ? 'charge' : 'telegraph';
  }

  /** Locked into an attack (swing or lunge): any other player action is a wrong answer. */
  get isCommitted(): boolean {
    // The archer's telegraph has no window to answer; its shot window is resolved by the projectile flow.
    if (this._variant === 'arqueiro') return false;
    return this.state === 'attacking' || this.state === 'lunging';
  }

  /** Kind of the melee attack in progress (the lunge included); null while not attacking and for the archer. */
  get attackKind(): AttackKind | null {
    if (this._variant === 'arqueiro') return null;
    if (this.state === 'lunging') return 'lunge';
    if (this.state === 'attacking') return this.patternKind;
    return null;
  }

  /** The wind-up in progress (swing, combo strike, slam or lunge aim); null outside any telegraph. */
  get telegraph(): TelegraphView | null {
    if (this._variant === 'arqueiro') return null; // the archer's wind-up is shotTelegraph
    const origin = { x: this._position.x + this.width / 2, y: this._position.y + this.height / 2 };
    const direction = { x: this._attackDirection.x, y: this._attackDirection.y };
    if (this.state === 'lunging') {
      if (this.lungeMoving) return null;
      return {
        kind: 'lunge',
        progress: Math.min(1, this.phaseElapsedMs / this.lungeTelegraphMs),
        origin,
        direction,
        reach: this.swingReach,
        halfAngleRad: ATTACK_HALF_ANGLE_RAD,
        travel: this.lungeMaxTravel,
        contactDistance: this.lungeContactDistance,
      };
    }
    if (this.state !== 'attacking') return null;
    const tele = this.strikeTelegraphMs;
    if (this.phaseElapsedMs >= tele) return null;
    const progress = this.phaseElapsedMs / tele;
    if (this.patternKind === 'slam') {
      return {
        kind: 'slam',
        progress,
        origin,
        direction,
        reach: this.slamReach,
        halfAngleRad: Math.PI,
        radius: this.slamRadius,
      };
    }
    const view: TelegraphView = {
      kind: this.patternKind,
      progress,
      origin,
      direction,
      reach: this.swingReach,
      halfAngleRad: ATTACK_HALF_ANGLE_RAD,
    };
    if (this.patternKind === 'combo') view.hit = this.comboStrike;
    return view;
  }

  /** HP damage of the strike in progress (the slam hits harder). */
  get currentStrikeDamage(): number {
    if (this._variant === 'arqueiro') return ARCHER.shotDamage;
    return this.state === 'attacking' && this.patternKind === 'slam' ? ELITE.slamDamage : ELITE.swingDamage;
  }

  /** Telegraph of the strike in progress, in ms. */
  private get strikeTelegraphMs(): number {
    if (this.patternKind === 'slam') return ELITE_TELEGRAPH_MS.slam;
    if (this.patternKind === 'combo' && this.comboStrike === 2) return ELITE_TELEGRAPH_MS.combo;
    return ELITE_TELEGRAPH_MS.swing;
  }

  private get strikeActiveMs(): number {
    return this.patternKind === 'slam' ? ELITE.slamActiveMs : SWING_MS;
  }

  /** New PRNG for the weighted pattern choice (RunDirector derives it from the run seed). */
  reseed(seed: number): void {
    this.prng = createPrng(seed);
  }

  /** The mandatory pause since the last pattern and the first-attack delay since birth are both over. */
  private get patternReady(): boolean {
    return this.ageMs >= ELITE.firstAttackDelayMs && this.sincePatternMs >= this.tuning.patternPauseMs;
  }

  /**
   * Starts a combo or a ground slam now. Ignored unless the elite is idle or chasing
   * (the weighted choice of the pattern lives in the selector, not here).
   */
  beginPattern(kind: 'combo' | 'slam', playerPosition: Vec2): void {
    if (this.state !== 'idle' && this.state !== 'chasing') return;
    const anchor = this.anchor;
    const dx = playerPosition.x - anchor.x;
    const dy = playerPosition.y - anchor.y;
    this.playerPosition = { x: playerPosition.x, y: playerPosition.y };
    this.startPattern(kind, dx, dy, Math.hypot(dx, dy));
  }

  private startPattern(kind: 'swing' | 'combo' | 'slam', dx: number, dy: number, distanceToPlayer: number): void {
    this.state = 'attacking';
    this.patternKind = kind;
    this.comboStrike = 1;
    this.phaseElapsedMs = 0;
    this.holdElapsedMs = 0; // the guard hold is per attack
    this.aimAt(dx, dy, distanceToPlayer);
    // attack start first: it is the cause of the dodge window (log order = causal order)
    this.bus.emit('enemy.attack_start', kind === 'combo' ? { kind, hit: 1 } : { kind });
    this.activeOppId = this.opp.open(
      'dodge',
      kind === 'swing' ? 'assaltante.attack' : `assaltante.${kind}`,
      this.strikeTelegraphMs + this.strikeActiveMs,
    );
  }

  private aimAt(dx: number, dy: number, distance: number): void {
    if (distance > 0) this._attackDirection = normalizeVelocity(dx, dy);
  }

  /** End of combo strike 1: its window closes through the normal expiry path, then strike 2 opens its own. */
  private startSecondComboStrike(dx: number, dy: number, distance: number): void {
    if (this.activeOppId) this.opp.expire(this.activeOppId);
    this.comboStrike = 2;
    this.phaseElapsedMs = 0;
    this.aimAt(dx, dy, distance);
    this.bus.emit('enemy.attack_start', { kind: 'combo', hit: 2 });
    this.activeOppId = this.opp.open('dodge', 'assaltante.combo', this.strikeTelegraphMs + this.strikeActiveMs);
  }

  get isDead(): boolean {
    return this.hp <= 0;
  }

  takeDamage(amount: number): void {
    this.hp = Math.max(0, this.hp - amount);
  }

  /**
   * Fresh Assaltante at `position`. Any window it still has open is closed as
   * `invalid` with `reason` so the opportunity denominator never leaks
   * (conservation law, doc §2.4): 'source_interrupted' when it died,
   * 'player_dead' when the run ended.
   */
  respawn(position: Vec2, reason: InvalidReason): void {
    this.closeOpenWindows(reason);
    this._position = { x: position.x, y: position.y };
    this._bodyScale = 1;
    this.width = this.baseWidth;
    this.height = this.baseHeight;
    this.hp = this._variant === 'arqueiro' ? ARCHER.maxHp : ASSALTANTE_MAX_HP;
    this.state = 'idle';
    this.phaseElapsedMs = 0;
    this._activeRuleId = null;
    this.playerWasInRangeDuringPunish = false;
    this.lungeCooldownMs = Math.max(ELITE.firstAttackDelayMs, LUNGE.cooldownMs);
    this.chargeCooldownMs = Math.max(ELITE.firstAttackDelayMs, LONG_LUNGE.cooldownMs);
    this.lungeLong = false;
    this.lungeTelegraphMs = LUNGE.telegraphMs;
    this.lungeMaxTravel = LUNGE.maxTravel;
    this.ageMs = 0;
    this.sincePatternMs = 0;
    this.lungeMoving = false;
    this.lungeTravelled = 0;
    this.lungeLandedThisTick = false;
    this.recoveryDurationMs = RECOVERY_MS;
    this.patternKind = 'swing';
    this.comboStrike = 1;
    this.bossMaxHp = null;
    this.advanceMult = 1;
    this.clearBarrage();
    this.bossAdvice = null;
    this.clearPredictive();
    this.chainCooldownMs = 0;
    this.resetArcherState();
    // k is per encounter (W stays until RunDirector sends the next one).
    if (this._kitingLevel !== 0) this.setKitingLevel(0);
  }

  /** First shot no earlier than the Assaltante's first attack; nothing pending. */
  private resetArcherState(): void {
    this.archerCooldown = Math.max(ELITE.firstAttackDelayMs, archerCooldownMs(this._wisdom));
    this.strafeSign = 1;
    this.cornered = false;
    this.prevPlayerPosition = null;
    this.playerVelocity = { x: 0, y: 0 };
    this.pendingShot = null;
  }

  /**
   * `includeShot`: also the archer's in-flight shot window (always null for the Assaltante). A stagger passes
   * false: it interrupts the archer, it does not take back a shot already in the air.
   */
  private closeOpenWindows(reason: InvalidReason, includeShot = true): void {
    for (const id of [this.activeOppId, this.lungeDodgeOppId]) {
      if (id) this.opp.resolve(id, 'invalid', { reason });
    }
    this.activeOppId = null;
    this.lungeDodgeOppId = null;
    if (includeShot && this.shotOppId) {
      this.opp.resolve(this.shotOppId, 'invalid', { reason });
      this.shotOppId = null;
    }
  }

  /**
   * Interrupted from outside (the bomb): the open window is closed as
   * `invalid`/`source_interrupted` and the enemy recovers for `ms` with no
   * punish window.
   */
  stagger(ms: number): void {
    this.closeOpenWindows('source_interrupted', false);
    this.state = 'recovering';
    this.phaseElapsedMs = 0;
    this.lungeMoving = false;
    this.lungeLandedThisTick = false;
    this.playerWasInRangeDuringPunish = false;
    this.recoveryDurationMs = ms;
    this.patternKind = 'swing';
    this.comboStrike = 1;
    this.clearBarrage(); // a stagger cancels the barrage
    this.clearPredictive(); // and the chained lunge and the guard hold
  }

  hurtbox(): AABB {
    return { x: this._position.x, y: this._position.y, width: this.width, height: this.height };
  }

  attackHitbox(): AttackSector | null {
    if (this._variant === 'arqueiro') return null; // the archer hits only through its projectile
    const lungeStrike = this.state === 'lunging' && this.lungeMoving;
    if (!lungeStrike) {
      if (this.state !== 'attacking') return null;
      if (this.phaseElapsedMs < this.strikeTelegraphMs) return null;
    }
    const center = { x: this._position.x + this.width / 2, y: this._position.y + this.height / 2 };
    if (this.state === 'attacking' && this.patternKind === 'slam') {
      return directionalSector(center, this._attackDirection, this.slamReach, Math.PI);
    }
    return directionalSector(center, this._attackDirection, this.swingReach, ATTACK_HALF_ANGLE_RAD);
  }

  /**
   * True while a strike is in progress: the swing phase of an attack, or a
   * lunge body in motion within contact distance of the player (the tick on
   * which the lunge ends still counts).
   */
  strikeLanding(): boolean {
    return this.lungeLandedThisTick || (this.state === 'attacking' && this.attackHitbox() !== null);
  }

  msUntilThreatens(target: AABB, horizonMs: number): number | null {
    if (this._variant === 'arqueiro') return null; // no melee threat (patience is not measured against it)
    if (this.state === 'lunging') {
      const cx = this._position.x + this.width / 2 - (target.x + target.width / 2);
      const cy = this._position.y + this.height / 2 - (target.y + target.height / 2);
      if (Math.hypot(cx, cy) > this.lungeMaxTravel + this.lungeContactDistance) return null;
      if (this.lungeMoving) return 0;
      const remaining = Math.max(0, this.lungeTelegraphMs - this.phaseElapsedMs);
      return remaining <= horizonMs ? remaining : null;
    }
    const snapshot: ChaseTelegraphSnapshot = {
      state: this.state,
      phaseElapsedMs: this.phaseElapsedMs,
      position: this._position,
      width: this.width,
      height: this.height,
      ...(this._bodyScale !== 1
        ? { anchorOffset: { x: (this.width - this.baseWidth) / 2, y: (this.height - this.baseHeight) / 2 } }
        : {}),
      attackDirection: this._attackDirection,
      readyInMs:
        this.state === 'idle' || this.state === 'chasing'
          ? this.barrageRemaining > 0
            ? Math.max(0, this.barragePauseMs - this.sincePatternMs)
            : Math.max(0, ELITE.firstAttackDelayMs - this.ageMs, this.tuning.patternPauseMs - this.sincePatternMs)
          : 0,
    };
    const config: ChaseTelegraphConfig = {
      attackRange: ATTACK_RANGE * this._bodyScale,
      chaseSpeedPxPerSec: this.chaseSpeed,
      telegraphMs: this.state === 'attacking' ? this.strikeTelegraphMs : TELEGRAPH_MS,
      swingMs: SWING_MS,
      recoveryMs: this.state === 'recovering' ? this.recoveryDurationMs : RECOVERY_MS,
      reach: this.swingReach,
      halfAngleRad: ATTACK_HALF_ANGLE_RAD,
      patternPauseMs: this.tuning.patternPauseMs,
    };
    if (this.state === 'attacking' && this.patternKind !== 'swing') {
      return this.patternThreatMs(config, snapshot, target, horizonMs);
    }
    return predictThreatMs(config, snapshot, target, horizonMs);
  }

  /**
   * Combo or slam in progress. Conservative: a combo's second strike is re-aimed at an unknown
   * direction, so while strike 1 runs it threatens anyone inside the full reach circle.
   */
  private patternThreatMs(
    config: ChaseTelegraphConfig,
    snapshot: ChaseTelegraphSnapshot,
    target: AABB,
    horizonMs: number,
  ): number | null {
    const center = { x: this._position.x + this.width / 2, y: this._position.y + this.height / 2 };
    const tele = this.strikeTelegraphMs;
    const active = this.strikeActiveMs;
    const toActive = Math.max(0, tele - this.phaseElapsedMs);
    const strikeEnd = tele + active - this.phaseElapsedMs;
    const radius = this.patternKind === 'slam' ? this.slamReach : this.swingReach;
    const aimed =
      this.patternKind === 'slam'
        ? directionalSector(center, this._attackDirection, radius, Math.PI)
        : directionalSector(center, this._attackDirection, radius, ATTACK_HALF_ANGLE_RAD);
    if (toActive <= horizonMs && sectorOverlapsBox(aimed, target)) return toActive;

    let patternEnd = strikeEnd;
    if (this.patternKind === 'combo' && this.comboStrike === 1) {
      const second = strikeEnd + ELITE_TELEGRAPH_MS.combo;
      const circle = directionalSector(center, this._attackDirection, radius, Math.PI);
      if (second <= horizonMs && sectorOverlapsBox(circle, target)) return second;
      patternEnd = second + SWING_MS;
    }
    if (patternEnd > horizonMs) return null;
    const tail = predictThreatMs(
      this.patternKind === 'slam' ? { ...config, recoveryMs: ELITE.slamRecoveryMs } : config,
      { ...snapshot, state: 'recovering', phaseElapsedMs: 0 },
      target,
      horizonMs - patternEnd,
    );
    return tail === null ? null : patternEnd + tail;
  }

  step(stepMs: number, playerPosition: Vec2): void {
    if (this._variant === 'arqueiro') {
      this.stepArcher(stepMs, playerPosition);
      return;
    }
    const anchor = this.anchor;
    const dx = playerPosition.x - anchor.x;
    const dy = playerPosition.y - anchor.y;
    const distanceToPlayer = Math.hypot(dx, dy);
    this.measurePlayerVelocity(stepMs, playerPosition);
    this.playerPosition = { x: playerPosition.x, y: playerPosition.y };
    this.lungeLandedThisTick = false;
    this.lungeCooldownMs = Math.max(0, this.lungeCooldownMs - stepMs);
    this.chargeCooldownMs = Math.max(0, this.chargeCooldownMs - stepMs);
    this.chainCooldownMs = Math.max(0, this.chainCooldownMs - stepMs);
    this.ageMs += stepMs;
    if (this.hp <= 0) this.clearPredictive(); // a dead boss queues nothing
    if (!this.playerBlocking) this.holdElapsedMs = 0; // the guard dropped: the next hold starts over
    const sinceBefore = this.sincePatternMs;
    // The pause clock only runs while the elite is free (idle/chasing): any pattern, stagger or parry restarts it.
    if (this.state === 'idle' || this.state === 'chasing') this.sincePatternMs += stepMs;
    else this.sincePatternMs = 0;

    // The lunge ended (full travel or wall) with its dodge window still open: close it through the normal expiry
    // path on the next step (after Encounter evaluated the final charge tick), so a retreat is inferred in time
    // and the stale window cannot outlive the recovery.
    if (this.state !== 'lunging' && this.lungeDodgeOppId) {
      this.opp.expire(this.lungeDodgeOppId);
      this.lungeDodgeOppId = null;
    }

    let holdingNow = false;
    if ((this.state === 'idle' || this.state === 'chasing') && this.barrageRemaining > 0) {
      // Barrage: no pattern draw (the PRNG is not consumed), no first-attack delay, own pause.
      this.dropChain(); // the barrage takes over: a pending chained lunge is dropped
      if (distanceToPlayer <= ATTACK_RANGE * this._bodyScale && this.sincePatternMs >= this.barragePauseMs) {
        this._activeRuleId = 'assaltante.attack';
        this.barrageRemaining--;
        this.barrageStrikeActive = true;
        this.startPattern('swing', dx, dy, distanceToPlayer);
      } else {
        this._activeRuleId = 'assaltante.chase';
        this.chase(stepMs, dx, dy, distanceToPlayer);
      }
    } else if ((this.state === 'idle' || this.state === 'chasing') && this.chainQueued) {
      // Chained lunge (B): the second lunge, through the normal lunge start (full telegraph), with no draw and no
      // pattern pause; dropped when the player is beyond the long charge's reach.
      this.chainQueued = false;
      if (distanceToPlayer <= LONG_LUNGE.maxDistance) {
        this._activeRuleId = 'assaltante.lunge';
        this.bus.emit('boss.counter', { kind: 'chain_fired' });
        this.startLunge(dx, dy, distanceToPlayer, this.tuning.lungeCooldownScale);
      } else {
        this.bus.emit('boss.counter', { kind: 'chain_dropped' });
        this._activeRuleId = 'assaltante.chase';
        this.chase(stepMs, dx, dy, distanceToPlayer);
      }
    } else if ((this.state === 'idle' || this.state === 'chasing') && this.holdsForGuard(stepMs, distanceToPlayer)) {
      // Guard hold (D): stand still facing the player, no strike, and the pause clock does not run.
      this.sincePatternMs = sinceBefore;
      this.holdElapsedMs += stepMs;
      if (!this.holdActive) {
        this.holdActive = true;
        this.holdTotalMs = 0;
        this.bus.emit('boss.counter', { kind: 'hold_start' });
      }
      this.holdTotalMs += stepMs;
      holdingNow = true;
      this.state = 'idle';
      this._activeRuleId = 'assaltante.hold';
      this.aimAt(dx, dy, distanceToPlayer);
    } else if (this.state === 'idle' || this.state === 'chasing') {
      const bb: Blackboard = {
        distanceToPlayer,
        state: this.state,
        lungeReady: this.lungeCooldownMs <= 0,
        chargeReady: this.chargeCooldownMs <= 0,
        patternReady: this.patternReady,
        ...(this._bodyScale !== 1 ? { reachScale: this._bodyScale } : {}),
      };
      const tuning = this.tuning;
      const rule = choosePatternRule(bb, this.prng, tuning.lungeWeightMult, this.tiltBias);
      this._activeRuleId = rule.id;
      if (rule.pattern === 'swing' || rule.pattern === 'combo' || rule.pattern === 'slam') {
        this.startPattern(rule.pattern, dx, dy, distanceToPlayer);
      } else if (rule.pattern === 'lunge') {
        this.startLunge(dx, dy, distanceToPlayer, tuning.lungeCooldownScale);
        // Chained lunge (B): armed only by a lunge the draw chose, at most once per PREDICTIVE.chainMs.
        if (this.hasCounter('chain') && this.chainCooldownMs <= 0) {
          this.chainQueued = true;
          this.chainCooldownMs = PREDICTIVE.chainMs;
          this.bus.emit('boss.counter', { kind: 'chain_armed' });
        }
      } else {
        this.chase(stepMs, dx, dy, distanceToPlayer);
      }
    }
    if (!holdingNow) this.endHold(); // the hold ended: guard dropped, cap reached or the boss moved on

    this.phaseElapsedMs += stepMs;

    if (this.state === 'lunging') {
      this.stepLunge(stepMs, dx, dy, distanceToPlayer);
      return;
    }

    if (this.state === 'attacking') {
      if (this.phaseElapsedMs >= this.strikeTelegraphMs + this.strikeActiveMs) {
        if (this.patternKind === 'combo' && this.comboStrike === 1) {
          this.startSecondComboStrike(dx, dy, distanceToPlayer);
          return;
        }
        if (this.barrageStrikeActive) {
          this.barrageStrikeActive = false;
          if (this.barrageRemaining > 0) {
            // Mid-barrage: straight back to idle (no recovery, no punish window); the swing's dodge
            // window expires on its own. The next swing waits only the barrage pause.
            this.state = 'idle';
            this.phaseElapsedMs = 0;
            this.activeOppId = null;
            return;
          }
        }
        const punishMs = this.patternKind === 'slam' ? ELITE.slamRecoveryMs : RECOVERY_MS;
        this.state = 'recovering';
        this.phaseElapsedMs = 0;
        this.recoveryDurationMs = punishMs;
        this.playerWasInRangeDuringPunish = false;
        this.activeOppId = this.opp.open('punish', 'assaltante.recover', punishMs, () =>
          this.playerWasInRangeDuringPunish
            ? { outcome: 'expired' }
            : { outcome: 'invalid', reason: 'out_of_range' },
        );
      }
      return;
    }

    if (this.state === 'recovering') {
      // The player's own reach to this body: a grown body is reached from further, by its extra half width.
      if (distanceToPlayer <= ATTACK_REACH + this.bodyReachBonus) {
        this.playerWasInRangeDuringPunish = true;
      }
      if (this.phaseElapsedMs >= this.recoveryDurationMs) {
        this.recoveryDurationMs = RECOVERY_MS;
        this.state = 'idle';
        this.phaseElapsedMs = 0;
        this.activeOppId = null;
      }
      return;
    }
  }

  /**
   * Archer step (decisions in archerBehavior): keep the distance band, telegraph a shot for ARCHER.telegraphMs
   * standing still (aim following the player), fire (attack_start {kind:'shot'}, then the dodge window, then the
   * shot is ready for takeShot), recover briefly with no punish window. The body is always base size here.
   */
  private stepArcher(stepMs: number, playerPosition: Vec2): void {
    const dx = playerPosition.x - this._position.x;
    const dy = playerPosition.y - this._position.y;
    const distanceToPlayer = Math.hypot(dx, dy);
    const prev = this.prevPlayerPosition;
    this.playerVelocity =
      prev && stepMs > 0
        ? { x: ((playerPosition.x - prev.x) * 1000) / stepMs, y: ((playerPosition.y - prev.y) * 1000) / stepMs }
        : { x: 0, y: 0 };
    this.prevPlayerPosition = { x: playerPosition.x, y: playerPosition.y };
    this.playerPosition = { x: playerPosition.x, y: playerPosition.y };
    this.archerCooldown = Math.max(0, this.archerCooldown - stepMs);
    this.ageMs += stepMs;

    if (this.state === 'idle' || this.state === 'chasing') {
      if (canShoot({ cooldownMs: this.archerCooldown, distance: distanceToPlayer, cornered: this.cornered })) {
        this.state = 'attacking';
        this._activeRuleId = 'arqueiro.shot';
        this.phaseElapsedMs = 0;
        this.archerCooldown = archerCooldownMs(this._wisdom);
        this.aimShotNow(playerPosition);
      } else {
        this._activeRuleId = 'arqueiro.move';
        this.archerReposition(stepMs, { x: dx, y: dy });
      }
    }

    this.phaseElapsedMs += stepMs;

    if (this.state === 'attacking') {
      const aim = this.aimShotNow(playerPosition);
      if (this.phaseElapsedMs >= ARCHER.telegraphMs) this.fireShot(aim.flightMs);
      return;
    }

    if (this.state === 'recovering' && this.phaseElapsedMs >= this.recoveryDurationMs) {
      this.recoveryDurationMs = RECOVERY_MS;
      this.state = 'idle';
      this.phaseElapsedMs = 0;
    }
  }

  /** Points the aim at the player (with the wisdom lead) and returns the flight time to the aim point. */
  private aimShotNow(playerPosition: Vec2): { flightMs: number } {
    const aim = aimShot(this._position, playerPosition, this.playerVelocity, this._wisdom, this._attackDirection);
    this._attackDirection = aim.dir;
    return aim;
  }

  private fireShot(flightMs: number): void {
    const windowMs = shotWindowMs(flightMs);
    this.pendingShot = {
      origin: { x: this._position.x + this.width / 2, y: this._position.y + this.height / 2 },
      dir: { x: this._attackDirection.x, y: this._attackDirection.y },
      speed: archerShotSpeed(this._wisdom),
      damage: ARCHER.shotDamage,
      range: ARCHER.shotRange,
      windowMs,
    };
    // attack start first: it is the cause of the dodge window (log order = causal order)
    this.bus.emit('enemy.attack_start', { kind: 'shot' });
    this.shotOppId = this.opp.open('dodge', 'arqueiro.shot', windowMs);
    this.state = 'recovering';
    this.phaseElapsedMs = 0;
    this.recoveryDurationMs = ARCHER_RECOVERY_MS;
  }

  /**
   * One movement step. A retreat that makes no progress (arena corner/edge) leaves the archer standing still and
   * cornered, so it shoots on its next cooldown; a blocked strafe switches side.
   */
  private archerReposition(stepMs: number, toPlayer: Vec2): void {
    const away = { x: -this._attackDirection.x, y: -this._attackDirection.y };
    const move = archerMove(toPlayer, this.strafeSign, away);
    const before = this._position;
    const after = clampToArena(applyMovement(before, move.dir, move.speed, stepMs), this.width, this.height, ARENA_BOUNDS);
    const intended = (move.speed * stepMs) / 1000;
    const moved = Math.hypot(after.x - before.x, after.y - before.y);
    const stuck = moved < intended * ARCHER_PROGRESS_EPSILON;
    this.cornered = move.mode === 'retreat' && stuck;
    if (move.mode === 'strafe' && stuck) this.strafeSign = this.strafeSign === 1 ? -1 : 1;
    this.state = stuck ? 'idle' : 'chasing';
    if (!stuck) this._position = after;
    // Facing the player; with the player on the same spot it keeps the last facing (the retreat fallback above).
    if (toPlayer.x !== 0 || toPlayer.y !== 0) this._attackDirection = normalizeVelocity(toPlayer.x, toPlayer.y);
  }

  /** Normal lunge start (telegraph and travel by distance, cooldown restart, attack_start, dodge window). */
  private startLunge(dx: number, dy: number, distanceToPlayer: number, cooldownScale: number): void {
    this.state = 'lunging';
    this.phaseElapsedMs = 0;
    this.holdElapsedMs = 0; // the guard hold is per attack
    this.lungeMoving = false;
    this.lungeTravelled = 0;
    this.lungeLong = distanceToPlayer > LUNGE.maxDistance;
    this.lungeTelegraphMs = this.lungeLong ? LONG_LUNGE.telegraphMs : LUNGE.telegraphMs;
    this.lungeMaxTravel = this.lungeLong ? longTravelFor(distanceToPlayer) : LUNGE.maxTravel;
    if (this.lungeLong) this.chargeCooldownMs = scaledCooldownMs(LONG_LUNGE.cooldownMs, cooldownScale);
    else this.lungeCooldownMs = scaledCooldownMs(LUNGE.cooldownMs, cooldownScale);
    this._attackDirection = distanceToPlayer > 0 ? normalizeVelocity(dx, dy) : this._attackDirection;
    this.bus.emit('enemy.attack_start', { kind: 'lunge' });
    this.activeOppId = this.opp.open('dodge', 'assaltante.lunge', lungeWindowMs(this.lungeLong));
    this.lungeDodgeOppId = this.activeOppId;
  }

  /**
   * Guard hold (D): the hold counter is in force, the player is guarding within strike range, a strike would start
   * now, and one more step stays within the hold cap. Past the cap the draw runs and the boss strikes anyway.
   */
  private holdsForGuard(stepMs: number, distanceToPlayer: number): boolean {
    if (!this.playerBlocking || !this.patternReady) return false;
    if (distanceToPlayer > ATTACK_RANGE * this._bodyScale) return false;
    const cap = this.holdCapMs;
    return cap > 0 && this.holdElapsedMs + stepMs <= cap;
  }

  /** Player velocity (px/s) from the previous step's position; zero on the first step after a (re)spawn. */
  private measurePlayerVelocity(stepMs: number, playerPosition: Vec2): void {
    const prev = this.prevPlayerPosition;
    this.playerVelocity =
      prev && stepMs > 0
        ? { x: ((playerPosition.x - prev.x) * 1000) / stepMs, y: ((playerPosition.y - prev.y) * 1000) / stepMs }
        : { x: 0, y: 0 };
    this.prevPlayerPosition = { x: playerPosition.x, y: playerPosition.y };
  }

  private chase(stepMs: number, dx: number, dy: number, distanceToPlayer: number): void {
    this.state = 'chasing';
    // Shadow (A): aim at the interception point, player + velocity x time-to-reach x lead. Only the direction
    // changes: the speed stays chaseSpeed (advance cap included). Lead 0 keeps the base numbers untouched.
    const lead = this.shadowLead;
    const speed = this.chaseSpeed;
    if (lead > 0 && distanceToPlayer > 0 && speed > 0) {
      const reachS = distanceToPlayer / speed;
      dx += this.playerVelocity.x * reachS * lead;
      dy += this.playerVelocity.y * reachS * lead;
      distanceToPlayer = Math.hypot(dx, dy);
    }
    const direction = distanceToPlayer > 0 ? normalizeVelocity(dx, dy) : { x: 0, y: 0 };
    if (distanceToPlayer > 0) this._attackDirection = direction;
    this._position = clampToArena(
      applyMovement(this._position, direction, this.chaseSpeed, stepMs),
      this.width,
      this.height,
      ARENA_BOUNDS,
    );
  }

  /** Lunge: telegraph standing still (aim follows the player), then a straight charge locked on the final aim. */
  private stepLunge(stepMs: number, dx: number, dy: number, distanceToPlayer: number): void {
    if (!this.lungeMoving) {
      if (distanceToPlayer > 0) this._attackDirection = normalizeVelocity(dx, dy);
      if (this.lungeLong) this.lungeMaxTravel = longTravelFor(distanceToPlayer);
      if (this.phaseElapsedMs >= this.lungeTelegraphMs) {
        this.lungeMoving = true;
        this.lungeLockPlayerPosition = { x: this.playerPosition.x, y: this.playerPosition.y };
        this.lungeTravelled = 0;
      }
      return;
    }

    const intended = Math.min((LUNGE.speed * stepMs) / 1000, this.lungeMaxTravel - this.lungeTravelled);
    const before = this._position;
    this._position = clampToArena(
      { x: before.x + this._attackDirection.x * intended, y: before.y + this._attackDirection.y * intended },
      this.width,
      this.height,
      ARENA_BOUNDS,
    );
    const moved = Math.hypot(this._position.x - before.x, this._position.y - before.y);
    this.lungeTravelled += moved;
    const anchor = this.anchor;
    const px = this.playerPosition.x - anchor.x;
    const py = this.playerPosition.y - anchor.y;
    const lx = this.lungeLockPlayerPosition.x - anchor.x;
    const ly = this.lungeLockPlayerPosition.y - anchor.y;
    const contact = this.lungeContactDistance;
    this.lungeLandedThisTick = Math.hypot(px, py) <= contact || Math.hypot(lx, ly) <= contact;

    const hitWall = moved < intended - 1e-6;
    if (hitWall || this.lungeTravelled >= this.lungeMaxTravel - 1e-6) {
      this.endLunge(LUNGE.recoveryMs);
    }
  }

  private endLunge(punishMs: number): void {
    this.state = 'recovering';
    this.phaseElapsedMs = 0;
    this.lungeMoving = false;
    this.playerWasInRangeDuringPunish = false;
    this.recoveryDurationMs = RECOVERY_MS;
    this.activeOppId = this.opp.open('punish', 'assaltante.recover', punishMs, () =>
      this.playerWasInRangeDuringPunish
        ? { outcome: 'expired' }
        : { outcome: 'invalid', reason: 'out_of_range' },
    );
  }

  onPlayerDodgeSuccess(): void {
    if (this._variant === 'arqueiro') {
      // A dodge through the archer's shot answers its window.
      if (this.shotOppId) this.opp.resolve(this.shotOppId, 'taken');
      this.shotOppId = null;
      return;
    }
    if (this.isCommitted && this.activeOppId) {
      this.opp.resolve(this.activeOppId, 'taken');
      if (this.activeOppId === this.lungeDodgeOppId) this.lungeDodgeOppId = null;
      this.activeOppId = null;
    }
  }

  onPlayerParrySuccess(): void {
    if (!this.isCommitted || !this.activeOppId) return;
    this.opp.resolve(this.activeOppId, 'taken');
    this.clearBarrage(); // a parry cancels the barrage
    this.clearPredictive(); // and the chained lunge and the guard hold
    this.lungeDodgeOppId = null;
    this.lungeMoving = false;
    this.lungeLandedThisTick = false;
    this.state = 'recovering';
    this.phaseElapsedMs = 0;
    this.playerWasInRangeDuringPunish = false;
    this.activeOppId = this.opp.open('punish', 'assaltante.recover', PARRY_BONUS_RECOVERY_MS, () =>
      this.playerWasInRangeDuringPunish
        ? { outcome: 'expired' }
        : { outcome: 'invalid', reason: 'out_of_range' },
    );
  }

  onPlayerHitLanded(): void {
    if (this.state === 'recovering' && this.activeOppId) {
      this.opp.resolve(this.activeOppId, 'taken');
      this.activeOppId = null;
    }
  }

  onPlayerWrongAction(attempt: ActionId): void {
    if (this.isCommitted && this.activeOppId) {
      this.opp.resolve(this.activeOppId, 'missed', { attempt });
      if (this.activeOppId === this.lungeDodgeOppId) this.lungeDodgeOppId = null;
      this.activeOppId = null;
    }
  }
}
