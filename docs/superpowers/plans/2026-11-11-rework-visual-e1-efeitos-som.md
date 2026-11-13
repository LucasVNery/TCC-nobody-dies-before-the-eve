# Rework visual, etapa 1 (efeitos e som): plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** dar resposta visual e sonora a todo evento de combate, com opções de conforto e o registro da versão visual no log, sem mudar nenhuma regra do jogo.

**Architecture:** uma tabela pura traduz cada evento do log em "deixas" (`FxCue`). Três consumidores leem as deixas: a vista de efeitos no mundo (partículas, rastros, pós-imagens), a vista de efeitos de tela (vinheta, clarão) e o diretor de áudio (efeitos sintetizados e música). Tudo que decide é módulo puro e testado; as classes Phaser e Web Audio só desenham e tocam.

**Tech Stack:** TypeScript 5.9 strict, Phaser 3.90, Web Audio API, Vitest 2. Nenhuma dependência nova.

**Spec:** `docs/superpowers/specs/2026-11-11-rework-visual-epico-design.md` (§4, §5.1, §5.2, §5.8, §9).

**Branch:** `rework-visual-e1`, criada a partir de `master` (`683a833`). Sem push e sem merge.

**Commits:** sem coautoria. As mensagens estão escritas em cada tarefa; a aprovação deste plano pelo autor aprova essas mensagens.

## Global Constraints

- Só se edita `src/scenes/`, `src/visual/`, `src/audio/` (novo) e `src/main.ts`. Exceção única: `src/telemetry/schema.ts` (Tarefa 2) e `src/scenes/session/sessionController.ts`.
- Proibido editar `src/combat/`, `src/boss/`, `src/enemy/`, `src/game/`, `src/ai/`, `src/opportunity/`, `src/predictor/`, `src/profile/`, `src/experiments/`. Importar deles para leitura é permitido.
- A camada visual não emite evento, não escreve em estado de jogo, não usa o PRNG da simulação.
- `GAME_VERSION` (`0.0.11`), `CONFIG_VERSION` e `SCHEMA_VERSION` não mudam.
- Nenhum teste existente muda de expectativa. `npm test` começa em 2025 passando (+1 pulado) e só cresce.
- Todo objeto Phaser do mundo é criado **antes** de `cameraRig.attach` (pools); a câmera de UI ignora só o que existe nesse momento. Objetos de UI entram na lista passada a `attach`.
- Ordem de profundidade: telegraphs 85000, projéteis 90000, arcos 91000, anéis 92000, partículas 93000, números 95000. Partícula nunca cobre telegraph com alfa acima de 0,5.
- `postFX` só quando `scene.game.renderer.type === Phaser.WEBGL`; em Canvas, não faz nada e não lança erro.
- Código e comentários em inglês; textos de interface em português.
- Cores de função: bloqueio azul `0x4fc3f7`, aparo azul-branco `0xe1f5fe`, dourado `0xffd54f`, dano no jogador `0xff5252`. Telegraphs mantêm `TELEGRAPH_COLORS`.
- Cada tarefa termina com `npm run typecheck` e `npm test` verdes.

## Review Focus

1. **Áudio indisponível ou bloqueado** (sem `AudioContext`, ou antes do primeiro gesto): o jogo roda mudo, sem exceção. Teste na Tarefa 6.
2. **`localStorage` ausente, bloqueado ou com JSON corrompido:** as opções caem no padrão, campo a campo. Teste na Tarefa 1.
3. **Rajada de eventos no mesmo quadro** (barragem do chefe, bomba): o pool de partículas não passa da capacidade e o mesmo som não empilha. Testes nas Tarefas 4 e 6.
4. **Sair e voltar da arena** (Esc, reinício da cena): música e batimento não duplicam, nenhum ouvinte fica preso. Teste na Tarefa 7.
5. **Flashes desligados:** nenhum clarão de tela cheia aparece e a informação continua visível pela marca de borda. Teste na Tarefa 5.

---

### Task 1: Opções de conforto (puro)

**Files:**
- Create: `src/visual/fx/options.ts`, `src/visual/fx/options.test.ts`

**Interfaces:**
- Produces:
```ts
export type ShakeMode = 'off' | 'reduced' | 'full';
export interface Volumes { master: number; sfx: number; music: number } // each 0..1, one decimal
export interface VisualOptions { shake: ShakeMode; flashes: boolean; volume: Volumes }
export const OPTIONS_STORAGE_KEY = 'tcc.options.v1';
export function defaultOptions(reducedMotion: boolean): VisualOptions;
export function parseOptions(raw: string | null, reducedMotion: boolean): VisualOptions;
export function loadOptions(storage: Pick<Storage, 'getItem'> | null, reducedMotion: boolean): VisualOptions;
export function saveOptions(storage: Pick<Storage, 'setItem'> | null, o: VisualOptions): void;
export function shakeScale(mode: ShakeMode): number; // off 0, reduced 0.4, full 1
export function optionsLog(o: VisualOptions): { shake: ShakeMode; flashes: boolean; sound: boolean };
```

