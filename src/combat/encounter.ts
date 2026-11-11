// src/combat/encounter.ts
import { EventBus } from '../core/eventBus';
import type { GameEvents } from '../core/events';
import { OpportunitySystem } from '../opportunity/opportunitySystem';
import { PlayerController } from './playerController';
import { AssaltanteController } from './assaltanteController';
import { ProfileAccumulator } from '../profile/profileAccumulator';
import type { ProfileSink } from '../profile/profileSink';
import { sectorOverlapsBox } from './sector';
import { PERFECT_DODGE_MS } from './actionDefs';
import { STAMINA_COST } from './stamina';
import { ELITE } from './eliteDefs';
import { ATTACK_REACH, PLAYER_DAMAGE_BY_ACTION_TYPE, PLAYER_MAX_HP } from './movementDefs';
import type { AABB, Vec2 } from './types';
import type { InvalidReason } from '../opportunity/types';
import { resolveAction, lockedMs, ACTION_REGISTRY } from './actionRegistry';
import { HitStop, HITSTOP_STEPS } from './hitstop';
import { isPatientAttack } from './patience';
import { ProjectileSystem } from './projectile';
import { ItemSystem, ITEM } from '../game/items';
import type { BossBrain } from '../boss/bossBrain';
import type { PredictiveBrain } from '../boss/predictive/predictiveBrain';
import { KitingDetector } from '../enemy/pressure';
import { ARCHER_SIDESTEP_BAND_PX, type EnemyVariant } from './archerDefs';

export class Encounter<P extends ProfileSink = ProfileAccumulator> {
  readonly bus: EventBus<GameEvents>;
  readonly opportunities: OpportunitySystem;
  readonly player: PlayerController;
  readonly assaltante: AssaltanteController;
  readonly projectiles = new ProjectileSystem();
  /** The archer's shots in flight (swept against the player's hurtbox). */
  readonly enemyProjectiles = new ProjectileSystem();
  /** Simulation freeze on impacts; consumed by TelemetryStack.step. */
  readonly hitStop = new HitStop();
  readonly items: ItemSystem;
  /** Optional profile-driven boss brain; null keeps the plain elite behavior. */
  boss: BossBrain | null = null;
  /** Optional predictive layer (6a), stepped with the same inputs as `boss`; null changes nothing. */
  predictiveBoss: PredictiveBrain | null = null;
  /** Kiting level k of the current encounter (reset on every enemy respawn). */
  readonly kiting = new KitingDetector();
  /**
   * Opt-in enemy tuning (set by the telemetry stack's `enemies` option): when on, the kiting level is fed to the
   * encounter's enemy every step outside the boss room (the Assaltante uses it; during archer encounters it is fed
   * too but ignored, since the archer's controller does not read tuning). Off by default, which keeps the 0.0.7 behavior.
   */
  enemyTuningEnabled = false;
  // Player position at the end of the previous step, for the measured speed.
  private prevPlayerPos: Vec2 | null = null;
  /**
   * Write side of the profile. Defaults to a fresh `ProfileAccumulator` so
   * existing call sites (and tests that read `encounter.profile.domain(...)`)
   * keep working; `RunDirector`/telemetry inject a `RecordingProfile` so the
   * profile outlives encounters and runs.
   */
  readonly profile: P;
  // Guards dim 4: at most one recordDefense() (or unmitigated-hit event) per
  // attack window. Reset whenever the Assaltante opens a new 'dodge'
  // opportunity (i.e. starts a new attack).
  private defenseRecordedThisAttack = false;
  // Whether the first landing tick of the current attack was already processed
  // (reset with defenseRecordedThisAttack when a 'dodge' opp opens).
  private firstLandingProcessed = false;
  // The dodge opp of the CURRENT attack: a close of an older dodge opp must not touch the flag or record a retreat.
  private currentDodgeOppId: string | null = null;
  // At most one damage application per player action: the attack sector
  // overlaps the hurtbox on every tick of the active phase, so without this
  // one light attack would deal its damage ~6 times. Reset on every
  // player.action (for charged actions that event fires on release, before
  // the active phase starts).
  private hitAppliedThisAction = false;
  // Archer shots in flight -> the dodge opp opened with each. A hit or an expiry only resolves its own window.
  private readonly shotOppByProjectile = new Map<number, string>();
  // The shot's window expired with its projectile still in flight (the 350-800 ms window is often shorter than
  // the flight): the retreat waits for the projectile, so a late hit resolves the window instead (one resolution).
  private deferredRetreatOppId: string | null = null;

