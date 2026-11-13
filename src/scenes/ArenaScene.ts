// src/scenes/ArenaScene.ts
/// <reference types="vite/client" />
import Phaser from 'phaser';
import { createFixedTimestepLoop } from '../core/fixedTimestepLoop';
import { PLAYER_MAX_HP } from '../combat/movementDefs';
import { findWeaponAction } from '../combat/actionRegistry';
import { ASSET_KEYS } from '../visual/assetRegistry';
import { loadFloorTiles } from '../visual/floor/floorAssets';
import { generatePlaceholderTextures, ENTITY_SIZE } from '../visual/placeholderTextures';
import { SessionController } from './session/sessionController';
import { BOSS_CONFIG_DEMO } from '../boss/bossConfig';
import { createBrowserPlatform, UNSAVED_RUN_NOTICE } from './session/browserPlatform';
import { accountFromRegistry } from '../cloud/account';
import { PlayerInput, type PlayerIntents } from './input/playerInput';
import { bindGatedHotkeys } from './input/hotkeys';
import { demoBossEnabled, hotkeyGates, LOCAL_ACCESS, type DevToolsAccess, type HotkeyGates } from './input/debugKeys';
import { claimStore } from './session/storeHandoff';
import { CameraRig } from './view/cameraRig';
import { EnemyHealthView } from './view/enemyHealthView';
import { WorldView } from './view/worldView';
import { ARENA_SKY_KEY, type ArenaSkyScene } from './view/arenaSkyScene';
import { FeedbackView } from './view/feedbackView';
import { FxView } from './view/fxView';
import { AudioDirector } from '../audio/audioDirector';
import { audioFromRegistry } from '../audio/audioRegistry';
import { ScreenFxView } from './view/screenFxView';
import { ArenaAirView } from './view/arenaAirView';
import { ScreenFxModel } from '../visual/fx/screenFxModel';
import { cuesFor } from '../visual/fx/fxTable';
import { DebugDraw } from './view/debugDraw';
import { GameplayHud, WEAPON_LABELS } from './hud/gameplayHud';
import { VISUAL_VERSION } from '../telemetry/schema';
import { optionsLog, shakeScale } from '../visual/fx/options';
import { optionsFromRegistry } from './options/optionsStore';
import { MetricsAggregator } from '../debug/analysis/metricsAggregator';
import { EventTape } from '../debug/analysis/eventTape';
import { buildAnalysisView } from '../debug/analysis/analysisViewModel';
import { AnalysisPanel, RefreshGate } from '../debug/analysis/analysisPanel';
import { PauseModel } from './pause/pauseModel';
import { PauseOverlay } from './pause/pauseOverlay';
import { loadingCurtain } from './LoadingScene';
import { FlowModel } from '../visual/flow/flowModel';
import { roomBannerLabel, roomEntryState } from '../visual/flow/roomEntry';
import { arrivalState } from '../visual/flow/enemyArrival';
import { DeathChoiceModel, deathScreenState } from '../visual/flow/deathScreen';
import { RoomBannerView } from './view/roomBannerView';
import { DeathScreenView } from './view/deathScreenView';

const STEP_MS = 1000 / 60;
const PERSIST_INTERVAL_MS = 2000;
const STEP_AVG_FRAMES = 60;
// Frame size of every character sheet (FRAME_SIZE in tools/blender/render_character.py).
const CHARACTER_FRAME_SIZE = 128;

/** Moving average of the last `size` samples. */
class MovingAverage {
  private readonly samples: number[] = [];
  private sum = 0;
  constructor(private readonly size: number) {}
  add(v: number): void {
    this.samples.push(v);
    this.sum += v;
    if (this.samples.length > this.size) this.sum -= this.samples.shift() ?? 0;
  }
  get value(): number { return this.samples.length === 0 ? 0 : this.sum / this.samples.length; }
}