- [ ] **Step 1: testes que falham**
  - `defaultOptions(false)` = `{ shake: 'full', flashes: true, volume: { master: 0.8, sfx: 1, music: 0.6 } }`.
  - `defaultOptions(true)` = mesmo volume, `shake: 'reduced'`, `flashes: false`.
  - `parseOptions(null, false)` e `parseOptions('{not json', false)` devolvem o padrão.
  - `parseOptions('{"shake":"banana","flashes":false,"volume":{"master":7,"sfx":-1}}', false)` = `{ shake: 'full', flashes: false, volume: { master: 1, sfx: 0, music: 0.6 } }` (campo inválido cai no padrão; número é limitado a 0..1).
  - `loadOptions(null, false)` devolve o padrão; `loadOptions` com `getItem` que lança devolve o padrão.
  - `saveOptions` com `setItem` que lança não propaga; ida e volta `saveOptions` → `loadOptions` preserva o valor.
  - `shakeScale`: 0, 0.4, 1.
  - `optionsLog`: `sound` é `false` quando `master === 0` ou quando `sfx === 0 && music === 0`.
- [ ] **Step 2:** `npx vitest run src/visual/fx/options.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `npm run typecheck`.
- [ ] **Step 5:** commit `feat: opcoes de conforto visual e de volume (modulo puro)`.

### Task 2: Versão visual no `session.start`

**Files:**
- Modify: `src/telemetry/schema.ts` (função `sessionStartPayload`, linhas 91-106), `src/scenes/session/sessionController.ts` (`SessionControllerOptions`, chamada da linha ~160), `src/scenes/ArenaScene.ts` (construção do `SessionController`)
- Create: `src/scenes/options/optionsStore.ts`, `src/scenes/options/optionsStore.test.ts`
- Test: `src/telemetry/telemetryRecorder.test.ts` (acrescentar), `src/scenes/session/sessionController.test.ts` (acrescentar)

**Interfaces:**
- Consumes: Task 1.
- Produces:
```ts
// schema.ts
export const VISUAL_VERSION = 'v2-epico-e1';
export interface VisualInfo { version: string; options: { shake: string; flashes: boolean; sound: boolean } }
export function sessionStartPayload(wallClockIso: string, persistent: boolean, archerChance?: number, visual?: VisualInfo): Record<string, unknown>;
// sessionController.ts
interface SessionControllerOptions { /* ... */ visual?: () => VisualInfo }
// optionsStore.ts: one shared, live copy of the options per game
export interface OptionsStore { get(): VisualOptions; set(next: VisualOptions): void; onChange(cb: (o: VisualOptions) => void): () => void }
export function createOptionsStore(storage: Pick<Storage, 'getItem' | 'setItem'> | null, reducedMotion: boolean): OptionsStore;
export function optionsFromRegistry(registry: Phaser.Data.DataManager): OptionsStore; // creates on first use (key 'options'), reads window.localStorage and matchMedia('(prefers-reduced-motion: reduce)') inside try/catch
```

- [ ] **Step 1: testes que falham**
  - `sessionStartPayload(iso, true)` não tem as chaves `visual_version` nem `visual_options` (os agentes continuam gerando o log de antes).
  - `sessionStartPayload(iso, true, 0.35, { version: VISUAL_VERSION, options: { shake: 'full', flashes: true, sound: true } })` tem `visual_version === 'v2-epico-e1'` e `visual_options` igual ao objeto passado; **removidas essas duas chaves, é `toEqual` ao payload sem `visual`** (teste de guarda da spec §7).
  - `GAME_VERSION === '0.0.11'` continua valendo no mesmo teste.
  - `SessionController` com `visual` definido grava um `session.start` com as duas chaves; sem `visual`, sem elas.
  - `createOptionsStore`: `set` persiste e avisa os assinantes; o cancelador devolvido por `onChange` para de avisar; `get` devolve cópia (mutar o retorno não muda o estado).
- [ ] **Step 2:** rodar os três arquivos de teste → FAIL.
- [ ] **Step 3:** implementar. Em `ArenaScene.create`, passar `visual: () => ({ version: VISUAL_VERSION, options: optionsLog(optionsFromRegistry(this.registry).get()) })`. Atualizar o comentário de `CONFIG_VERSION`? Não: nada de configuração de jogo mudou.
- [ ] **Step 4:** `npm test` → tudo verde, incluindo os 2025 antigos sem alteração; `npm run typecheck`.
- [ ] **Step 5:** commit `feat: session.start registra a versao visual e as opcoes de exibicao`.

### Task 3: Tabela de deixas (puro)

**Files:**
- Create: `src/visual/fx/fxTable.ts`, `src/visual/fx/fxTable.test.ts`

**Interfaces:**
- Produces:
```ts
export type FxId =
  | 'slash_light' | 'slash_heavy' | 'slash_charged' | 'shot'
  | 'hit_light' | 'hit_heavy' | 'enemy_death'
  | 'player_hurt' | 'player_death'
  | 'block' | 'parry' | 'dodge' | 'perfect_dodge' | 'guard_break' | 'stamina_denied'
  | 'telegraph_swing' | 'telegraph_combo' | 'telegraph_slam' | 'telegraph_lunge'
  | 'item_spawn' | 'item_pickup' | 'item_use_heal' | 'item_use_power' | 'item_use_bomb'
  | 'boss_pulse';