  constructor(playerHurtbox: AABB, assaltanteHurtbox: AABB, profile?: P) {
    this.bus = new EventBus<GameEvents>();
    this.opportunities = new OpportunitySystem(this.bus);
    this.items = new ItemSystem(this.bus);
    this.player = new PlayerController(this.bus, playerHurtbox);
    this.assaltante = new AssaltanteController(this.bus, this.opportunities, assaltanteHurtbox);
    this.profile = profile ?? (new ProfileAccumulator() as unknown as P);

    this.bus.on('player.action', (e) => {
      this.hitAppliedThisAction = false;
      this.profile.recordAction(e.actionType, e.weaponId);
      if (this.assaltante.isCommitted) {
        this.assaltante.onPlayerWrongAction(e.actionId);
      }
      // Patience is "attacks started with no melee threat imminent": meaningless against the archer.
      if (this.isArcher) return;

      const exposureMs = lockedMs(resolveAction(e.actionId));
      const isPatient = isPatientAttack(exposureMs, [this.assaltante], this.player.hurtbox());
      // Dim 6's denominator is meant to be "total attacks initiated." Every
      // ActionType in today's registry is an attack, so this is safe as-is;
      // if a non-attack action type (e.g. a future 'utility' heal/guard-stance)
      // is ever added, this handler needs a guard on e.actionType to avoid
      // polluting the denominator with non-attack actions.
      this.profile.record('patience', isPatient ? 1 : 0, 1);
    });

    this.bus.on('enemy.hurt', (e) => {
      // Only light/heavy/charged freeze: bow.shot is a 'throw' and item.* ids are not in the registry.
      const type = ACTION_REGISTRY.get(e.actionId)?.actionType;
      if (type === 'light' || type === 'heavy' || type === 'charged') this.hitStop.request(HITSTOP_STEPS[type]);
    });
    this.bus.on('player.hurt', () => this.hitStop.request(HITSTOP_STEPS.hurt));
    this.bus.on('player.defense', (e) => {
      if (e.label === 'parry') this.hitStop.request(HITSTOP_STEPS.parry);
      else if (e.perfect) this.hitStop.request(HITSTOP_STEPS.perfect);
    });

    this.bus.on('opp.open', (e) => {
      if (e.type === 'dodge') {
        this.currentDodgeOppId = e.opp_id;
        this.defenseRecordedThisAttack = false;
        this.firstLandingProcessed = false;
      }
    });

    this.bus.on('opp.close', (e) => {
      if (e.type === 'punish' && e.outcome !== 'invalid' && !this.isArcher) {
        this.profile.recordOutcome('punish', e.outcome);
      }
      if (
        e.type === 'dodge' &&
        e.outcome === 'expired' &&
        e.opp_id === this.currentDodgeOppId &&
        !this.defenseRecordedThisAttack
      ) {
        if (this.shotInFlightFor(e.opp_id)) this.deferredRetreatOppId = e.opp_id;
        else this.recordRetreat();
      }
      // A shot window closed as invalid (respawn, archer/boss configure): its projectile must not hit later.
      if (e.type === 'dodge' && e.outcome === 'invalid' && this.shotInFlightFor(e.opp_id)) this.clearEnemyShots();
    });
  }

  private get isArcher(): boolean {
    return this.assaltante.variant === 'arqueiro';
  }

  private shotInFlightFor(oppId: string): boolean {
    for (const id of this.shotOppByProjectile.values()) if (id === oppId) return true;
    return false;
  }

