# Inimigos com sabedoria e Arqueiro — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar aos inimigos comuns uma régua de sabedoria (Incompetente … Sábio) derivada do perfil, uma curva de pressão (~+20% de ataques, mais colado contra kiting) e um inimigo à distância (Arqueiro), tudo usável desde a run 1.

**Architecture:** Módulos puros novos em `src/enemy/` (régua `W`, curva de ajuste, detector de kiting) entram no `AssaltanteController` por um objeto de ajuste por encontro, **opt-in** pela pilha de telemetria (como o chefe), de modo que sem a opção o comportamento é idêntico ao 0.0.7. O Arqueiro é uma **variante** do mesmo controlador (como o modo chefe), com projéteis inimigos numa segunda instância de `ProjectileSystem`.

**Tech Stack:** TypeScript 5.9 strict, Phaser 3.90, Vite 5, Vitest 2.

**Spec:** `docs/superpowers/specs/2026-11-08-inimigos-sabedoria-design.md` (seções 4–8b são vinculantes; este plano as argumenta).

## Rulings do plano (decididas aqui; custo se erradas: retrabalho local)

- **P1 (muda a ordem da spec §8):** em vez de extrair uma interface de inimigo antes de tudo, o Arqueiro é uma **variante do `AssaltanteController`** (`variant: 'assaltante' | 'arqueiro'`). Motivo: `Encounter`, `buildCtx`, agentes, `worldView` e `RunDirector` leem `encounter.assaltante`; a variante os mantém válidos sem refatorar. O agente V0 nunca vê o Arqueiro porque ele é opt-in.
- **P2 (estende a spec §6/8b-10):** encontros com Arqueiro também **não** alimentam `patience` (`isPatientAttack` depende de ameaça corpo a corpo), além de `distance` e `punish`. O Arqueiro não abre janela `punish`.
- **P3:** a opção da pilha é `enemies?: { wisdom?: { source: 'profile' } | { fixed: number }; archer?: { chance: number } }`. `fixed` existe só para testes e calibração.
- **P4:** o detector de kiting usa `k` em [0,1]: sobe `1/4` por segundo enquanto a distância ao inimigo > `ATTACK_REACH + 30`, cai `1/2` por segundo caso contrário (spec 8b-5).

## Global Constraints

- Commits só com a mensagem listada em cada task, **sem trailer de co-autoria** (regra do autor); sem push nem merge; `git add` com caminhos explícitos (nunca `-A`/`.`).
- Imutáveis: `src/experiments/v0/**`, `src/experiments/v02/**`, `experiments/v0/results/**`, `tools/run-v0.ts`, `tools/calibrate-v0.ts`, `tools/run-v02.ts`. `AttackKind` (`src/combat/eliteDefs.ts`) **não muda**; o tiro usa `EnemyAttackKind = AttackKind | 'shot'` só em eventos/telemetria.
- Com a opção `enemies` ausente, ou `W` = 0 e `k` = 0, o log de eventos de uma partida com semente fixa é **idêntico** ao do 0.0.7 (teste de regressão na Task 3).
- A telegrafia dos ataques nunca é encurtada; nenhuma constante compartilhada (`ELITE`, `LUNGE`, `LONG_LUNGE`) é mutada; o chefe não é afetado.
- Teto rígido: pausa entre padrões ≥ 400 ms; velocidade de perseguição ≤ 1,25× a base; recarga de `LUNGE` e `LONG_LUNGE` ≥ 3000 ms.
- Sementes: 4242 em testes e calibração; nunca 20261019, 20261105 ou 20261110.
- Nenhuma credencial, chave ou e-mail em arquivos versionados. `npx vitest run`, `npx tsc --noEmit`, `npm run build` limpos no fim de cada task (suíte ≈ 25 s; rodar uma vez antes de commitar).

## Review Focus