/** Thin orchestrator: wires the session, input, views, gameplay HUD and analysis panel. */
export class ArenaScene extends Phaser.Scene {
  private session!: SessionController;
  private aggregator!: MetricsAggregator;
  private tape!: EventTape;
  private loop!: ReturnType<typeof createFixedTimestepLoop>;
  private playerInput!: PlayerInput;
  private world!: WorldView;
  private cameraRig!: CameraRig;
  private debugDraw!: DebugDraw;
  private feedback!: FeedbackView;
  private fx!: FxView;
  private audio!: AudioDirector;
  private screenFx!: ScreenFxView;
  private screenFxModel!: ScreenFxModel;
  private air!: ArenaAirView;
  /** Comfort option read every frame; kept in sync by the options store. */
  private flashes = true;
  private hud!: GameplayHud;
  private enemyHealth!: EnemyHealthView;
  private panel!: AnalysisPanel;
  private gate!: RefreshGate;
  private stepAvg!: MovingAverage;
  /** Set once Voltar ao menu queued the switch to the menu, so nothing else happens in this run of the scene. */
  private leaving = false;
  /** Esc pause: while open the simulation does not advance and no input reaches the player. */
  private pause = new PauseModel();
  private pauseView!: PauseOverlay;
  /**
   * Set by a resume for the rest of that input pass: the click on Continuar is also a scene-level pointerdown,
   * which must not become an attack. Cleared at the next update.
   */
  private resumeGuard = false;
  private onPauseChange: (paused: boolean) => void = () => undefined;
  /**
   * Presentation holds read from the event bus (encounter start, room entry, death): while one is on, no step runs
   * and no input reaches the player, exactly like the pause.
   */
  private flow = new FlowModel();
  private deathChoice = new DeathChoiceModel();
  private roomBanner!: RoomBannerView;
  private deathView!: DeathScreenView;
  /** Set when a room hold starts; the golden flash and the chime fire on the first frame its clock can run. */
  private roomFxPending = false;
  private playRoomSound: () => void = () => undefined;

  constructor() {
    super('ArenaScene');
  }

  preload(): void {
    const sheet = { frameWidth: CHARACTER_FRAME_SIZE, frameHeight: CHARACTER_FRAME_SIZE };
    // The curtain (already up when coming from the menu) shows the real loading progress for most of the bar;
    // the rest is the session opening its store.
    const curtain = loadingCurtain(this);
    const onProgress = (p: number): void => curtain.setProgress(p * 0.8);
    this.load.on(Phaser.Loader.Events.PROGRESS, onProgress);
    this.load.once(Phaser.Loader.Events.COMPLETE, () => this.load.off(Phaser.Loader.Events.PROGRESS, onProgress));
    loadFloorTiles(this);
    this.load.spritesheet(ASSET_KEYS.playerIdle, '/assets/characters/player/idle.png', sheet);
    this.load.spritesheet(ASSET_KEYS.playerWalk, '/assets/characters/player/walk.png', sheet);
    this.load.spritesheet(ASSET_KEYS.assaltanteIdle, '/assets/characters/assaltante/idle.png', sheet);
    this.load.spritesheet(ASSET_KEYS.assaltanteWalk, '/assets/characters/assaltante/walk.png', sheet);
    generatePlaceholderTextures(this);
  }