  private recordRetreat(): void {
    this.defenseRecordedThisAttack = true;
    this.profile.recordDefense('retreat');
    this.bus.emit('player.defense', { label: 'retreat' });
  }

  /** Drops every archer shot in flight (and a retreat waiting on one): nothing of a closed encounter hits later. */
  private clearEnemyShots(): void {
    this.enemyProjectiles.clear();
    this.shotOppByProjectile.clear();
    this.deferredRetreatOppId = null;
  }

  setPlayerMoveInput(dx: number, dy: number): void {
    this.player.setMoveInput(dx, dy);
  }

  /**
   * Fresh enemy at `position`; see AssaltanteController.respawn for `reason`. Without `variant` the controller
   * keeps the variant it plays (the old behaviour); 'arqueiro' makes it the archer with `wisdom` (default: the W it
   * already has), 'assaltante' brings back the melee enemy (with `wisdom` set when given).
   */
  respawnEnemy(position: Vec2, reason: InvalidReason, variant?: EnemyVariant, wisdom?: number): void {
    // No hitStop.reset(): the killing blow's freeze must survive the respawn that follows it.
    this.assaltante.respawn(position, reason);
    // The variant switches after the respawn above, so the old windows close with `reason` (the switch's own
    // respawn finds none open and keeps the position).
    if (variant === 'arqueiro') {
      this.assaltante.configureArcher({ wisdom: wisdom ?? this.assaltante.wisdom });
    } else if (variant === 'assaltante') {
      this.assaltante.clearArcher();
      if (wisdom !== undefined) this.assaltante.setWisdom(wisdom);
    }
    this.kiting.reset();
    this.projectiles.clear();
    this.clearEnemyShots();
    this.defenseRecordedThisAttack = false;
    this.firstLandingProcessed = false;
  }

  /** Start-of-run player. */
  resetPlayer(position: Vec2): void {
    this.player.reset(position);
    this.prevPlayerPos = null;
    this.hitStop.reset();
    this.projectiles.clear();
    this.hitAppliedThisAction = false;
  }

  /**
   * Uses the held item. Ignored (no event) with an empty slot or when the
   * player could not start an attack right now (same gate). Records a
   * weaponless 'utility' action; weapon repertoire and patience are untouched.
   */
  useItem(): void {
    if (!this.items.held || !this.player.canAct) return;
    // Centre-consistent (boss body may be bigger); exactly `position` for the ordinary enemy.
    const enemyPos = this.assaltante.distanceAnchor;
    const result = this.items.use({ playerHp: this.player.hp, enemyPos, playerPos: this.player.position });
    if (!result) return;
    this.profile.recordAction('utility');
    this.player.lockAttack(ITEM.useLockMs);
    if (result.kind === 'heal') {
      this.player.hp = Math.min(PLAYER_MAX_HP, this.player.hp + (result.heal ?? 0));
    } else if (result.kind === 'bomb' && result.bombHit) {
      this.assaltante.takeDamage(ITEM.bombDamage);
      this.assaltante.stagger(ITEM.bombStaggerMs);
      this.bus.emit('enemy.hurt', { dmg: ITEM.bombDamage, hp_after: this.assaltante.hp, actionId: 'item.bomb' });
    }
  }