- **Regressão:** `enemies` ausente ⇒ log idêntico ao 0.0.7 (inclusive consumo da PRNG); `W`=0,`k`=0 ⇒ idêntico.
- **Chefe intocado:** com `W` > 0 a luta do chefe usa só `advanceMult`/barragem atuais.
- **Justiça:** telegrafia inalterada em qualquer `W`; no teto, nenhum caso de dano sem janela de esquiva; pausa/velocidade/recarga nos tetos.
- **Arqueiro esquivável:** projétil mais lento que o dash do jogador, janela de esquiva fecha pelo mesmo fluxo (dodge/block/hit/retreat); sem divisão por zero com jogador na mesma posição; encurralado dispara na próxima recarga, sem travar.
- **Perfil limpo:** encontro com Arqueiro não grava `distance`/`punish`/`patience`; primeiro encontro da run é sempre o Assaltante; `shot` fora da entropia por tipo; logs antigos sem `shot` continuam lendo.

---

### Task 1: Régua de sabedoria (`src/enemy/wisdom.ts`)

**Files:** Create `src/enemy/wisdom.ts`, `src/enemy/wisdom.test.ts`

**Interfaces:**
- Consumes: `readProfile(view: ProfileView, clock: Clock): ProfileReading[]` e `ReadingStatus` (`src/profile/profileReading.ts`); `ProfileView` (`src/profile/profileView.ts`).
- Produces:
  ```ts
  export type WisdomTierId = 'incompetente' | 'desatento' | 'espertinho' | 'astuto' | 'sabio';
  export interface WisdomTier { id: WisdomTierId; label: string; min: number }
  export const WISDOM_TIERS: readonly WisdomTier[]; // min: 0, 0.15, 0.35, 0.55, 0.75; labels: Incompetente, Desatento, Espertinho, Astuto, Sábio
  export function computeWisdom(view: ProfileView): number;   // média de 6 habilidades (relógio 'trait'); status 'insufficient' conta 0, senão a confiança; resultado em [0,1]
  export function wisdomTier(w: number): WisdomTier;           // maior min <= w; w clampado a [0,1]
  ```

- [ ] **Step 1: Write the failing tests** — `computeWisdom` de um `ProfileAccumulator` vazio é exatamente `0` e o degrau é `incompetente`; perfil com 50 ações de 3 rótulos + janelas de família A (construído como em `profileReading.test.ts`) dá `W` > 0,15; uma habilidade `insufficient` cuja `confidence` seja > 0 num `ProfileView` falso conta 0; `wisdomTier` nos limites 0, 0,15, 0,35, 0,55, 0,75, 1 e com −1 / 2 (clamp); `W` é monotônico ao adicionar evidência (3 passos crescentes).
- [ ] **Step 2: Run** `npx vitest run src/enemy/wisdom.test.ts` ⇒ FAIL (módulo inexistente).
- [ ] **Step 3: Implement** `WISDOM_TIERS`, `computeWisdom`, `wisdomTier` conforme a interface; sem estado; sem importar Phaser.
- [ ] **Step 4: Verify** o teste focado passa; `npx tsc --noEmit` limpo.
- [ ] **Step 5: Commit**
  ```bash
  git add src/enemy/wisdom.ts src/enemy/wisdom.test.ts
  git commit -m "feat: enemy wisdom scale from the player profile"
  ```

---

### Task 2: Curva de pressão e detector de kiting (`src/enemy/pressure.ts`)

**Files:** Create `src/enemy/pressure.ts`, `src/enemy/pressure.test.ts`

