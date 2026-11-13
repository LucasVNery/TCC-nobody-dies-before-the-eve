# Transições do fluxo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tela de morte, faixa `SALA n` com clarão dourado ao trocar de sala e chegada do inimigo a cada encontro, tudo como retenções de apresentação que não mexem na simulação.

**Architecture:** Um modelo puro (`FlowModel`) lê os eventos do barramento e diz em que fase a cena está (`play`, `encounter`, `room`, `death`). Enquanto a fase não é `play`, `ArenaScene` não chama `stack.step` nem entrega entrada ao jogador (mesmo mecanismo da pausa). Funções puras dão a linha do tempo de cada transição; as views só desenham.

**Tech Stack:** TypeScript 5.9 strict, Phaser 3.90, Vitest 2.

**Spec:** `docs/superpowers/specs/2026-11-11-rework-visual-epico-design.md` §5.4 (Transições, Morte), §4.4 (retenções), §5.8 (opções).

## Global Constraints

- Só se edita `src/scenes/`, `src/visual/`, `src/audio/`, `docs/` e o campo `VISUAL_VERSION` em `src/telemetry/schema.ts`. Nunca `combat`, `boss`, `enemy`, `game`, `ai`, `opportunity`, `predictor`, `profile`, `experiments`, `cloud`, `core`.
- A lógica decide, o visual obedece: nada aqui emite evento, escreve em estado de jogo ou usa o PRNG da simulação.
- Retenções não consomem simulação: sem `stack.step` e sem entrada de jogo; `t_ms` não avança. Limites: encontro até 600 ms, sala até 1200 ms; a morte fica até o jogador confirmar.
- Flashes desligados: nenhum flash de tela cheia, só a marca na borda (o clarão dourado segue isso). Tremor desligado: sem o zoom lento da morte.
- Textos de interface em português; código e comentários em inglês. Importes de Phaser nos módulos puros são `import type`.
- Commits sem coautoria do Claude; a mensagem é aprovada pelo autor antes (a mensagem de cada commit abaixo é a proposta).
- 60 fps; sem dependência nova; `npm test` e `npm run preditor` não dependem de Phaser.

## Review Focus

1. Morte no mesmo passo de um fim de encontro ou sala (a lógica já abriu a próxima run): a morte vence, e nenhum passo extra roda depois dela no mesmo quadro. (Task 1, Task 5)
2. Tecla de ataque ou guarda segurada ao fim de uma retenção: a entrada é devolvida como na pausa, sem personagem preso carregando ou bloqueando. (Task 5)
3. Esc e a pausa durante uma retenção: o relógio da retenção não anda pausado nem atrás da cortina; Esc não abre a pausa na tela de morte. (Task 5)
4. Confirmar sem querer na morte (martelando ataque ou Enter): nada é aceito antes de `DEATH_ACCEPT_MS`, e Enter repetido é ignorado. (Task 2, Task 5)
5. Voltar ao menu pela tela de morte: um único `leave`, sem pisar na cortina nem em `leaving`. (Task 5)

## File Structure

- Criar `src/visual/flow/flowModel.ts`, `roomEntry.ts`, `enemyArrival.ts`, `deathScreen.ts` (+ testes): modelos puros.
- Criar `src/scenes/view/roomBannerView.ts`, `src/scenes/view/deathScreenView.ts`: views de UI.
- Modificar `src/visual/fx/screenFxModel.ts` (clarão dourado), `src/scenes/view/worldView.ts` (congelar, caído, chegada), `src/scenes/view/cameraRig.ts` (zoom lento e corte), `src/scenes/ArenaScene.ts` (ligação), `src/audio/sfxPatches.ts` (som da sala), `src/telemetry/schema.ts` (versão visual).

### Task 1: FlowModel

**Files:**
- Create: `src/visual/flow/flowModel.ts`
- Test: `src/visual/flow/flowModel.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type FlowPhase = 'play' | 'encounter' | 'room' | 'death';
  export interface RunSummary { cause: 'death' | 'victory' | 'abandoned'; durationMs: number; roomsCleared: number; encountersCleared: number }
  export const HOLD_MS: { readonly encounter: 500; readonly room: 1100 };
  export class FlowModel {
    readonly phase: FlowPhase; readonly holding: boolean; // holding = phase !== 'play'
    readonly elapsedMs: number; readonly roomIdx: number; readonly summary: RunSummary | null;
    note(e: { type: string; [key: string]: unknown }): void;
    begin(roomIdx: number): void;
    tick(deltaMs: number): boolean;
    confirmDeath(): void;
  }
  ```