export const FX_IDS: readonly FxId[];
export interface FxCue { id: FxId; at: 'player' | 'enemy' | 'payload'; level: 1 | 2 | 3 }
export function cuesFor(e: LoggedEvent): FxCue[];
```

- [ ] **Step 1: testes que falham** (um caso por linha; `at`/`level` como abaixo)

| Evento | Deixa |
|---|---|
| `player.action` `actionType: 'light'` | `slash_light`, player, 1 |
| `player.action` `'heavy'` | `slash_heavy`, player, 2 |
| `player.action` `'charged'` | `slash_charged`, player, 3 |
| `player.action` `'throw'` | `shot`, player, 1 |
| `player.action` outro tipo | nenhuma |
| `enemy.hurt` com `actionId` de ação `heavy`/`charged` no `ACTION_REGISTRY` | `hit_heavy`, enemy, 2 |
| `enemy.hurt` qualquer outro `actionId` (inclui `bow.shot`, `item.bomb`, ausente) | `hit_light`, enemy, 1 |
| `enemy.death` | `enemy_death`, enemy, 2 |
| `player.hurt` | `player_hurt`, player, 2 |
| `player.death` | `player_death`, player, 3 |
| `player.defense` `label: 'block'` | `block`, player, 1 |
| `player.defense` `label: 'parry'` | `parry`, player, 3 |
| `player.defense` `label: 'dodge', perfect: true` | `perfect_dodge`, player, 2 |
| `player.defense` `label: 'dodge'` sem `perfect`, ou `'retreat'` | nenhuma |
| `player.dodge` | `dodge`, player, 1 |
| `player.guard_break` | `guard_break`, player, 2 |
| `player.stamina_denied` | `stamina_denied`, player, 1 |
| `enemy.attack_start` `kind: 'swing' \| 'combo' \| 'slam' \| 'lunge'` | `telegraph_<kind>`, enemy, 1 |
| `enemy.attack_start` com outro `kind` | `telegraph_swing`, enemy, 1 |
| `item.spawn` | `item_spawn`, payload, 1 |
| `item.pickup` | `item_pickup`, player, 1 |
| `item.use` `kind: 'heal' \| 'power' \| 'bomb'` | `item_use_<kind>`, player, 2 |
| `boss.adapt`, `boss.counter` | `boss_pulse`, enemy, 1 |
| `boss.barrage` | `boss_pulse`, enemy, 2 |
| qualquer outro tipo (`ping`, `obs.record`, `run.start`…) | nenhuma |

  Mais: todo `FxId` de `FX_IDS` é produzido por pelo menos um caso da tabela; payload malformado (campos ausentes ou de tipo errado) nunca lança.
- [ ] **Step 2:** `npx vitest run src/visual/fx/fxTable.test.ts` → FAIL.
- [ ] **Step 3:** implementar. A regra leve/pesado é a de `hitKind` em `feedbackView.ts`; mover essa função para cá e importar de lá.
- [ ] **Step 4:** PASS; `npm run typecheck`.
- [ ] **Step 5:** commit `feat: tabela de deixas de efeito por evento do log`.

### Task 4: Efeitos no mundo (partículas, rastros, pós-imagens, flechas)

**Files:**
- Create: `src/visual/fx/particles.ts` + teste, `src/visual/fx/fxSpecs.ts` + teste, `src/visual/fx/afterimage.ts` + teste, `src/visual/fx/chargeTracker.ts` + teste, `src/visual/fx/fxTextures.ts`, `src/scenes/view/fxView.ts`
- Modify: `src/scenes/view/feedbackView.ts`, `src/scenes/view/worldView.ts`, `src/visual/directionalSprite.ts`, `src/visual/feedbackDefs.ts`, `src/scenes/ArenaScene.ts`

**Interfaces:**
- Consumes: `cuesFor`, `FxCue` (Task 3).
- Produces:
```ts
// particles.ts: screen-space, pure
export interface ParticleSpec {
  count: number; speed: [number, number]; lifeMs: [number, number]; size: [number, number];
  color: number; spreadRad: number; gravity: number; drag: number; // px/s, px/s^2, 1/s
}
export interface LiveParticle { x: number; y: number; size: number; color: number; alpha: number }
export class ParticlePool {
  constructor(capacity?: number /* 400 */, rand?: () => number /* Math.random */);
  burst(spec: ParticleSpec, x: number, y: number, dirRad: number, nowMs: number): void;
  update(nowMs: number): void;
  forEachLive(cb: (p: LiveParticle) => void): void;
  readonly liveCount: number;
}
// fxSpecs.ts
export function particleSpec(id: FxId, level: 1 | 2 | 3): ParticleSpec | null; // count scales x1 / x1.6 / x2.4
// afterimage.ts
export interface Ghost<F> { pos: Vec2; frame: F; alpha: number }
export class AfterimageTrail<F> {
  constructor(capacity?: number /* 4 */, intervalMs?: number /* 45 */, lifeMs?: number /* 200 */);
  tick(nowMs: number, dashing: boolean, pos: Vec2, frame: F): void;
  ghosts(nowMs: number): Ghost<F>[];
}
// chargeTracker.ts
export class ChargeTracker { observe(nowMs: number, charging: boolean): void; release(): void; level(nowMs: number): number } // 0..1 over 800 ms
// directionalSprite.ts (added)
snapshotFrame(): { textureKey: string; frame: number; scale: number };
setGlow(color: number | null, strength?: number): void; // postFX glow on the inner sprite; no-op outside WebGL
// fxView.ts
export class FxView {
  readonly objects: Phaser.GameObjects.GameObject[];
  constructor(scene: Phaser.Scene);
  handleCue(cue: FxCue, encounter: Encounter<ProfileSink>, e: LoggedEvent, nowMs: number): void;
  update(encounter: Encounter<ProfileSink>, playerSprite: DirectionalSprite, nowMs: number): void;
}
```

- [ ] **Step 1: testes que falham (puros)**
  - `ParticlePool`: `liveCount` nunca passa da capacidade (10 rajadas de 100 num pool de 400 → 400); partícula some depois de `lifeMs` máximo; `alpha` vai de 1 a 0 e nunca fica negativa; com `rand` semeado, duas execuções dão posições iguais; `burst` com `count: 0` não cria nada.
  - `particleSpec`: `block`, `parry`, `hit_light`, `hit_heavy`, `enemy_death`, `dodge`, `perfect_dodge`, `guard_break`, `item_pickup`, `item_use_*`, `player_hurt`, `player_death`, `boss_pulse` devolvem spec; `slash_*`, `shot`, `telegraph_*`, `stamina_denied`, `item_spawn` devolvem `null`; nível 3 tem mais partículas que nível 1; nenhuma spec passa de 60 partículas no nível 3; cores: `block` `0x4fc3f7`, `parry` `0xe1f5fe`, `enemy_death` e `perfect_dodge` `0xffd54f`, `player_hurt` `0xff5252`.
  - `AfterimageTrail`: sem dash, `ghosts` vazio; em dash de 180 ms com `tick` a cada 16 ms, no máximo 4 fantasmas, espaçados por ≥ 45 ms; 200 ms depois do último, vazio; alfa decresce com a idade.
  - `ChargeTracker`: `level` é 0 antes de `observe(..., true)`, 0,5 aos 400 ms, 1 a partir de 800 ms, 0 depois de `release()` ou de `observe(..., false)`.
- [ ] **Step 2:** `npx vitest run src/visual/fx` → FAIL.
- [ ] **Step 3:** implementar os módulos puros → PASS.
- [ ] **Step 4:** implementar a parte Phaser:
  - `fxTextures.ts`: gera `fx-arrow` (flecha 18×5 com ponta) e `fx-soft` (disco radial suave 32 px) por `scene.textures.createCanvas`, uma vez.
  - `FxView`: um `Graphics` de partículas com `setBlendMode(ADD)` na profundidade 93000; 4 `Image` de pós-imagem (profundidade logo abaixo do jogador, alfa do fantasma, tint branco, ou `0xffd54f` por 250 ms depois de uma deixa `perfect_dodge`); 12 + 12 `Image` de flecha (jogador amarelo, inimigo `ENEMY_SHOT_COLOR`), giradas pelo ângulo de tela entre a posição do projétil e a posição um passo à frente na direção dele (ler o campo de direção/velocidade do tipo de `encounter.projectiles.active`), com um traço de 14 px atrás, alfa 0,4.
  - `handleCue`: dispara `particleSpec(cue.id, cue.level)` no centro do alvo (`at: 'payload'` usa `x`,`y` do evento). `enemy.death` é emitido **antes** do respawn, então a posição lida na hora ainda é a da morte. Direção da rajada: do atacante para o alvo.
  - `feedbackView.ts`: (a) arco do jogador vira **crescente** (faixa de 70% a 100% do alcance), branco no leve, dourado e mais largo no pesado/carregado, desvanecendo em `ARC_FADE_MS`; (b) telegraph de setor e de slam ganha um contorno externo que encolhe de 1,25× para 1× do alcance conforme `progress` vai a 1; o da investida pulsa o alfa do contorno; (c) brilho de carga: elipse dourada sob o jogador com alfa `0,5 * ChargeTracker.level`, onde "carregando" = `player.state === 'acting' && player.currentActionDef?.actionType === 'charged' && player.attackHitbox() === null`, e `release()` na deixa `slash_charged`; (d) números de dano: fonte `'Arial Black', Arial, sans-serif`, 18/22/26 px por nível, "pop" de escala 1,4 → 1 em 120 ms, dourado `#ffd54f` no pesado; (e) `enemy_death`: anel dourado de raio 110; (f) `stamina_denied`: um ícone de barra vazia (retângulo contornado, 22×6 px, vermelho) sobre a cabeça do jogador por 300 ms, do pool criado no construtor.
  - Fica para depois, por depender de arte ou da HUD nova: a faixa `INIMIGO ABATIDO` (etapa 2) e o corpo do inimigo caindo (etapa 3).
  - `worldView.ts`: remove os círculos de projétil (as flechas são do `FxView`); `flash('player')` passa a `setTintFill(0xff5252)`; durante um telegraph (`encounter.assaltante.telegraph !== null`) chama `assaltanteSprite.setGlow(cor do telegraph, 4)` e `setGlow(null)` fora dele; itens no chão ganham halo pulsante (`fx-soft` aditivo) e um feixe vertical fino da cor do item.
  - `ArenaScene.ts`: criar `FxView` antes de `cameraRig.attach`; no assinante de eventos, um terceiro `try/catch` chama `fxView.handleCue` para cada `cuesFor(e)`; em `update`, `fxView.update(...)` depois de `feedback.update`.