**Interfaces:**
- Consumes: `ELITE.patternPauseMs` (700), `ATTACK_REACH` (45) de `src/combat/*Defs`.
- Produces:
  ```ts
  export interface EnemyTuning { patternPauseMs: number; chaseSpeedMult: number; lungeWeightMult: number; lungeCooldownScale: number }
  export const NEUTRAL_TUNING: EnemyTuning; // 700, 1, 1, 1 (valores exatos do 0.0.7)
  export const PRESSURE_CONFIG: { pauseMinMs: 400; pauseAtMaxMs: 480; chaseBase: 0.10; chaseKiting: 0.15; chaseMaxMult: 1.25; lungeWeightKiting: 0.6; lungeCooldownKiting: 0.4; lungeCooldownFloorMs: 3000; kitingMargin: 30; kitingRisePerS: 0.25; kitingDecayPerS: 0.5 };
  export function tuningFor(w: number, k: number): EnemyTuning; // w,k clampados a [0,1]
  export class KitingDetector { step(stepMs: number, distance: number): void; get level(): number; reset(): void }
  ```
  Fórmulas: `patternPauseMs = max(400, 700 − 220·W)`; `chaseSpeedMult = min(1.25, 1 + 0.10·W + 0.15·W·k)`; `lungeWeightMult = 1 + 0.6·W·k`; `lungeCooldownScale = 1 − 0.4·W·k`. `tuningFor(0, k)` e `tuningFor(w, 0)` com `w=0` devolvem exatamente `NEUTRAL_TUNING`.

- [ ] **Step 1: Write the failing tests** — `tuningFor(0,0)` deep-equals `NEUTRAL_TUNING` (inclusive `k`=1 com `W`=0); monotonia em `W` e em `k` de cada campo; tetos (`W`=1,`k`=1: pausa ≥ 400, velocidade ≤ 1,25); `KitingDetector`: distância 100 por 2 s ⇒ nível 0,5 (±0,01); depois perto por 1 s ⇒ cai 0,5 ⇒ 0; nunca fora de [0,1]; `reset()` zera; `step` com `stepMs` 0 não muda nada; entrada `NaN`/negativa não produz `NaN`.
- [ ] **Step 2: Run** `npx vitest run src/enemy/pressure.test.ts` ⇒ FAIL.
- [ ] **Step 3: Implement** conforme a interface; `PRESSURE_CONFIG` exportado e usado pelas funções (os valores aqui são o ponto de partida; a Task 4 pode ajustá-los).
- [ ] **Step 4: Verify** teste focado + `tsc`.
- [ ] **Step 5: Commit**
  ```bash
  git add src/enemy/pressure.ts src/enemy/pressure.test.ts
  git commit -m "feat: enemy pressure curve and kiting detector"
  ```

---

### Task 3: Integração opt-in no Assaltante, no Encontro e na pilha

**Files:**
- Modify: `src/combat/assaltanteController.ts` (`patternReady`, `chaseSpeed`, cooldowns do lunge, `setTuning`), `src/ai/rules/assaltanteRules.ts` (`choosePatternRule`), `src/combat/encounter.ts` (detector + repasse de `k`), `src/game/runDirector.ts` (calcula `W` no início do encontro), `src/telemetry/stack.ts` (opção `enemies`)
- Create: `src/enemy/wisdom.integration.test.ts`

**Interfaces:**
- Consumes: `tuningFor`, `KitingDetector`, `NEUTRAL_TUNING`, `computeWisdom` (Tasks 1–2).
- Produces:
  ```ts
  // AssaltanteController
  setTuning(t: EnemyTuning): void;         // ignorado enquanto em modo chefe (bossMaxHp !== null); NEUTRAL_TUNING por padrão
  // assaltanteRules
  export function choosePatternRule(bb: Blackboard, prng: Prng, lungeWeightMult?: number): Rule; // omitido ⇒ 1 e idêntico ao atual
  // TelemetryStackOptions
  enemies?: { wisdom?: { source: 'profile' } | { fixed: number }; archer?: { chance: number } };
  // RunDirectorOptions
  wisdom?: () => number;                   // chamado uma vez por início de encontro não-chefe; guarda W e o repassa ao controlador
  ```
  Regras: a pausa de padrão usa `tuning.patternPauseMs` no lugar de `ELITE.patternPauseMs`; `chaseSpeed = ASSALTANTE_CHASE_SPEED * advanceMult * tuning.chaseSpeedMult`; ao iniciar `LUNGE`/`LONG_LUNGE` o cooldown é `scale === 1 ? LUNGE.cooldownMs : max(3000, LUNGE.cooldownMs*scale)` (idem `LONG_LUNGE`). O peso do `lunge` no sorteio é multiplicado por `lungeWeightMult` só dentro da soma e da rolagem.