- [ ] **Step 1: Write the failing tests** (`flowModel.test.ts`). Eventos como `{ type: 'room.enter', room_idx: 2 }`.
  - Começa em `play`, `holding` falso.
  - `note(room.enter room_idx 2)` → fase `room`, `roomIdx` 2, `elapsedMs` 0; `tick(1099)` devolve false e segue `room`; `tick(1)` devolve true, fase `play`.
  - `note(encounter.start)` em `play` → fase `encounter`, termina em 500 ms (`tick(499)` false, `tick(1)` true).
  - `room.enter` seguido de `encounter.start` no mesmo passo: fica em `room` e o tempo não reinicia.
  - `note(player.death)` → `death`; `tick(100000)` nunca termina e `elapsedMs` cresce; `note(room.enter room_idx 0)` depois da morte não muda a fase.
  - Morte depois de `room.enter` no mesmo passo: fase `death`.
  - `note(run.end {cause:'death', duration_ms:90500, rooms_cleared:1, encounters_cleared:4})` → `summary` igual a `{cause:'death', durationMs:90500, roomsCleared:1, encountersCleared:4}`.
  - `confirmDeath()` na morte com `room.enter room_idx 0` guardado → fase `room`, `roomIdx` 0, `elapsedMs` 0, `summary` nulo; fora da morte não faz nada.
  - `begin(0)` em `play` → fase `room`; chamado em fase `room` não reinicia o tempo.
- [ ] **Step 2: Run** `npx vitest run src/visual/flow/flowModel.test.ts`. Expected: FAIL (módulo não existe).
- [ ] **Step 3: Implement** `FlowModel` como descrito nos testes. `tick` só avança fora de `play`; na morte nunca devolve true.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/visual/flow/flowModel.ts src/visual/flow/flowModel.test.ts
  git commit -m "feat: modelo do fluxo (retenções de encontro, sala e morte)"
  ```

### Task 2: Linhas do tempo (faixa da sala, chegada do inimigo, tela de morte)

**Files:**
- Create: `src/visual/flow/roomEntry.ts`, `src/visual/flow/enemyArrival.ts`, `src/visual/flow/deathScreen.ts`
- Test: `src/visual/flow/roomEntry.test.ts`, `enemyArrival.test.ts`, `deathScreen.test.ts`

**Interfaces:**
- Consumes: `RunSummary` (Task 1).
- Produces:
  ```ts
  // roomEntry.ts
  export function roomBannerLabel(roomIdx: number, bossRoom: boolean): string; // 'SALA 3' | 'SALA DO CHEFE'
  export function roomEntryState(elapsedMs: number): { bannerAlpha: number; riseY: number };
  // enemyArrival.ts
  export function arrivalState(elapsedMs: number): { alpha: number; ring: number | null }; // ring: 0..1 or null when over
  // deathScreen.ts
  export const DEATH_ACCEPT_MS = 900;
  export const DEATH_ITEMS: readonly { id: 'again' | 'menu'; label: string }[]; // 'Jogar de novo', 'Voltar ao menu'
  export interface DeathScreenState { veilAlpha: number; desaturate: number; zoomK: number; bannerAlpha: number; summaryAlpha: number; actionsAlpha: number }
  export function deathScreenState(elapsedMs: number): DeathScreenState;
  export function formatRunTime(ms: number): string; // 'm:ss'
  export function summaryLines(s: RunSummary): string[]; // ['Encontros vencidos: 4', 'Sala alcançada: 2', 'Tempo: 1:30']
  export class DeathChoiceModel { readonly selected: number; move(d: 1 | -1): void; select(i: number): void; choose(elapsedMs: number): 'again' | 'menu' | null; reset(): void }
  ```

- [ ] **Step 1: Write the failing tests**
  - `roomBannerLabel(0,false)` = `'SALA 1'`; `roomBannerLabel(4,false)` = `'SALA 5'`; com `bossRoom` true = `'SALA DO CHEFE'`.
  - `roomEntryState(0).bannerAlpha` = 0; em 220 ms = 1; em 500 ms = 1; em 1100 ms = 0; `riseY` vale 14 em 0 e 0 em 220 ms; nunca fora de [0,1] para `elapsedMs` de -50 a 5000.
  - `arrivalState(0).alpha` = 0; `alpha` = 1 de 400 ms em diante; `ring` é 0 em 0 ms, cresce, e é `null` de 500 ms em diante.
  - `deathScreenState`: tudo 0 em 0 ms; `veilAlpha` 0,55 e `desaturate` 1 ao fim (900 ms e 1200 ms); `zoomK` vai de 1 a 1,12 em 1500 ms; `bannerAlpha` 0 até 400 e 1 de 800 ms em diante; `summaryAlpha` 0 até 700 e 1 em 1100; `actionsAlpha` 0 até 900 e 1 em 1200; todos monotônicos não decrescentes.
  - `formatRunTime(90500)` = `'1:30'`; `formatRunTime(5000)` = `'0:05'`; `summaryLines` dá `Sala alcançada` = `roomsCleared + 1`.
  - `DeathChoiceModel`: começa em 0 (`'again'`); `choose(DEATH_ACCEPT_MS - 1)` = null; `choose(DEATH_ACCEPT_MS)` = `'again'`; depois de `move(1)` devolve `'menu'`; `reset()` volta a 0; `select(5)` é ignorado.
- [ ] **Step 2: Run** `npx vitest run src/visual/flow`. Expected: FAIL.
- [ ] **Step 3: Implement** as funções com os números dos testes (interpolação linear; `deathScreenState` e `zoomK` com ease-out; clamp de entrada).
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/visual/flow
  git commit -m "feat: linhas do tempo da faixa de sala, da chegada do inimigo e da tela de morte"
  ```