- [ ] **Step 5:** `npm test`, `npm run typecheck`, `npm run build` verdes.
- [ ] **Step 6:** commit `feat: particulas, rastros, pos-imagens e flechas no combate`.

### Task 5: Efeitos de tela e câmera

**Files:**
- Create: `src/visual/fx/screenFxModel.ts` + teste, `src/scenes/view/screenFxView.ts`
- Modify: `src/scenes/view/cameraRig.ts`, `src/scenes/ArenaScene.ts`

**Interfaces:**
- Consumes: `VisualOptions`, `shakeScale` (Task 1); `OptionsStore` (Task 2); `FxCue` (Task 3).
- Produces:
```ts
// screenFxModel.ts: pure timing
export interface ScreenFxState { vignetteAlpha: number; flashAlpha: number; flashColor: number; edgeAlpha: number; edgeColor: number }
export class ScreenFxModel {
  hurt(nowMs: number): void;   // red vignette 0.5 -> 0 in 350 ms
  parry(nowMs: number): void;  // white-blue flash 0.25 -> 0 in 120 ms
  death(nowMs: number): void;  // red vignette held at 0.6
  state(nowMs: number, hpFraction: number, flashes: boolean): ScreenFxState;
}
// screenFxView.ts
export class ScreenFxView { readonly objects: Phaser.GameObjects.GameObject[]; constructor(scene: Phaser.Scene); apply(s: ScreenFxState): void }
// cameraRig.ts (added)
setShakeScale(k: number): void;            // applied to every shake; 0 skips the shake
punch(amount?: number /* 0.04 */, ms?: number /* 140 */): void; // zoom in and back; ignored while one runs; a wheel zoom cancels it
```