- [ ] **Step 1: Write the failing tests** (`wisdom.integration.test.ts`, usando `createTelemetryStack` com agente simples — `scriptedBot` de `src/telemetry/testing` ou um laço mínimo com semente 4242): (a) **regressão bit a bit:** duas execuções de 3 runs com a mesma semente, uma sem `enemies` e outra com `enemies: { wisdom: { fixed: 0 } }`, produzem arrays de eventos iguais (comparar JSON) — e também iguais ao log gerado por um segundo stack sem a opção; (b) com `fixed: 1` e um jogador parado perto, o número de `enemy.attack_start` em 60 s simulados é maior que com `fixed: 0`; (c) com `fixed: 1` e jogador que fica a > 150 px, o `chaseSpeed` observado (posição do inimigo por segundo) é maior que com `fixed: 0` e nunca > 1,25× 150; (d) `choosePatternRule` sem o 3º argumento produz a mesma sequência de escolhas que antes (mesma PRNG, 200 sorteios); (e) na sala do chefe (`configureBoss`), `setTuning` não altera `chaseSpeed`; (f) telegrafia (`telegraph.progress` por tempo) idêntica entre `fixed: 0` e `fixed: 1` para o mesmo padrão.
- [ ] **Step 2: Run** `npx vitest run src/enemy/wisdom.integration.test.ts` ⇒ FAIL.
- [ ] **Step 3: Implement** o controlador e as regras conforme as regras acima; `Encounter` ganha `readonly kiting = new KitingDetector()` e, no fim de `step`, `this.kiting.step(stepMs, distance)` + `assaltante.setKitingLevel(this.kiting.level)` somente quando `this.boss === null` e a opção estiver ativa (novo campo `Encounter.enemyTuningEnabled = false`, ligado pela pilha); o controlador recalcula `tuningFor(W, k)` ao receber `W` ou `k`; `RunDirector` chama `opts.wisdom()` em `beginRun` (antes do primeiro encontro) e em `endEncounter` quando o próximo encontro não é o chefe; a pilha monta `wisdom: () => computeWisdom(opts.accumulator)` ou `() => fixed`.
- [ ] **Step 4: Verify** `npx vitest run` completo, `tsc`, `build`; `git diff --stat` não toca os caminhos imutáveis; os testes da V0/V0.1/V0.2 passam sem edição.
- [ ] **Step 5: Commit**
  ```bash
  git add src/combat/assaltanteController.ts src/ai/rules/assaltanteRules.ts src/combat/encounter.ts src/game/runDirector.ts src/telemetry/stack.ts src/enemy/wisdom.integration.test.ts
  git commit -m "feat: opt-in enemy tuning driven by wisdom and kiting"
  ```

---

### Task 4: Calibração dos 20% (`tools/calibrate-sabedoria.ts`)

**Files:** Create `src/experiments/sabedoria/calibrate.ts`, `src/experiments/sabedoria/calibrate.test.ts`, `tools/calibrate-sabedoria.ts`; Modify `package.json` (script `"calibrate:sabedoria": "vite-node tools/calibrate-sabedoria.ts"`); possivelmente `src/enemy/pressure.ts` (`PRESSURE_CONFIG`)

**Interfaces:**
- Consumes: `playAgent`-equivalente: o novo módulo monta o próprio laço com `createTelemetryStack({ enemies: { wisdom: { fixed } } })`, `observe`, `AgentPolicy`, `Humanizer`, `applyIntent`, `AGENT_STYLES`, `STYLE_IDS`, `mixSeed` (exports de `src/experiments/v0/*`, **sem editá-los**).
- Produces:
  ```ts
  export interface PressureReport { styleId: StyleId; w: number; attacksPerMin: number; hpLostPerMin: number; survivedMs: number }
  export function measurePressure(opts: { seed: number; runsPerStyle: number; w: number; styles?: readonly StyleId[] }): PressureReport[];
  export function pressureRatios(w0: PressureReport[], w1: PressureReport[]): { styleId: StyleId; attacks: number; damage: number }[];
  ```
  Critério de aceitação (spec §5): mediana, entre estilos, de `attacks` (W=1 / W=0) em [1,15; 1,25]; e para o estilo de maior `survivedMs` em W=0, `damage` ≤ 1,30.