  create(): void {
    // Per create(): false once THIS run of the scene shut down, so a late async callback (an import) started
    // before Esc never restarts a later Arena (the scene object is reused when the menu comes back here).
    let alive = true;
    this.leaving = false;
    this.pause = new PauseModel();
    this.resumeGuard = false;
    this.flow = new FlowModel();
    this.deathChoice = new DeathChoiceModel();
    this.roomFxPending = false;
    // Development keys: cloud mode only for an administrator; local mode as before (F4/F6 only with
    // ?boss=demo or in a dev build). Read from the account state when asked, never cached for the run.
    const account = accountFromRegistry(this.registry);
    const access = (): DevToolsAccess => account?.state ?? LOCAL_ACCESS;
    const gates = (): HotkeyGates => hotkeyGates(access(), window.location.search, import.meta.env.DEV);
    const options = optionsFromRegistry(this.registry);
    const session = new SessionController({
      platform: createBrowserPlatform(account),
      entitySize: ENTITY_SIZE,
      nextSeed: () => Math.floor(Math.random() * 0x100000000),
      // playtest: open the game with ?boss=demo for the short-run thresholds (development tools only)
      bossConfig: demoBossEnabled(access(), window.location.search, import.meta.env.DEV) ? BOSS_CONFIG_DEMO : undefined,
      // What the player sees and hears goes into session.start (presentation only, never a game rule).
      visual: () => ({ version: VISUAL_VERSION, options: optionsLog(options.get()) }),
    });
    this.session = session;
    this.aggregator = new MetricsAggregator();
    this.tape = new EventTape();
    this.gate = new RefreshGate();
    this.stepAvg = new MovingAverage(STEP_AVG_FRAMES);

    // The sky renders beneath this scene (registered before it, sent to the back; LoadingScene stays on top):
    // the world camera is transparent, so the sky shows through void cells. Stopped with this scene.
    this.scene.launch(ARENA_SKY_KEY);
    this.scene.sendToBack(ARENA_SKY_KEY);
    const sky = this.scene.get(ARENA_SKY_KEY) as ArenaSkyScene;
    // Every Phaser object exists before the camera rig splits world and UI.
    // Light and air (screen space, on the UI camera under the HUD): takes each room's light colour with the sky.
    this.air = new ArenaAirView(this);
    this.world = new WorldView(this, {
      setTheme: (theme) => {
        sky.setTheme(theme);
        this.air.setTheme(theme);
      },
    });
    this.debugDraw = new DebugDraw(this);
    this.feedback = new FeedbackView(this, {
      shake: (px, decayMs) => this.cameraRig.shake(px, decayMs),
      flash: (target) => this.world.flash(target),
      staminaDenied: () => this.hud.flashStamina(),
    });
    this.fx = new FxView(this);
    this.enemyHealth = new EnemyHealthView(this); // world object: before CameraRig.attach, not in the UI list
    this.hud = new GameplayHud(this, gates());
    this.cameraRig = new CameraRig(this);
    this.screenFx = new ScreenFxView(this);
    this.screenFxModel = new ScreenFxModel();
    this.pauseView = new PauseOverlay(this, {
      point: (i) => {
        this.pause.select(i);
        this.pauseView.render(this.pause.selected);
      },
      choose: (i) => {
        this.pause.select(i);
        this.choosePause();
      },
    });
    this.roomBanner = new RoomBannerView(this);
    this.deathView = new DeathScreenView(this, {
      point: (i) => this.deathChoice.select(i), // drawn by the next update
      choose: (i) => {
        this.deathChoice.select(i);
        this.chooseDeath();
      },
    });
    this.cameraRig.attach(this.world.playerSprite.gameObject, [
      ...this.air.objects,
      ...this.hud.objects,
      ...this.screenFx.objects,
      ...this.roomBanner.objects,
      ...this.deathView.objects,
      ...this.pauseView.objects,
    ]);
    const applyOptions = (o: ReturnType<typeof options.get>): void => {
      this.cameraRig.setShakeScale(shakeScale(o.shake));
      this.flashes = o.flashes;
    };
    applyOptions(options.get());
    const offOptions = options.onChange(applyOptions);
    // Sound: one engine per game (shared with the menu). Browsers only start audio after a gesture, so every
    // first key or click of this scene unlocks it again (a no-op once it is running).
    const engine = audioFromRegistry(this.registry, options);
    this.audio = new AudioDirector(engine);
    engine.unlock();
    this.input.keyboard?.once('keydown', () => engine.unlock());
    this.input.once('pointerdown', () => engine.unlock());
    this.onPauseChange = (paused) => {
      engine.setDucked(paused);
      engine.play(paused ? 'ui_select' : 'ui_move');
    };
    this.playRoomSound = () => engine.play('room_enter');

    const keyboard = this.input.keyboard;
    if (!keyboard) throw new Error('Keyboard input plugin not available');
    // Claimed only past the throw above, so a failed create() can never leave the claim held forever.
    // Waits for whoever held the store before (a restarted ArenaScene or the menu's Análise) to close it.
    const storeClaim = claimStore(this.registry);
    this.playerInput = new PlayerInput(this, () => (session.ready && !this.frozen() ? this.intents() : null));
    this.panel = new AnalysisPanel(document.body);
    const hotkeys = bindGatedHotkeys(keyboard, {
      resetProfile: () => { if (session.ready) session.resetProfile(); },
      exportHistory: () => void session.exportHistory(),
      importHistory: () =>
        void session.importHistory().then((r) => {
          // The scene may have been shut down (Esc) while the import was in flight.
          if (r === 'restart' && alive) this.scene.restart();
        }),
      togglePanel: () => this.panel.toggle(),
      toggleHelp: () => this.hud.toggleHelp(),
      toggleDebug: () => this.debugDraw.toggle(),
      jumpToBoss: () => { if (session.ready) session.stack.director.debugEnterBoss(); },
      forceBarrage: () => { if (session.ready) session.stack.director.debugBarrage(); },
      pause: () => this.togglePause(),
    }, gates);
    // The pause menu's and the death screen's own keys (arrows and W/S choose, Enter confirms); inert while neither
    // is shown (the pause never opens over the death screen).
    const pauseKeys: [string, (e?: KeyboardEvent) => void][] = [
      // A held key repeats (W/S are also movement keys, often still held at death): only the first press moves.
      ['keydown-UP', (e?: KeyboardEvent) => { if (!e?.repeat) this.moveMenu(-1); }],
      ['keydown-W', (e?: KeyboardEvent) => { if (!e?.repeat) this.moveMenu(-1); }],
      ['keydown-DOWN', (e?: KeyboardEvent) => { if (!e?.repeat) this.moveMenu(1); }],
      ['keydown-S', (e?: KeyboardEvent) => { if (!e?.repeat) this.moveMenu(1); }],
      // A held Enter repeats: only the first press confirms (a repeat must not reach the next screen).
      ['keydown-ENTER', (e?: KeyboardEvent) => {
        if (e?.repeat) return;
        if (this.dead()) this.chooseDeath();
        else this.choosePause();
      }],
    ];
    for (const [event, fn] of pauseKeys) keyboard.on(event, fn);
    // The account can change under a running Arena (a lost session; a sign-in in another tab): the
    // development keys, the live panel, the hitboxes and the hints follow the current account.
    const offAccount = account?.onChange(() => {
      if (!hotkeys.refresh()) return;
      const now = hotkeys.gates;
      this.hud.setGates(now);
      if (!now.toolKeys) {
        this.panel.setVisible(false);
        if (this.debugDraw.isVisible) this.debugDraw.toggle();
      }
    });

    this.time.addEvent({ delay: PERSIST_INTERVAL_MS, loop: true, callback: () => void session.persist() });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      alive = false;
      this.scene.stop(ARENA_SKY_KEY);
      offAccount?.();
      offOptions();
      for (const [event, fn] of pauseKeys) keyboard.off(event, fn);
      engine.setDucked(false);
      this.audio.stop();
      hotkeys.unbind();
      this.playerInput.destroy();
      // PlayerInput's keys were added with capture on; captures are global, so drop them before the next scene.
      keyboard.clearCaptures();
      this.panel.destroy();
      // The next store holder (restart or menu) waits for the final flush and the close.
      storeClaim.release(session.shutdown());
      // Presentation last and guarded: Phaser's camera manager may already have shut down (cameras.main gone), and
      // nothing here may skip the teardown above. The death screen's postFX and the held zoom go with the scene.
      try {
        this.deathView.setVisible(false);
        this.cameraRig.releaseZoom();
      } catch (err) {
        console.warn('[death] failed to clear the death screen on shutdown', err);
      }
    });

    const started = session.start({
      after: storeClaim.ready,
      onStackReady: (stack, history) => {
        const { aggregator: agg, tape, world, feedback } = this;
        agg.applyAll(history);
        stack.recorder.subscribe((e) => {
          // recorder.log rethrows listener errors into the game loop; the HUD must never break it.
          try {
            agg.apply(e);
            tape.push(e);
            world.handleEvent(e);
          } catch (err) {
            console.warn('[analysis] failed to fold an event', err);
          }
          // Its own guard: a failure in the analysis above must not keep the enemy's bar from showing.
          try {
            if (e.type === 'enemy.hurt') {
              const d = stack.director;
              this.enemyHealth.hit(performance.now(), `${d.runIdx}/${d.roomIdx}/${d.encIdx}`);
            }
          } catch (err) {
            console.warn('[hud] failed to show the enemy bar', err);
          }
          // Separate guard: a failure above must not skip the effects, nor the reverse.
          try {
            feedback.handleEvent(e);
          } catch (err) {
            console.warn('[feedback] failed to apply an event', err);
          }
          try {
            this.audio.handleEvent(e);
          } catch (err) {
            console.warn('[audio] failed to play an event', err);
          }
          // Cue-driven presentation (particles, afterimages): its own guard, for the same reason.
          try {
            const now = performance.now();
            // The holds: a death wins over the next run's room and encounter logged in the same step.
            this.flow.note(e);
            if (e.type === 'player.death') {
              world.freeze(true);
              world.setPlayerFallen(true);
              this.deathChoice.reset();
              // Drawn at its first instant (all faded out) before it shows: a later death never flashes the old one.
              this.deathView.render(deathScreenState(0), this.deathChoice.selected, null);
              this.deathView.setVisible(true);
            } else if (e.type === 'room.enter' && this.flow.phase === 'room') {
              // Not under the death screen: there the next run's room waits for Jogar de novo.
              this.roomFxPending = true;
            }
            for (const cue of cuesFor(e)) {
              this.fx.handleCue(cue, stack.encounter, e, now);
              if (cue.id === 'player_hurt') this.screenFxModel.hurt(now);
              else if (cue.id === 'player_death') this.screenFxModel.death(now);
              else if (cue.id === 'parry') {
                this.screenFxModel.parry(now);
                this.cameraRig.punch();
              }
            }
          } catch (err) {
            console.warn('[fx] failed to apply a cue', err);
          }
        });
        this.loop = createFixedTimestepLoop(STEP_MS, (ms) => {
          // A hold that started in an earlier step of this frame (a death above all) drops the frame's extra steps.
          if (this.flow.holding) return;
          stack.step(ms);
          world.recordStep(stack.encounter);
        });
      },
    });
    // Cloud mode never records into the pre-login database: without the account's store the run is
    // in memory only (see openCloudStore), and the player is told so for the whole run.
    // The curtain goes down once the run can be played (or could not start: never leave the player behind it).
    void started.finally(() => {
      if (alive) loadingCurtain(this).release();
    }).catch(() => undefined); // a failed start is reported where it happens; this chain only lowers the curtain
    void started.then(() => {
      if (!alive || !session.ready) return;
      // The first run's room hold (already started if its room.enter was seen; begin does not restart it).
      const was = this.flow.phase;
      this.flow.begin(0);
      if (was !== 'room' && this.flow.phase === 'room') this.roomFxPending = true;
      if (account?.mode === 'cloud' && session.status().store === 'memory') {
        this.hud.setNotice(UNSAVED_RUN_NOTICE);
      }
    });
  }

  /**
   * Nothing reaches or advances the run: paused, just resumed this input pass, behind the loading curtain, or in a
   * presentation hold (encounter, room, death).
   */
  private frozen(): boolean {
    return this.pause.open || this.resumeGuard || loadingCurtain(this).holding() || this.flow.holding;
  }

  /** On the death screen (the run behind it is already the next one). */
  private dead(): boolean {
    return this.flow.phase === 'death';
  }

  /** Esc: opens or closes the pause (only once the run is playable, never while leaving nor on the death screen). */
  private togglePause(): void {
    if (!this.session.ready || this.leaving || loadingCurtain(this).holding() || this.dead()) return;
    this.pause.toggle();
    this.applyPause();
  }

  /** Arrows and W/S: the death screen's choice while it is shown, else the pause's (inert while closed). */
  private moveMenu(delta: 1 | -1): void {
    if (this.leaving) return;
    if (this.dead()) this.deathChoice.move(delta); // drawn by the next update
    else if (this.pause.open) {
      this.pause.move(delta);
      this.pauseView.render(this.pause.selected);
    }
  }

  private choosePause(): void {
    if (this.leaving) return;
    const choice = this.pause.choose();
    if (choice === 'resume') this.applyPause();
    else if (choice === 'menu') this.leaveToMenu();
  }

  /** Enter or a click on the death screen: nothing is taken before DEATH_ACCEPT_MS (a mashed button never skips it). */
  private chooseDeath(): void {
    if (this.leaving || this.flow.phase !== 'death') return;
    const choice = this.deathChoice.choose(this.flow.elapsedMs);
    if (choice === 'again') this.playAgain();
    else if (choice === 'menu') this.leaveToMenu();
  }

  /** Jogar de novo: the next run (already started by the logic) shows from its room hold, with no glide nor grey. */
  private playAgain(): void {
    this.flow.confirmDeath();
    this.deathView.setVisible(false);
    this.cameraRig.releaseZoom();
    // Unfrozen first (the held room is built now), then the fallen tint goes and one sync draws the new run.
    this.world.freeze(false);
    this.world.setPlayerFallen(false);
    const encounter = this.session.stack.encounter;
    // No step was recorded while frozen: two records of the new run's positions draw it where it is, not sliding
    // from where the player fell.
    this.world.recordStep(encounter);
    this.world.recordStep(encounter);
    this.world.sync(encounter, false, this.loop.alpha);
    this.cameraRig.snap();
    this.roomFxPending = true;
    this.resumePlay();
  }

  /**
   * Leaves the run for the menu (from the pause or the death screen): what was already sent stays, nothing is waited
   * for (the store flushes in the background on shutdown). The curtain covers the frozen arena, then the menu takes
   * its place. Only once: `leaving` blocks every later choice.
   */
  private leaveToMenu(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.onPauseChange(false);
    void loadingCurtain(this).cover('leave').then(() => this.scene.start('MenuScene'));
  }

  /** Shows or hides the panel after the model changed; a resume hands the held keys back to the player. */
  private applyPause(): void {
    const open = this.pause.open;
    this.pauseView.setVisible(open);
    if (open) this.pauseView.render(this.pause.selected);
    else this.resumePlay();
    this.onPauseChange(open);
  }

  /**
   * Input comes back (a pause closed, a hold ended): keys released during the stop are released in the run too, and
   * the rest of this input pass is ignored (the click that resumed must not become an attack).
   */
  private resumePlay(): void {
    this.resumeGuard = true;
    this.playerInput.syncHeld(this.intents());
    this.feedback.resume(performance.now());
  }

  /** Player intents for PlayerInput; only called while the session is ready. */
  private intents(): PlayerIntents {
    const encounter = this.session.stack.encounter;
    const player = encounter.player;
    return {
      setMoveInput: (dx, dy) => encounter.setPlayerMoveInput(dx, dy),
      setAimDirection: (v) => player.setAimDirection(v),
      switchWeapon: (id) => player.switchWeapon(id),
      releaseAction: () => player.releaseAction(),
      tryDodge: () => player.tryDodge(),
      useItem: () => encounter.useItem(),
      startBlock: () => player.startBlock(),
      stopBlock: () => player.stopBlock(),
      setSprint: (on) => player.setSprint(on),
      tryEquippedAction: (type) => {
        const action = findWeaponAction(player.equippedWeaponId, type);
        if (!action) return false;
        player.tryAction(action.id);
        return true;
      },
      equippedWeaponId: player.equippedWeaponId,
      position: player.position,
    };
  }

  update(_time: number, delta: number): void {
    // Flames, banners, dust and light move even while paused or behind the curtain (presentation only, never the
    // simulation).
    const frameMs = performance.now();
    this.world.animate(frameMs);
    const cam = this.cameras.main;
    this.air.update(frameMs, this.flashes, { x: cam.scrollX * cam.zoom, y: cam.scrollY * cam.zoom });
    const session = this.session;
    if (!session.ready) return;
    const flow = this.flow;
    // Read only (like the HUD): the boss room's warmer light follows the director's state. On the death screen the
    // director is already in the next run, so the last frame is kept.
    if (flow.phase !== 'death') this.air.setBossRoom(session.stack.director.inBossRoom);
    this.resumeGuard = false;
    // Paused (or leaving from the pause): nothing advances and nothing moves; the panel is drawn over the last frame.
    if (this.pause.open) return;
    // Behind the curtain (entering the arena) the run waits: no step, no input, until the curtain starts to lift.
    if (loadingCurtain(this).holding()) return;
    const { encounter, director, accumulator } = session.stack;
    const { player, assaltante } = encounter;

    // A hold's clock only runs here, past the pause and the curtain.
    if (this.roomFxPending && flow.phase === 'room') {
      this.screenFxModel.roomChange(performance.now());
      this.playRoomSound();
    }
    this.roomFxPending = false;
    if (flow.tick(delta)) {
      this.world.setArrival(null);
      this.roomBanner.hide();
      this.resumePlay();
    }

    if (flow.phase === 'death') {
      // The last frame stays: no sync, HUD, effects nor sound updates; the screen fades in over it.
      const s = deathScreenState(flow.elapsedMs);
      this.screenFx.apply(this.screenFxModel.state(performance.now(), 0, this.flashes));
      this.deathView.render(s, this.deathChoice.selected, flow.summary);
      this.cameraRig.holdZoom(s.zoomK);
      return;
    }

    const holding = flow.holding;
    if (!holding) {
      this.playerInput.update();
      const t0 = performance.now();
      this.loop.advance(delta);
      this.stepAvg.add(performance.now() - t0);
      // A death in this frame's steps: the logic is already in the next run, so nothing below may draw it. The
      // death screen starts from the next frame over the frame already on screen.
      // (Read through a call: the steps changed the phase after the check above.)
      if (this.dead()) return;
    }

    const snap = this.playerInput.snapshot();
    this.world.sync(encounter, !holding && (snap.move.dx !== 0 || snap.move.dy !== 0), this.loop.alpha);
    // A step of this frame may have started a hold (or the death, drawn from the next frame).
    if (flow.phase === 'encounter' || flow.phase === 'room') this.world.setArrival(arrivalState(flow.elapsedMs));
    if (flow.phase === 'room') {
      // The HUD announces the boss room with its own banner (until stage E5 replaces both): no second strip there.
      if (director.inBossRoom) this.roomBanner.hide();
      else this.roomBanner.render(roomBannerLabel(flow.roomIdx, false), roomEntryState(flow.elapsedMs));
    }
    this.cameraRig.update(delta);
    const sprite = this.world.assaltanteSprite;
    this.enemyHealth.update(performance.now(), {
      key: `${director.runIdx}/${director.roomIdx}/${director.encIdx}`,
      hp: assaltante.hp, maxHp: assaltante.maxHp, dead: assaltante.isDead, bossRoom: director.inBossRoom,
      x: sprite.gameObject.x, topY: sprite.topY(), depth: sprite.gameObject.depth,
    });
    this.hud.update({
      hp: player.hp, maxHp: PLAYER_MAX_HP, enemyHp: assaltante.hp, enemyMaxHp: assaltante.maxHp,
      stamina: player.stamina.value,
      weaponLabel: WEAPON_LABELS[player.equippedWeaponId] ?? player.equippedWeaponId,
      weaponId: player.equippedWeaponId,
      heldItem: encounter.items.held,
      powerActive: encounter.items.powerActive,
      run: director.runIdx + 1, room: director.roomIdx + 1, enc: director.encIdx + 1, encTotal: director.roomEncounterTotal,
      bossRoom: director.inBossRoom,
      enemyWisdom: director.enemyWisdom,
      nowMs: performance.now(),
      flashes: this.flashes,
    });
    this.feedback.update(encounter);
    const now = performance.now();
    this.fx.update(encounter, this.world.playerSprite, now);
    this.screenFx.apply(this.screenFxModel.state(now, player.hp / PLAYER_MAX_HP, this.flashes));
    this.audio.update(player.hp / PLAYER_MAX_HP, director.inBossRoom);
    this.debugDraw.draw(encounter);

    if (!this.gate.due(performance.now(), this.panel.visible)) return;
    this.panel.render(
      buildAnalysisView({
        metrics: this.aggregator.snapshot(),
        profile: accumulator,
        live: {
          keysDown: snap.keysDown,
          move: snap.move,
          aimDeg: (Math.atan2(snap.aim.y, snap.aim.x) * 180) / Math.PI,
          weaponId: player.equippedWeaponId,
          playerState: player.state,
          enemyState: assaltante.state,
          playerHp: player.hp,
          enemyHp: assaltante.hp,
          stamina: player.stamina.value,
        },
        tape: this.tape.entries(),
        status: session.status(),
        perf: { fps: this.game.loop.actualFps, stepMs: this.stepAvg.value },
      }),
    );
  }
}