- [ ] **Step 1: testes que falham**
  - Sem nada disparado e vida cheia: tudo 0.
  - `hurt(0)`: `vignetteAlpha` 0,5 em t=0, entre 0,2 e 0,3 em t=175, 0 em t≥350.
  - `parry(0)` com `flashes: true`: `flashAlpha` 0,25 em t=0, 0 em t≥120, `flashColor` `0xe1f5fe`, `edgeAlpha` 0.
  - `parry(0)` com `flashes: false`: `flashAlpha` **sempre 0** e `edgeAlpha` > 0 até t=120 (Review Focus 5).
  - Vida abaixo de 25% (`hpFraction` 0,2): `vignetteAlpha` oscila entre 0,15 e 0,35 ao longo de 2 s e nunca sai dessa faixa; a 25% exatos, 0; `hpFraction` 0 (morto) não pulsa.
  - `hurt` durante pouca vida: usa o maior dos dois alfas.
- [ ] **Step 2:** `npx vitest run src/visual/fx/screenFxModel.test.ts` → FAIL.
- [ ] **Step 3:** implementar modelo → PASS.
- [ ] **Step 4:** `ScreenFxView`: uma `Image` de vinheta (textura `fx-vignette`, radial transparente no centro e opaca na borda, gerada em canvas, esticada em 1280×720, tint `0xff5252`), um `Rectangle` de tela cheia para o clarão e um `Graphics` de borda (moldura de 6 px) para a marca. Em `ArenaScene`: criar antes de `attach` e passar `[...hud.objects, ...screenFx.objects]`; deixas `player_hurt` → `hurt`, `parry` → `parry` + `cameraRig.punch()`, `player_death` → `death`; `cameraRig.setShakeScale(shakeScale(options.shake))` na criação e em `onChange`; `apply(model.state(now, player.hp / PLAYER_MAX_HP, options.flashes))` em `update`. Cancelar o `onChange` no `SHUTDOWN`.
- [ ] **Step 5:** `npm test`, `npm run typecheck` verdes.
- [ ] **Step 6:** commit `feat: vinheta de dano, clarao de aparo e opcoes de tremor`.