- [ ] **Step 1: Write the failing tests** — `pressureRatios` com relatórios sintéticos escritos à mão; `measurePressure` determinístico (mesma semente 4242 ⇒ resultado igual) com `runsPerStyle: 2` e dois estilos; contagem de `enemy.attack_start` por minuto simulado correta numa entrada de log sintética.
- [ ] **Step 2: Run** os testes ⇒ FAIL.
- [ ] **Step 3: Implement** o módulo e o CLI (`--seed` padrão 4242, `--runs` padrão 10, imprime tabela por estilo e o veredito do critério; recusa as sementes 20261019/20261105/20261110).
- [ ] **Step 4: Calibrar:** rodar `npm run calibrate:sabedoria` e ajustar **só** `PRESSURE_CONFIG` até o critério passar; registrar no commit a tabela final em `src/experiments/sabedoria/CALIBRACAO.md` (valores, semente, comando). Se não for possível sem violar os tetos, parar e relatar.
- [ ] **Step 5: Verify** `vitest`, `tsc`, `build`; nenhum arquivo imutável tocado.
- [ ] **Step 6: Commit**
  ```bash
  git add src/experiments/sabedoria/calibrate.ts src/experiments/sabedoria/calibrate.test.ts src/experiments/sabedoria/CALIBRACAO.md tools/calibrate-sabedoria.ts package.json src/enemy/pressure.ts
  git commit -m "feat: calibrate enemy pressure to about 20 percent more attacks"
  ```

---

### Task 5: Ativação no jogo, evento, HUD e versão 0.0.8

**Files:** Modify `src/scenes/session/sessionController.ts` (ou onde `createTelemetryStack` é montado para o jogo; achar com `grep -rn "createTelemetryStack" src/scenes`), `src/telemetry/schema.ts` (`GAME_VERSION` '0.0.8', `CONFIG_VERSION`), `src/core/events.ts` (evento `encounter.enemy_wisdom`), `src/telemetry/telemetryRecorder.ts` (lista de eventos com `ctx`/guards), `src/game/runDirector.ts` (emite o evento), a HUD de jogo (achar o indicador existente com `grep -rni "indicator" src/scenes`), testes com literais `'0.0.7'` (`src/boss/habitEvidence.test.ts`, `src/experiments/v02/report.test.ts`, `src/scenes/session/sessionController.test.ts`, `docs/supabase-setup.md` exemplo SQL); Create `src/enemy/wisdomEvent.test.ts`

**Interfaces:**
- Produces: evento `encounter.enemy_wisdom { w: number; tier: WisdomTierId; enemy_type: 'assaltante' | 'arqueiro'; enc_idx: number }` emitido no início de cada encontro quando `enemies.wisdom` está ligada; `W` exato (float).

- [ ] **Step 1: Write the failing tests** — o evento é emitido uma vez por encontro, com `enc_idx` correto, `tier` coerente com `wisdomTier(w)`, e **não** é emitido sem a opção; `replay`/reconstrução de perfil de um log com o evento não muda o perfil (evento ignorado); a linha da HUD mostra "Inimigo: Incompetente" com perfil vazio e muda para outro degrau com `W` maior (teste do view-model de texto, sem Phaser); `GAME_VERSION === '0.0.8'`.
- [ ] **Step 2: Run** ⇒ FAIL.
- [ ] **Step 3: Implement.** O jogo (SessionController) liga `enemies: { wisdom: { source: 'profile' } }`; agentes e V0 não. Atualizar `CONFIG_VERSION` para incluir `WISDOM_TIERS`/`PRESSURE_CONFIG` (campo novo em `session.start` `windows_ms` ou `config`, seguindo o padrão atual; `SCHEMA_VERSION` só sobe se os guards de evento forem estritos). Atualizar os literais `'0.0.7'` dos testes.
- [ ] **Step 4: Verify** suíte completa, `tsc`, `build`. Anotar no relatório a consequência aceita: perfil/evidência de sessões 0.0.7 deixam de contar.
- [ ] **Step 5: Commit**
  ```bash
  git add src/scenes src/telemetry/schema.ts src/core/events.ts src/telemetry/telemetryRecorder.ts src/game/runDirector.ts src/enemy/wisdomEvent.test.ts src/boss/habitEvidence.test.ts src/experiments/v02/report.test.ts docs/supabase-setup.md
  git commit -m "feat: show enemy wisdom in game and bump to 0.0.8"
  ```
  (Usar caminhos explícitos de arquivos realmente alterados; `src/scenes` aqui é só ilustrativo — listar cada arquivo. `src/experiments/v02/report.test.ts` é um teste: a edição do literal é a única exceção permitida às pastas imutáveis, e só nessa linha.)