  step(stepMs: number): void {
    // Predictive boss inputs (inert without boss advice): the guard signal BossBrain also reads, and a downed player.
    this.assaltante.setPlayerBlocking(this.player.isBlocking);
    if (this.player.isDead) this.assaltante.onPlayerDown();
    this.assaltante.step(stepMs, this.player.position);
    this.player.step(stepMs);
    const launch = this.player.takeLaunch();
    if (launch) this.projectiles.spawn(launch);
    // The shot's dodge window was opened in the enemy step just above, so it is the current one.
    const shot = this.assaltante.takeShot();
    if (shot && this.currentDodgeOppId !== null) {
      const id = this.enemyProjectiles.spawn({
        origin: shot.origin,
        dir: shot.dir,
        actionId: 'arqueiro.shot',
        speed: shot.speed,
        damage: shot.damage,
        range: shot.range,
      });
      this.shotOppByProjectile.set(id, this.currentDodgeOppId);
    }

    // Parry, block, the unmitigated hit and the dodge credit are all gated by
    // defenseRecordedThisAttack: the hitbox keeps overlapping every tick for
    // the rest of the ~150ms swing, so without it a parry could refire after a
    // block already resolved the window, absorbBlockHit()/enterStagger() would
    // refire every tick and the dodge would be credited (and refunded) again.
    // The dodge is credited at the STRIKE, not at the button press. On the
    // first landing tick of an attack, being invulnerable is enough (a dash may
    // carry the player out of the sector and still counts). On later landing
    // ticks it only counts if the sector overlaps the player, so a dash pressed
    // after the strike cannot rescue a player who was never in it.
    // Otherwise the parry/block/hit logic runs on overlap.
    const enemyAttack = this.assaltante.attackHitbox();
    const landing = this.assaltante.strikeLanding();
    const firstLandingTick = landing && !this.firstLandingProcessed;
    if (landing) this.firstLandingProcessed = true;
    const overlaps = enemyAttack !== null && sectorOverlapsBox(enemyAttack, this.player.hurtbox());
    // An invulnerable player is never hit: overlap alone (post-step hurtbox) also credits the
    // dodge, which covers a lunge whose landing was computed from the pre-step player position.
    if (
      !this.defenseRecordedThisAttack &&
      this.player.isInvulnerable &&
      ((landing && firstLandingTick) || overlaps)
    ) {
      const age = this.player.dashAgeMs;
      const perfect = age !== null && age <= PERFECT_DODGE_MS;
      this.assaltante.onPlayerDodgeSuccess();
      this.defenseRecordedThisAttack = true;
      this.profile.recordDefense('dodge');
      if (perfect) {
        // Logged before the refund so the context stamina is the pre-refund value.
        this.bus.emit('player.defense', { label: 'dodge', perfect: true, refund: STAMINA_COST.dodge });
        this.player.refundDodge();
      } else {
        this.bus.emit('player.defense', { label: 'dodge' });
      }
    } else if (overlaps && !this.player.isInvulnerable) {
      if (!this.defenseRecordedThisAttack && this.player.isParryTiming) {
        this.assaltante.onPlayerParrySuccess();
        this.recordDefenseOnce('parry');
      } else if (!this.defenseRecordedThisAttack && this.player.isBlocking) {
        this.player.absorbBlockHit();
        this.recordDefenseOnce('block');
      } else if (!this.defenseRecordedThisAttack) {
        this.player.enterStagger();
        this.bus.emit('player.hit_unmitigated', {});
        const strikeDamage = this.assaltante.currentStrikeDamage;
        this.player.takeDamage(strikeDamage);
        this.bus.emit('player.hurt', { dmg: strikeDamage, hp_after: this.player.hp });
        this.defenseRecordedThisAttack = true; // no dim-4 label, but the window is "resolved"
      }
    }

    const playerAttack = this.player.attackHitbox();
    if (playerAttack && sectorOverlapsBox(playerAttack, this.assaltante.hurtbox())) {
      this.assaltante.onPlayerHitLanded();
      const action = this.player.currentActionDef;
      if (action && !this.hitAppliedThisAction) {
        this.hitAppliedThisAction = true;
        const dmg = PLAYER_DAMAGE_BY_ACTION_TYPE[action.actionType] * this.items.damageMultiplier;
        this.assaltante.takeDamage(dmg);
        this.bus.emit('enemy.hurt', { dmg, hp_after: this.assaltante.hp, actionId: action.id });
        // Only a charged hit interrupts the elite; light, heavy and projectile hits do not.
        if (action.actionType === 'charged' && !this.assaltante.isDead) this.assaltante.stagger(ELITE.chargedStaggerMs);
      }
    }

    // Projectiles: swept against the enemy's hurtbox after its own step. A hit
    // lands once (the projectile is removed by the system), and the enemy dying
    // on it leaves nothing in flight.
    if (this.assaltante.isDead) {
      this.projectiles.clear();
    } else {
      const { hits, expired } = this.projectiles.step(stepMs, this.assaltante.hurtbox());
      for (const id of expired) this.bus.emit('projectile.expire', { id });
      for (const id of hits) {
        if (this.assaltante.isDead) break;
        const dmg = PLAYER_DAMAGE_BY_ACTION_TYPE.throw * this.items.damageMultiplier;
        this.assaltante.onPlayerHitLanded();
        this.assaltante.takeDamage(dmg);
        this.bus.emit('projectile.hit', { id, dmg });
        this.bus.emit('enemy.hurt', { dmg, hp_after: this.assaltante.hp, actionId: 'bow.shot' });
      }
      if (this.assaltante.isDead) this.projectiles.clear();
    }

    this.stepEnemyShots(stepMs);

    this.items.step(stepMs, this.player.hurtbox(), this.assaltante.distanceAnchor);

    // Must run last: if a hit/dodge was resolved above this tick, the opportunity
    // needs to be removed before its own expiry check fires here — otherwise a
    // same-call race would close it as 'expired' one tick early.
    this.opportunities.step(stepMs);

    // Measured from the boss's centre-consistent anchor (exactly `position` at bodyScale 1).
    const enemyAnchor = this.assaltante.distanceAnchor;
    const dx = enemyAnchor.x - this.player.position.x;
    const dy = enemyAnchor.y - this.player.position.y;
    const distance = Math.hypot(dx, dy);
    const stepSeconds = stepMs / 1000;
    // The boss's bigger body counts as near from the same gap to its edge (0 bonus for the ordinary enemy).
    const reachBonus = this.assaltante.bodyReachBonus;
    // "Time within melee reach" says nothing against the archer: its encounters stay out of dim distance.
    if (!this.isArcher) {
      this.profile.record('distance', distance <= ATTACK_REACH + reachBonus ? stepSeconds : 0, stepSeconds);
    }

    const pos = this.player.position;
    const prev = this.prevPlayerPos;
    const playerSpeed = prev ? Math.hypot(pos.x - prev.x, pos.y - prev.y) / stepSeconds : 0;
    this.prevPlayerPos = { x: pos.x, y: pos.y };
    // Never on a death tick: a barrage would be logged just before enemy.death / player.death.
    if (this.boss && !this.assaltante.isDead && !this.player.isDead) {
      const bossFree =
        (this.assaltante.state === 'idle' || this.assaltante.state === 'chasing') &&
        !this.assaltante.isBarraging;
      this.boss.step(stepMs, { playerBlocking: this.player.isBlocking, playerSpeed, distance: distance - reachBonus, bossFree });
      // Raw position-to-position distance: the same value the telemetry context (ctx.dist) trains the model on.
      this.predictiveBoss?.step(stepMs, { bossFree, distance, playerBlocking: this.player.isBlocking, stamina: this.player.stamina.value });
    }
    if (this.enemyTuningEnabled && this.boss === null) {
      this.kiting.step(stepMs, distance);
      this.assaltante.setKitingLevel(this.kiting.level);
    }
  }