### Task 6: Motor de áudio e efeitos sonoros

**Files:**
- Create: `src/audio/sfxPatches.ts` + teste, `src/audio/audioEngine.ts` + teste, `src/audio/audioRegistry.ts`

**Interfaces:**
- Consumes: `FxId`, `FX_IDS` (Task 3); `Volumes` (Task 1).
- Produces:
```ts
// sfxPatches.ts: pure
export type SfxId = FxId | 'low_hp_beat' | 'ui_move' | 'ui_select';
export interface SfxLayer {
  wave: 'sine' | 'triangle' | 'square' | 'sawtooth' | 'noise';
  freq: number; freqEnd?: number;          // Hz; exponential glide when freqEnd is set
  attackMs: number; decayMs: number;       // linear attack, exponential decay
  gain: number;                            // 0..1 peak
  delayMs?: number; filterHz?: number;     // lowpass for noise and saw
}
export const SFX_PATCHES: Record<SfxId, readonly SfxLayer[]>;
export function patchDurationMs(layers: readonly SfxLayer[]): number;
// audioEngine.ts
export type MusicMode = 'off' | 'arena' | 'boss';
export interface AudioEngine {
  unlock(): void;                       // call from a user gesture; safe to call many times
  play(id: SfxId, level?: 1 | 2 | 3): void;
  setMusic(mode: MusicMode): void;      // implemented in Task 7; a no-op here
  setVolumes(v: Volumes): void;
  destroy(): void;
}
export function createAudioEngine(makeContext: (() => AudioContext) | null, nowMs?: () => number): AudioEngine;
// audioRegistry.ts
export function audioFromRegistry(registry: Phaser.Data.DataManager, options: OptionsStore): AudioEngine; // one engine per game (key 'audio'), volumes follow the options store
```

- [ ] **Step 1: testes que falham**
  - Todo `SfxId` (os de `FX_IDS` mais os três extras) tem ao menos uma camada.
  - Toda camada: `0 < gain ≤ 1`, `freq` entre 30 e 8000 (ruído ignora `freq`), `attackMs ≥ 1`, `decayMs ≥ 20`; `patchDurationMs` de qualquer patch ≤ 1200.
  - Identidade sonora: `parry` tem a camada de maior frequência entre as defesas (`freq ≥ 1800`); `hit_heavy` tem camada com `freq ≤ 120`; `stamina_denied` dura ≤ 150 ms.
  - `createAudioEngine(null)`: `unlock`, `play`, `setVolumes`, `setMusic`, `destroy` não lançam (Review Focus 1).
  - `createAudioEngine(() => { throw new Error('blocked') })`: idem, nada lança.
  - Com um `AudioContext` falso (objeto que conta `createOscillator`/`createBufferSource`): `play` antes de `unlock` não cria nós; depois de `unlock`, cria; duas chamadas de `play('hit_light')` com menos de 40 ms entre elas criam nós só uma vez; com 16 vozes ativas, a próxima é descartada (Review Focus 3); `setVolumes({ master: 0, ... })` zera o ganho mestre; `destroy` fecha o contexto e `play` depois dele não cria nós.