### Task 3: Clarão dourado da troca de sala

**Files:**
- Modify: `src/visual/fx/screenFxModel.ts`
- Test: `src/visual/fx/screenFxModel.test.ts`

**Interfaces:**
- Produces: `ScreenFxModel.roomChange(nowMs: number): void`; em `state()`, o clarão dourado (`FX_COLORS.gold`) tem alfa de pico 0,7 e cai a zero em 520 ms; com `flashes` falso o `flashAlpha` é 0 e a marca de borda aparece em dourado (mesma regra do parry). Quando parry e sala coincidem vale a fonte de maior alfa, com a cor dela.

- [ ] **Step 1: Write the failing test** em `screenFxModel.test.ts`: depois de `roomChange(0)`, `state(0,1,true).flashAlpha` ≈ 0,7 e `flashColor` = `FX_COLORS.gold`; `state(520,1,true).flashAlpha` = 0; `state(0,1,false).flashAlpha` = 0 e `edgeAlpha` > 0 com `edgeColor` dourado; com parry mais forte ao mesmo tempo a cor é a do parry.
- [ ] **Step 2: Run** `npx vitest run src/visual/fx/screenFxModel.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `roomChange` e a escolha da fonte dominante em `state()` sem mudar o resultado dos testes existentes.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS (testes antigos intactos).
- [ ] **Step 5: Commit**
  ```bash
  git add src/visual/fx/screenFxModel.ts src/visual/fx/screenFxModel.test.ts
  git commit -m "feat: clarão dourado ao trocar de sala (com marca de borda sem flashes)"
  ```

### Task 4: Views e ganchos de câmera e mundo

**Files:**
- Create: `src/scenes/view/roomBannerView.ts`, `src/scenes/view/deathScreenView.ts`
- Modify: `src/scenes/view/worldView.ts`, `src/scenes/view/cameraRig.ts`, `src/audio/sfxPatches.ts`

**Interfaces:**
- Consumes: `roomEntryState`, `deathScreenState`, `DEATH_ITEMS`, `summaryLines`, `RunSummary`, `arrivalState` (Task 2); `drawGildedFrame` de `gildedFrame.ts`.
- Produces:
  ```ts
  class RoomBannerView { readonly objects: GameObject[]; render(label: string, s: { bannerAlpha: number; riseY: number }): void; hide(): void }
  class DeathScreenView {
    readonly objects: GameObject[];
    constructor(scene: Phaser.Scene, on: { point(i: number): void; choose(i: number): void });
    setVisible(on: boolean): void;
    render(s: DeathScreenState, selected: number, summary: RunSummary | null): void;
  }
  // WorldView
  freeze(on: boolean): void;       // true: ignora sync/recordStep e guarda a última troca de sala; false: aplica a guardada
  setPlayerFallen(on: boolean): void; // cinza e meio apagado
  setArrival(a: { alpha: number; ring: number | null } | null): void; // alfa do inimigo + anel dourado no chão
  // CameraRig
  holdZoom(k: number): void;       // base * k; ignora a roda; sem efeito com tremor desligado
  releaseZoom(): void;
  snap(): void;                    // centra a câmera no alvo agora (sem deslizar)
  ```
- Textos: faixa `SALA n` em serifa 44 px, espaçada, dourado-creme com brilho, sobre uma tira azul-crepúsculo translúcida de 90 px com filetes dourados, a ~y 250 (o dourado e o azul da pausa). Tela de morte: véu, `VOCÊ MORREU` (creme-dourado, sem vermelho sangue: a direção é "épico sem a pegada dark"), as linhas de `summaryLines`, os dois botões no estilo da pausa e a dica `↑ ↓ escolhe   ·   Enter confirma`. A dessaturação (`desaturate`) é um `postFX` de matriz de cor na câmera do mundo, só quando o renderizador é WebGL e dentro de `try`; no Canvas o véu sozinho basta (e a HUD, que está na outra câmera, mantém as cores). Os objetos vão na lista de UI do `CameraRig.attach`, com profundidade abaixo da pausa (5000).
- Som: `room_enter` em `sfxPatches.ts` (duas notas curtas ascendentes, suaves) no formato dos patches existentes.

- [ ] **Step 1: Run** `npx vitest run src/audio` para ver o teste de patches atual passar antes de mexer. Expected: PASS.
- [ ] **Step 2: Implement** as duas views e os ganchos acima. O anel de chegada é um `Graphics` novo no `WorldView`, criado no construtor (antes do `CameraRig.attach`), na profundidade `AURA_DEPTH + 1`, desenhado com `rangeEllipseSize` no pé do inimigo. O alfa do inimigo vai no container do sprite. `freeze(true)` não deixa o `sync` mexer em nada; ao liberar, aplica a última sala guardada.
- [ ] **Step 3: Add** o patch `room_enter` e, se o teste de patches listar ids, o id novo na lista.
- [ ] **Step 4: Run** `npx tsc --noEmit && npx vitest run src/audio src/scenes`. Expected: sem erros, testes PASS.
- [ ] **Step 5: Commit**
  ```bash
  git add src/scenes/view src/audio
  git commit -m "feat: views da faixa de sala e da tela de morte, ganchos de mundo e câmera"
  ```

### Task 5: Ligação na ArenaScene

**Files:**
- Modify: `src/scenes/ArenaScene.ts`

**Interfaces:**
- Consumes: tudo das Tasks 1 a 4; `ScreenFxModel.roomChange`; `loadingCurtain`.
- Comportamento exigido:
  - `flow = new FlowModel()` por `create()`; no assinante do recorder, dentro do `try` das cues, `flow.note(e)`. `room.enter` também chama `screenFxModel.roomChange(now)` e toca `room_enter` (por `engine.play`); `player.death` entra em `world.freeze(true)` e `world.setPlayerFallen(true)`.
  - `frozen()` passa a incluir `flow.holding`. O callback do laço fixo ignora o passo quando `flow.holding` (a morte vence passos extras do mesmo quadro).
  - Em `started.then`, quando a run começa: `flow.begin(0)` (não reinicia se os eventos já foram vistos).
  - `update`: em `death`, só `world.animate`, `screenFx.apply`, `deathView.render(deathScreenState(flow.elapsedMs), …)` e `cameraRig.holdZoom(zoomK)`; sem `sync`, sem `hud.update`, sem `feedback.update`, sem `fx.update`, sem `enemyHealth.update` e sem `air.setBossRoom` (para manter o último quadro). Em `encounter` e `room`, o resto do quadro roda normal (sem `loop.advance` nem `playerInput.update`), com `world.setArrival(arrivalState(flow.elapsedMs))` e, em `room`, `roomBanner.render(roomBannerLabel(flow.roomIdx, director.inBossRoom), roomEntryState(flow.elapsedMs))`. `flow.tick(delta)` só roda depois dos retornos antecipados da pausa e da cortina; se devolver true: `world.setArrival(null)`, `roomBanner.hide()` e `resumePlay()`.
  - `resumePlay()` (extraído de `applyPause`): `resumeGuard = true`, `playerInput.syncHeld(intents())`, `feedback.resume(performance.now())`.
  - Morte: `Enter` (sem `e.repeat`), setas e W/S movem e confirmam como na pausa (`DeathChoiceModel.choose(flow.elapsedMs)`); clique nos botões idem. `'again'`: `flow.confirmDeath()`, `world.setPlayerFallen(false)`, `world.freeze(false)`, `deathView.setVisible(false)`, `cameraRig.releaseZoom()`, `cameraRig.snap()` depois do primeiro `world.sync`, `resumePlay()`. `'menu'`: o mesmo caminho de saída da pausa, extraído para `leaveToMenu()` (um único `leaving`).
  - `togglePause` não abre a pausa em `death`.
- Produces: nada novo para outras tasks.

- [ ] **Step 1: Run** `npx vitest run` para o ponto de partida. Expected: PASS (2233 + os testes novos das Tasks 1 a 3).
- [ ] **Step 2: Implement** a ligação conforme o comportamento exigido acima, em passos pequenos: `frozen()` e o laço; `flow.note` e `begin`; fases `encounter` e `room`; fase `death` e suas teclas; `leaveToMenu`.
- [ ] **Step 3: Run** `npx tsc --noEmit && npx vitest run`. Expected: sem erros de tipo, todos os testes PASS.
- [ ] **Step 4: Commit**
  ```bash
  git add src/scenes/ArenaScene.ts
  git commit -m "feat: retenções de encontro, sala e morte ligadas na arena"
  ```

### Task 6: Versão visual e spec

**Files:**
- Modify: `src/telemetry/schema.ts`, `src/telemetry/telemetryRecorder.test.ts`, `src/scenes/session/sessionController.test.ts` (só se citar o valor), `docs/superpowers/specs/2026-11-11-rework-visual-epico-design.md`

- [ ] **Step 1: Update o teste** que espera `'v2-epico-e4-hud'` para `'v2-epico-e4-hud-fluxo'` e rode: `npx vitest run src/telemetry`. Expected: FAIL.
- [ ] **Step 2: Implement** a constante `VISUAL_VERSION = 'v2-epico-e4-hud-fluxo'` e a frase do comentário que diz o que "-fluxo" acrescenta (tela de morte, faixa e clarão de sala, chegada do inimigo).
- [ ] **Step 3: Run** `npx vitest run src/telemetry`. Expected: PASS.
- [ ] **Step 4: Update** o spec: o bloco de status da §6 (transições feitas; o fade menu/arena é a cortina de carregamento; falta a vitória e a entrada do chefe, que são da E5), a linha de `visual_version` da §9 e a §5.4 (o que foi feito e como: a retenção da morte guarda o último quadro).
- [ ] **Step 5: Commit**
  ```bash
  git add src/telemetry src/scenes/session docs/superpowers/specs
  git commit -m "docs: transições feitas, versão visual v2-epico-e4-hud-fluxo"
  ```

### Task 7: Verificação no navegador

**Files:** nenhum.

- [ ] **Step 1: Run** `npm run dev` pelo `preview_start` e abrir `/?cloud=fake&admin=1&boss=demo`.
- [ ] **Step 2: Verify**, com capturas de tela e leitura do console (sem erros): a faixa `SALA 1` ao entrar; a morte (deixar o inimigo vencer): último quadro mantido, véu, zoom lento, `VOCÊ MORREU`, resumo e botões; `Enter` volta com `SALA 1` e clarão; Esc não abre pausa na morte; `Voltar ao menu` pela morte; a troca de sala (com a tecla de atalho `jumpToBoss` (ver `src/scenes/input/hotkeys.ts`)) mostra `SALA DO CHEFE`; a chegada do inimigo entre encontros; com flashes desligados em Opções, a troca de sala mostra só a marca de borda. O som não é verificável por mim.
- [ ] **Step 3: Run** `npx tsc --noEmit && npx vitest run && npm run build`. Expected: tudo verde.
- [ ] **Step 4:** Sem commit; o resultado vai para o autor testar jogando.

## Fora deste plano

Vitória (§5.7) e entrada do chefe (E5), personagens (E3). O fade entre menu e arena já é a cortina de carregamento (etapa anterior).