  /**
   * Archer shots: swept against the player's hurtbox. Each hit resolves its own window once, like a melee strike:
   * an invulnerable player gets the dodge credit, a raised guard blocks the shot fully (costs stamina, no HP lost, like a melee block), otherwise stagger + the
   * shot's damage. No parry. A dash that makes the shot pass by is a dodge too (sidestep, below). A shot that reaches its range logs eprojectile.expire (and records the retreat its
   * window was waiting for). Nothing in flight survives the archer's death or the enemy no longer being the archer.
   */
  private stepEnemyShots(stepMs: number): void {
    if (this.enemyProjectiles.active.length === 0) return;
    if (!this.isArcher || this.assaltante.isDead) {
      this.clearEnemyShots();
      return;
    }
    const { hits, expired, hitDamage } = this.enemyProjectiles.step(stepMs, this.player.hurtbox());
    for (const id of expired) {
      const oppId = this.shotOppByProjectile.get(id);
      this.shotOppByProjectile.delete(id);
      this.bus.emit('eprojectile.expire', { id });
      if (oppId !== undefined && oppId === this.deferredRetreatOppId) {
        this.deferredRetreatOppId = null;
        if (oppId === this.currentDodgeOppId && !this.defenseRecordedThisAttack) this.recordRetreat();
      }
    }
    for (const id of hits) {
      const oppId = this.shotOppByProjectile.get(id);
      this.shotOppByProjectile.delete(id);
      // Only the current window can be resolved, once (a stale shot is dropped without effect).
      if (oppId === undefined || oppId !== this.currentDodgeOppId || this.defenseRecordedThisAttack) continue;
      if (this.deferredRetreatOppId === oppId) this.deferredRetreatOppId = null;
      if (this.player.isInvulnerable) {
        this.creditShotDodge();
      } else if (this.player.isBlocking) {
        this.player.absorbBlockHit();
        this.recordDefenseOnce('block');
      } else {
        this.player.enterStagger();
        this.bus.emit('player.hit_unmitigated', {});
        const dmg = hitDamage.get(id) ?? this.assaltante.currentStrikeDamage;
        this.player.takeDamage(dmg);
        this.bus.emit('player.hurt', { dmg, hp_after: this.player.hp });
        this.defenseRecordedThisAttack = true; // no dim-4 label, but the window is "resolved"
      }
    }

    // Sidestep: the projectile analogue of the melee "invulnerable on the first landing tick". A shot still in
    // flight within ARCHER_SIDESTEP_BAND_PX (+ its radius) of the player's hurtbox while the player is invulnerable
    // credits the dodge, once; the shot is then spent (its window link is dropped, so it flies on harmlessly and
    // can neither hurt nor record a second defense, even if the dash ends before it would have landed).
    if (!this.player.isInvulnerable || this.defenseRecordedThisAttack) return;
    const box = this.player.hurtbox();
    for (const p of this.enemyProjectiles.active) {
      const oppId = this.shotOppByProjectile.get(p.id);
      if (oppId === undefined || oppId !== this.currentDodgeOppId) continue;
      const gx = Math.max(box.x - p.pos.x, 0, p.pos.x - (box.x + box.width));
      const gy = Math.max(box.y - p.pos.y, 0, p.pos.y - (box.y + box.height));
      if (Math.hypot(gx, gy) > p.radius + ARCHER_SIDESTEP_BAND_PX) continue;
      this.shotOppByProjectile.delete(p.id);
      if (this.deferredRetreatOppId === oppId) this.deferredRetreatOppId = null;
      this.creditShotDodge();
      return;
    }
  }

  /** Dodge credit for a shot: same path as the melee dodge (perfect within PERFECT_DODGE_MS of the dash, refunded). */
  private creditShotDodge(): void {
    const age = this.player.dashAgeMs;
    const perfect = age !== null && age <= PERFECT_DODGE_MS;
    this.assaltante.onPlayerDodgeSuccess();
    this.defenseRecordedThisAttack = true;
    this.profile.recordDefense('dodge');
    if (perfect) {
      // Logged before the refund so the context stamina is the pre-refund value.
      this.bus.emit('player.defense', { label: 'dodge', perfect: true, refund: STAMINA_COST.dodge });
      this.player.refundDodge();
    } else {
      this.bus.emit('player.defense', { label: 'dodge' });
    }
  }

  private recordDefenseOnce(label: 'block' | 'parry'): void {
    if (this.defenseRecordedThisAttack) return;
    this.defenseRecordedThisAttack = true;
    this.profile.recordDefense(label);
    this.bus.emit('player.defense', { label });
  }
}