- [ ] **Step 2:** `npx vitest run src/audio` → FAIL.
- [ ] **Step 3:** implementar. Grafo: cada camada → ganho da voz → ganho `sfx` → ganho `master` → destino; ruído é um `AudioBuffer` de 1 s de ruído branco criado uma vez. `level` multiplica o ganho da voz por 0,8 / 1 / 1,2. O contexto é criado só no primeiro `unlock`; se o estado for `suspended`, chama `resume()`. Diretrizes de timbre para `SFX_PATCHES`: golpes = ruído filtrado com glide descendente; impactos = seno grave curto + ruído; bloqueio = dois senos inarmônicos (metal); aparo = sino (senos 1800–3200 Hz, decaimento de 500 ms); esquiva = ruído com filtro subindo; negação = quadrada grave de 80 ms; morte de inimigo = tríade maior ascendente; telegraphs = uma nota curta distinta por tipo (swing 440, combo 494, slam 220, lunge 660).
- [ ] **Step 4:** PASS; `npm run typecheck`.
- [ ] **Step 5:** commit `feat: motor de audio e efeitos sonoros sintetizados`.

### Task 7: Música e diretor de áudio

**Files:**
- Create: `src/audio/musicScore.ts` + teste, `src/audio/music.ts`, `src/audio/audioDirector.ts` + teste
- Modify: `src/audio/audioEngine.ts` (`setMusic`), `src/scenes/ArenaScene.ts`, `src/scenes/MenuScene.ts`

**Interfaces:**
- Consumes: Task 6; `cuesFor` (Task 3).
- Produces:
```ts
// musicScore.ts: pure, deterministic
export interface NoteEvent { beat: number; lengthBeats: number; midi: number; voice: 'drone' | 'pad' | 'ostinato' | 'drum' }
export const MUSIC_BPM = { arena: 60, boss: 96 } as const;
export function scoreBar(mode: 'arena' | 'boss', bar: number): NoteEvent[]; // 4 beats per bar, beat relative to the bar
// audioDirector.ts
export class AudioDirector {
  constructor(engine: AudioEngine, nowMs?: () => number);
  handleEvent(e: LoggedEvent): void;                     // plays every cue of cuesFor(e)
  update(hpFraction: number, inBossRoom: boolean): void; // music mode on change; 'low_hp_beat' every 900 ms while 0 < hp < 0.25
  stop(): void;                                          // on scene shutdown: no more beats; music left to the next scene
}
```

- [ ] **Step 1: testes que falham**
  - `scoreBar` é determinística (mesma entrada, mesma saída) e varia entre compassos (`scoreBar('arena', 0)` ≠ `scoreBar('arena', 1)` em pelo menos 1 de 8 compassos).
  - Toda nota de `pad` e `ostinato` pertence a ré lídio (classes de altura {2, 4, 6, 8, 9, 11, 1}); `drone` só usa ré e lá.
  - `arena` não tem `drum` nem `ostinato`; `boss` tem `drum` em todo compasso e `ostinato` com 8 notas por compasso.
  - Todo `beat` está em [0, 4) e `lengthBeats > 0`.
  - `AudioDirector` com motor falso: `handleEvent` de `player.defense` `parry` chama `play('parry', 3)`; de `ping` não chama nada; `update(1, false)` duas vezes chama `setMusic('arena')` **uma** vez; `update(1, true)` chama `setMusic('boss')`; `update(0.2, false)` em t=0, 500, 900 toca `low_hp_beat` em 0 e 900; `update(0, false)` não toca batimento; depois de `stop()`, `update(0.2, false)` não toca (Review Focus 4).
- [ ] **Step 2:** `npx vitest run src/audio` → FAIL.
- [ ] **Step 3:** implementar `scoreBar` e `AudioDirector` → PASS.
- [ ] **Step 4:** `music.ts`: agendador com `setInterval` de 100 ms que marca as notas dos próximos 300 ms pelo relógio do `AudioContext`. Timbres: `drone` seno + triângulo com LFO lento no ganho; `pad` duas serras desafinadas com passa-baixa em 1200 Hz, ataque 1,5 s e soltura 3 s; `ostinato` triângulo curto; `drum` seno de 55 → 40 Hz em 180 ms mais um estalo de ruído. Troca de modo por crossfade de 1,5 s; `setMusic` com o modo atual não faz nada (não reinicia nem duplica); `destroy` limpa o intervalo.
- [ ] **Step 5:** ligar: `ArenaScene` cria `AudioDirector` com `audioFromRegistry`, chama `handleEvent` no assinante (quarto `try/catch`), `update(player.hp / PLAYER_MAX_HP, director.inBossRoom)` por quadro e `stop()` no `SHUTDOWN`; `unlock()` no primeiro `keydown` ou `pointerdown`. `MenuScene`: `unlock()` no primeiro gesto, `setMusic('arena')`, `play('ui_move')` ao mudar a seleção e `play('ui_select')` ao ativar.
- [ ] **Step 6:** `npm test`, `npm run typecheck`, `npm run build` verdes.
- [ ] **Step 7:** commit `feat: musica ambiente e do chefe, e som ligado aos eventos do jogo`.