---

### Task 6: Projéteis inimigos e variante Arqueiro

**Files:** Modify `src/combat/projectile.ts`, `src/combat/assaltanteController.ts`, `src/combat/eliteDefs.ts` (ou novo `src/combat/archerDefs.ts`), `src/combat/movementDefs.ts` se necessário; Create `src/combat/archerBehavior.ts`, `src/combat/archerBehavior.test.ts`, ajuste em `src/combat/projectile.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // projectile.ts — aditivo; padrões = constantes PROJECTILE, comportamento do jogador idêntico
  export interface ProjectileLaunch { origin: Vec2; dir: Vec2; actionId: string; speed?: number; damage?: number; range?: number; radius?: number }
  step(stepMs: number, target: AABB): { hits: number[]; expired: number[]; hitDamage: Map<number, number | undefined> };
  // archerDefs
  export const ARCHER: { maxHp: 80; preferredMin: 220; preferredMax: 320; retreatBelow: 100; strafeSpeed: 60; retreatSpeed: 150; telegraphMs: 600; shotSpeed: 300; shotDamage: 12; shotRange: 400; cooldownMs: 1800; dodgeWindowMinMs: 350; dodgeWindowMaxMs: 800; wisdomCooldownMin: 0.75 };
  // AssaltanteController
  readonly variant: 'assaltante' | 'arqueiro';
  configureArcher(opts: { wisdom: number }): void;   // como configureBoss: respawn com ARCHER.maxHp; variante 'arqueiro'
  clearArcher(): void;
  takeShot(): { origin: Vec2; dir: Vec2; speed: number; damage: number; range: number; windowMs: number } | null; // consumido pela Encounter, como takeLaunch do jogador
  get shotTelegraph(): { progress: number; origin: Vec2; direction: Vec2 } | null;
  ```
  Comportamento do Arqueiro (em `archerBehavior.ts`, função pura de decisão + estado mínimo): fora de [220,320] ajusta a distância à velocidade 150; dentro, desloca-se lateralmente a 60; a < 100 px recua a 150; encurralado (sem progresso) fica parado e atira na próxima recarga; atira quando recarga ≤ 0 e distância ≤ 400: estado `'attacking'` por 600 ms (telegrafia, `attackHitbox()` = `null`, `strikeLanding()` = false), emite `enemy.attack_start {kind:'shot'}` e **abre** a janela `dodge` (`opp.open('dodge','arqueiro.shot', clamp(tempo de voo, 350, 800))`) no disparo; depois `'recovering'` curto **sem** janela `punish`. Sabedoria `W` alto: mira à frente do deslocamento do jogador (velocidade medida × tempo de voo) e `cooldown = 1800·(1 − 0,25·W)`; `W` baixo mira onde o jogador está. `msUntilThreatens` devolve `null`. `telegraph` (corpo a corpo) é `null` para o Arqueiro.