### Task 8: Tela de Opções no menu

**Files:**
- Create: `src/scenes/menu/optionsScreen.ts` + teste
- Modify: `src/scenes/menu/menuModel.ts` (+ teste), `src/scenes/MenuScene.ts`, e onde a lista do modo nuvem é montada (procurar `'howto'` em `src/scenes/menu/menuState.ts`)

**Interfaces:**
- Consumes: Tasks 1, 2, 6.
- Produces:
```ts
// menuModel.ts
export type MenuId = /* existing */ | 'options';
// optionsScreen.ts: pure
export type OptionRow = 'shake' | 'flashes' | 'master' | 'sfx' | 'music';
export const OPTION_ROWS: readonly OptionRow[];
export function adjust(o: VisualOptions, row: OptionRow, delta: 1 | -1): VisualOptions;
export function rowLabel(o: VisualOptions, row: OptionRow): string;
```

- [ ] **Step 1: testes que falham**
  - O item `{ id: 'options', label: 'Opções', enabled: true }` vem logo depois de `'howto'` em `MENU_ITEMS` e na lista do modo nuvem.
  - `adjust`: `shake` cicla `off → reduced → full → off` com +1 e o inverso com −1; `flashes` alterna; volumes andam 0,1, ficam em 0..1 e sem erro de ponto flutuante (`0.8 + 0.1` dá `0.9`, não `0.9000000001`); não muta a entrada.
  - `rowLabel`: `'Tremor de tela: completo'` / `'reduzido'` / `'desligado'`; `'Flashes de tela: ligado'` / `'desligado'`; `'Volume geral: 80%'`; `'Volume dos efeitos: 100%'`; `'Volume da música: 60%'`.
- [ ] **Step 2:** `npx vitest run src/scenes/menu` → FAIL.
- [ ] **Step 3:** implementar o puro → PASS.
- [ ] **Step 4:** `MenuScene`: nova tela `'options'` no mesmo estilo das telas de texto atuais (uma linha por `OPTION_ROWS`, a selecionada destacada); ↑/↓ escolhe a linha, ←/→ chama `adjust` e `optionsStore.set` (que persiste e atualiza o volume ao vivo), `Esc` volta; `play('ui_move')` a cada ajuste. Rodapé: `'← → ajusta   ↑ ↓ escolhe   Esc volta'`.
- [ ] **Step 5:** `npm test`, `npm run typecheck` verdes.
- [ ] **Step 6:** commit `feat: tela de opcoes no menu (tremor, flashes e volume)`.

### Task 9: Verificação no navegador

**Files:** nenhum de produção. Capturas em `docs/superpowers/plans/e1-capturas/` (não versionadas).

- [ ] **Step 1:** `npm test` (2025 antigos + novos, +1 pulado), `npm run typecheck`, `npm run build` → todos verdes. Registrar os números.
- [ ] **Step 2:** `git diff --stat master -- src/combat src/boss src/enemy src/game src/ai src/opportunity src/predictor src/profile src/experiments` → **saída vazia**.
- [ ] **Step 3:** abrir o jogo (servidor de desenvolvimento, painel do navegador) com `?boss=demo` e conferir, com captura de tela de cada item: golpe leve e pesado com rastro; faíscas e número ao acertar; pós-imagens na esquiva; bloqueio com faíscas azuis; aparo com clarão e anel; vinheta ao levar dano e com pouca vida; telegraph com contorno que fecha; flechas no lugar dos círculos; itens com halo; morte de inimigo com partículas douradas; sala do chefe com a música trocando.
- [ ] **Step 4:** Opções: tremor desligado (sem tremor ao apanhar); flashes desligados (marca de borda no aparo, sem clarão); volume geral em 0 (silêncio). Recarregar a página e conferir que as opções ficaram.
- [ ] **Step 5:** console do navegador sem erro nem aviso novo durante uma run inteira e uma ida e volta ao menu (Esc → Jogar), com a música tocando uma só vez.
- [ ] **Step 6:** conferir no painel `Tab` (ou no export F8) que o `session.start` da sessão tem `visual_version: 'v2-epico-e1'` e `visual_options`.
- [ ] **Step 7:** relatar ao autor o que foi visto, o que não pôde ser verificado (o som só o autor ouve) e as capturas. O autor joga e decide se o som sintetizado convence (spec §5.2) antes da etapa 2.