- [ ] **Step 1: Write the failing tests** — `ProjectileSystem`: lançamento sem os campos novos tem trajetória e dano idênticos ao atual (testes existentes continuam passando); com `speed: 300` o projétil percorre 3 px/10 ms; `hitDamage` devolve o dano do disparo. `archerBehavior`: dado jogador a 150 px recua; a 270 px fica e se desloca lateralmente; a 500 px aproxima; encurralado em canto atira na próxima recarga; jogador na mesma posição (distância 0) não gera `NaN`; `W=1` reduz a recarga em 25% e mira à frente; `W=0` mira na posição atual; telegrafia dura 600 ms antes de `takeShot()`; a janela `dodge` tem entre 350 e 800 ms; `takeShot()` devolve `null` fora do disparo e só uma vez por disparo; nenhum `punish` aberto; velocidade do projétil (300) < `PROJECTILE.speed` (500) e < velocidade do dash.
- [ ] **Step 2: Run** ⇒ FAIL.
- [ ] **Step 3: Implement** conforme as interfaces; `configureArcher`/`clearArcher` espelham `configureBoss`/`clearBoss`; `respawn()` mantém a variante até `clearArcher`.
- [ ] **Step 4: Verify** suíte completa (testes do `ProjectileSystem` do jogador intactos), `tsc`, `build`.
- [ ] **Step 5: Commit**
  ```bash
  git add src/combat/projectile.ts src/combat/projectile.test.ts src/combat/archerBehavior.ts src/combat/archerBehavior.test.ts src/combat/archerDefs.ts src/combat/assaltanteController.ts
  git commit -m "feat: archer variant with its own projectile behavior"
  ```

---

### Task 7: Fluxo de acerto do tiro, telemetria e perfil limpo

**Files:** Modify `src/combat/encounter.ts`, `src/core/events.ts`, `src/telemetry/telemetryRecorder.ts`, `src/debug/analysis/{eventGuards,windowAccumulator,metricsTypes}.ts`, `src/scenes/view/worldView.ts` (desenha projéteis inimigos e a linha de mira); Create `src/combat/archerEncounter.test.ts`

**Interfaces:**
- Produces: `Encounter.enemyProjectiles = new ProjectileSystem()`; `export type EnemyAttackKind = AttackKind | 'shot'` (em `src/core/events.ts`; `enemy.attack_start` passa a `{ kind: EnemyAttackKind; hit?: 1 | 2 }`); evento `eprojectile.expire { id }` (logado); `Encounter.respawnEnemy(position, reason, variant?: 'assaltante' | 'arqueiro', wisdom?: number)`.
- Fluxo: em `step`, `takeShot()` do controlador gera um projétil inimigo; cada passo varre `enemyProjectiles.step(stepMs, player.hurtbox())`; em cada acerto: se `!defenseRecordedThisAttack && player.isInvulnerable` ⇒ crédito de esquiva (`recordDefense('dodge')`, `player.defense{label:'dodge'}`, mesmo caminho do perfeito); senão se `isBlocking` e não esquivou ⇒ `absorbBlockHit()` + `recordDefenseOnce('block')` e dano reduzido pelo bloqueio já existente; senão `enterStagger`, `player.hit_unmitigated`, `takeDamage(damage do disparo)`, `player.hurt`, marca `defenseRecordedThisAttack`. Sem *parry*. Projétil que expira sem acertar ⇒ `eprojectile.expire`, e a janela `dodge` expira pelo fluxo atual (registra `retreat`). Nada de interação projétil × projétil/espada. Em encontro de Arqueiro **não** chamar `profile.record('distance'…)`, `profile.record('patience'…)` nem abrir/registrar `punish`. `shot` é ignorado na entropia por tipo (`N_ATTACK_KINDS` continua 4; `byKind` guarda `shot` à parte).

- [ ] **Step 1: Write the failing tests** (`archerEncounter.test.ts`, semente 4242): tiro que acerta com o jogador em dash ⇒ `player.defense{dodge}` e nenhum `player.hurt`; com guarda levantada ⇒ `defense{block}` e dano reduzido; sem defesa ⇒ `player.hurt` com `dmg` 12; jogador que sai da linha ⇒ `eprojectile.expire` e `defense{retreat}` ao fechar a janela; um acerto só registra uma defesa; encontro de Arqueiro não altera `distance`, `patience` nem `punish` do perfil (comparar `profile.sampleSize` antes/depois de 20 s) e o Assaltante continua alterando; `enemy.attack_start{kind:'shot'}` vem antes de `opp.open`; log antigo sem `shot` lê e agrega como antes; `windowAccumulator` não muda a entropia de ataques ao incluir um `shot`; `respawnEnemy` sem variante equivale ao atual.
- [ ] **Step 2: Run** ⇒ FAIL.
- [ ] **Step 3: Implement** o fluxo acima em `Encounter.step` (antes de `opportunities.step`, depois do ataque corpo a corpo), os tipos/eventos e a atualização dos guards/agregador; `worldView` desenha círculos para `enemyProjectiles.active` em cor diferente do arco do jogador e a linha de mira de `shotTelegraph`.
- [ ] **Step 4: Verify** suíte completa, `tsc`, `build`; verificar visualmente com `npm run dev` + `?` ao menos que o jogo abre sem erro (não há teste visual).
- [ ] **Step 5: Commit**
  ```bash
  git add src/combat/encounter.ts src/combat/archerEncounter.test.ts src/core/events.ts src/telemetry/telemetryRecorder.ts src/debug/analysis/eventGuards.ts src/debug/analysis/windowAccumulator.ts src/debug/analysis/metricsTypes.ts src/scenes/view/worldView.ts
  git commit -m "feat: archer shots resolve through the dodge and block flow"
  ```

---

### Task 8: Mistura de encontros e ativação do Arqueiro

**Files:** Modify `src/game/runDirector.ts`, `src/telemetry/stack.ts`, `src/scenes/session/sessionController.ts` (ou o ponto achado na Task 5); Create `src/game/archerSpawn.test.ts`

**Interfaces:**
- Consumes: `enemies.archer?: { chance: number }` (P3), `Encounter.respawnEnemy(..., variant, wisdom)`.
- Produces: no `RunDirector`, PRNG própria `createPrng((runSeed ^ 0xa4c4e2) >>> 0)` consumida **uma vez por encontro não-chefe a partir do segundo**; `draw < chance` ⇒ variante `'arqueiro'`; o primeiro encontro de cada run e a sala do chefe são sempre `'assaltante'`. O jogo liga `archer: { chance: 0.35 }`; agentes e V0 não. O evento `encounter.enemy_wisdom` (Task 5) já traz `enemy_type`.

- [ ] **Step 1: Write the failing tests** — com `chance: 1`, o 1º encontro é Assaltante, o 2º é Arqueiro, o chefe é Assaltante; com `chance: 0` nunca há Arqueiro e o log é idêntico ao sem a opção; mesma semente ⇒ mesma sequência de tipos; a PRNG compartilhada do jogo não é consumida (log de posições de spawn idêntico entre `chance: 0` e `chance: 1`); em 1000 sorteios com `chance: 0,35` a fração fica em [0,30; 0,40]; `enemy_type` do evento bate com a variante.
- [ ] **Step 2: Run** ⇒ FAIL.
- [ ] **Step 3: Implement** e ligar no jogo.
- [ ] **Step 4: Verify** suíte completa, `tsc`, `build`; jogar 1 run no navegador (`npm run dev`) até aparecer um Arqueiro e registrar no relatório o que se viu (ou dizer que não foi possível verificar visualmente).
- [ ] **Step 5: Commit**
  ```bash
  git add src/game/runDirector.ts src/telemetry/stack.ts src/scenes/session/sessionController.ts src/game/archerSpawn.test.ts
  git commit -m "feat: archer encounters mixed into runs"
  ```

---

## Depois das tasks (controlador)

1. Revisão final da branch inteira com o modelo mais capaz; uma rodada de correção.
2. Rodar `npm run calibrate:sabedoria` e relatar ao autor o resultado do critério dos 20% (números) e o efeito da versão 0.0.8 sobre perfis antigos.
3. Playtest do autor (sensação de +20%, Arqueiro, linha "Inimigo: …"); ajustar `PRESSURE_CONFIG`/`ARCHER` conforme o feedback em commit à parte.
4. Sem merge nem push sem ordem do autor.
