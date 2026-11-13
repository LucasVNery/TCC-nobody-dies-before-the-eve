# HUD do jogador Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the raw monospace gameplay HUD with the epic HUD of spec §5.3: drawn health and stamina bars with a ghost bar, weapon and item icons, discreet progress markers, an enemy bar over the head, a wide boss bar with its name, and a restyled help panel. The development mode (Tab panel, F3, F2/F4/F6/F8/F9) stays as it is.

**Architecture:** Pure models (ghost bar, layout, stamina marks, progress dots, enemy-bar visibility) carry every number and get the tests; Phaser views only draw them. The HUD keeps its place in the UI camera (objects handed to `CameraRig.attach`); the enemy bar is a world object that follows the enemy. Nothing reads or writes game state beyond what `ArenaScene` already passes in.

**Tech Stack:** TypeScript 5.9 strict, Phaser 3.90, Vitest 2.

**Spec:** `docs/superpowers/specs/2026-11-11-rework-visual-epico-design.md` §5.3 (HUD), with §3 (art direction, function colours, "not only colour") and §4 (constraints).

## Global Constraints

- Edit only `src/scenes/`, `src/visual/`, `docs/`, plus the `VISUAL_VERSION` constant and its doc comment in `src/telemetry/schema.ts`. Never `src/combat/`, `src/boss/`, `src/enemy/`, `src/game/`, `src/ai/`, `src/opportunity/`, `src/predictor/`, `src/profile/`, `src/experiments/`, `src/cloud/` (read-only imports of constants such as `PLAYER_MAX_HP`, `STAMINA_MAX`, `BLOCK_HIT_COST` are fine).
- Development mode unchanged and behind the same gates: Tab panel, F3 hitboxes, F2/F4/F6/F8/F9, the hint and help lines for them (`helpLines`, `hintLine` keep their behaviour and tests).
- Nothing essential is hidden, only reduced (spec §5.3, Iacovides et al. 2015): HP, stamina, weapon, item, room/encounter progress and enemy wisdom stay visible.
- Function colours (§3): health red, healing green, stamina its own colour (gold-amber), blocking blue, gold = reward/boss; never only colour — exhaustion, denial and power also change shape or motion.
- Palette and type from the menu and pause: gold `0xf2c46d`, light gold `0xffe7a8`, dusk panels `0x1d2350`/`0x232a5e`, cream `#f6ead0`, serif `Georgia, "Times New Roman", serif` for titles and names; numbers may stay in a legible sans or monospace.
- Comfort option `flashes` off: no flashing — denial and power use the shake/outline only (see `src/visual/fx/options.ts`).
- The HUD never covers the boss bar with the help panel (old pending item).
- `npm test` must not run Phaser; pure modules get the tests.
- `VISUAL_VERSION` becomes `'v2-epico-e4-hud'` (what the player sees changed; the suffix says the HUD of §5.3 is in on top of stage 4).
- Code and comments in English; UI text in Portuguese. Commits without co-authorship, message approved by the author (the plan's commit messages count as approved); no push or merge.

## Review Focus

1. Health drops several times inside the ghost hold (a burst of hits, a bomb): the ghost must keep holding at the highest recent value and then fall once, never jump up. Pinned in Task 1 (`a second hit during the hold keeps the ghost and restarts the hold`).
2. Healing while the ghost is still above the new value: the bar rises at once and the ghost never sits below the bar. Pinned in Task 1 (`a heal lifts the bar and the ghost to the new value`).
3. The enemy changes between encounters (new enemy, full HP): its over-head bar must hide until the new enemy is hit, not carry the last enemy's 3 s window. Pinned in Task 1 (`a new enemy resets the visibility window`).
4. Room with many encounters or a boss room: progress markers must fit and the boss bar must not overlap the help panel or the notice line. Pinned in Task 1 (`layout keeps the help panel clear of the boss bar` and `dots fit for up to 8 encounters`).
5. Account change mid-run (dev keys appear/disappear): hint and help follow, as today. Pinned in Task 3 by keeping `setGates` and its existing tests.

---

### Task 1: HUD models (pure)

**Files:**
- Create: `src/visual/hud/ghostBar.ts`, `src/visual/hud/ghostBar.test.ts`
- Create: `src/visual/hud/hudLayout.ts`, `src/visual/hud/hudLayout.test.ts`
- Create: `src/visual/hud/enemyBarVisibility.ts`, `src/visual/hud/enemyBarVisibility.test.ts`

**Interfaces:**
- Produces: `GHOST_HOLD_MS = 400`, `GHOST_FALL_MS = 350`; `class GhostBar { constructor(initial: number); set(value: number, nowMs: number): void; value: number; ghost(nowMs: number): number }` — `value` follows at once; the ghost holds the highest value seen since the last fall started for `GHOST_HOLD_MS`, then falls linearly to `value` over `GHOST_FALL_MS`; a rise lifts both at once.
- Produces: `HUD_LAYOUT` (all in screen px at 1280×720): `health { x: 24, y: 22, w: 300, h: 16 }`, `stamina { x: 24, y: 46, w: 240, h: 10 }`, `loadout { x: 24, y: 652 }`, `progress { y: 18 }`, `wisdom { y: 44 }`, `bossBar { w: 640, h: 16, y: 676 }` with `bossName { y: 650 }`, `help { x: 860, y: 70, w: 396, maxBottom: 620 }`, `notice { y: 610 }`; `staminaMarks(max: number, costs: readonly number[]): number[]` (fractions 0..1 of the bar for each distinct cost, sorted; the game passes `STAMINA_MAX` and the values of `BLOCK_HIT_COST`, i.e. 15 and 35 of 150); `progressDots(enc: number, total: number): { filled: boolean; current: boolean }[]`; `dotsWidth(total: number): number` (dot 10 px, gap 8 px).
- Produces: `ENEMY_BAR_SHOW_MS = 3000`; `class EnemyBarVisibility { hit(nowMs: number, enemyKey: string): void; visible(nowMs: number, enemyKey: string): boolean }` — hidden until the first hit on that enemy; visible until 3 s after the last hit; a different `enemyKey` starts hidden.

- [ ] **Step 1: Write the failing tests:**
  - ghostBar: `follows a drop at once and holds the ghost for 400 ms`; `then falls linearly to the value in 350 ms`; `a second hit during the hold keeps the ghost and restarts the hold`; `a heal lifts the bar and the ghost to the new value`; `ghost is never below value`.
  - hudLayout: `staminaMarks(150, [15, 35, 35]) equals [0.1, 0.2333…]` (dedup, sorted; `toBeCloseTo`); `progressDots(2, 3) marks the first filled and the second current`; `dots fit for up to 8 encounters` (`dotsWidth(8) < 300`); `layout keeps the help panel clear of the boss bar` (`help.maxBottom < bossName.y - 12`) and `the notice sits above the boss name` (`notice.y < bossName.y - 20`).
  - enemyBarVisibility: `hidden until the first hit`; `visible for 3 s after the last hit, then hidden`; `a new enemy resets the visibility window`.
- [ ] **Step 2: Run** `npx vitest run src/visual/hud` — expected FAIL (modules missing).
- [ ] **Step 3: Implement** the three modules (no Phaser imports).
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat: modelos da HUD (barra fantasma, medidas, marcas de estamina e visibilidade da vida do inimigo)`.

### Task 2: HUD icons

**Files:**
- Create: `src/scenes/hud/hudIcons.ts`

**Interfaces:**
- Produces: `drawWeaponIcon(g: Phaser.GameObjects.Graphics, weaponId: string, x: number, y: number, size: number): void` for `sword_shield` (sword crossed over a round shield), `bow` (bow with string and an arrow), `heavy_weapon` (two-handed axe), unknown id → a plain diamond; `drawItemIcon(g, kind: ItemKind | null, x, y, size)` for `heal` (green flask), `power` (gold flame/star), `bomb` (dark sphere with a lit fuse), `null` → an empty socket ring. Gold outline `0xf2c46d` on every icon; filled shapes, readable at 36 px.

- [ ] **Step 1: Implement** the drawing functions (procedural Graphics, like `gildedFrame.ts`).
- [ ] **Step 2: Verify** `npx tsc --noEmit -p .` clean.
- [ ] **Step 3: Commit** `feat: ícones de arma e item desenhados para a HUD`.

### Task 3: Gameplay HUD

**Files:**
- Modify: `src/scenes/hud/gameplayHud.ts`, `src/scenes/hud/gameplayHud.test.ts`
- Modify: `src/scenes/ArenaScene.ts` (data passed to `hud.update`, comfort option)

**Interfaces:**
- Consumes: Task 1 models and layout; Task 2 icons; `drawGildedFrame`/`fillDiamond` (`src/scenes/view/gildedFrame.ts`).
- Produces: `GameplayHudData` gains `weaponId: string`, `nowMs: number`, `flashes: boolean` (the rest stays); `GameplayHud` keeps `objects`, `update`, `flashStamina`, `toggleHelp`, `setNotice`, `setGates`. Exported text helpers that the new HUD no longer uses (`staminaBar`, `statusLine`, `encounterLine`) may be removed with their tests; `helpLines`, `hintLine`, `HELP_LINES`, `TOOL_KEYS_HELP_LINES`, `DEBUG_KEYS_HELP_LINE`, `WEAPON_LABELS`, `ITEM_LABELS`, `bannerAlpha`, `bossBarFill`, `runTag`, `enemyWisdomLine` keep their behaviour and tests. `BOSS_BAR_WIDTH` becomes 640.

What the HUD shows (spec §5.3, values from `HUD_LAYOUT`):
- **Vida:** a bar with a thin gold frame at the top left, red fill `0xd23b3b`, the ghost as a lighter band `0xffb4a0` behind it (`GhostBar`), the numbers `HP 72/100` small inside or beside it.
- **Estamina:** a thinner amber bar `0xe8b04a` below, with fixed tick marks at the `staminaMarks` positions (15 and 35); at 0 it shows `EXAUSTO` and turns grey with a striped fill (shape, not only colour); `flashStamina()` makes it shake ±3 px for 300 ms and, with flashes on, pulse red; with flashes off only the shake.
- **Arma e item:** bottom left, a 44 px gilded socket with the weapon icon and its name in small serif below, and a 36 px socket with the item icon and the key letter `F` in a small gold chip; a weapon change turns the weapon icon once (a 180 ms half-spin, `scaleX` 1→0→1); `powerActive` draws a pulsing gold contour around the item socket (steady thicker contour with flashes off).
- **Progresso:** top centre, `progressDots` as small diamonds (filled gold, current with a ring, pending as outlines), with the text `SALA {room}` small serif beside them; the wisdom line (`enemyWisdomLine`) in small cream text below; the run tag stays small at the top right. In the boss room the dots give way to the boss name band (below).
- **Chefe:** wide bar at the bottom centre (`bossBar`), dark-red fill `0xb3261e`, its own `GhostBar`, thin gold frame, the name `GUARDIÃO DA ARENA` in serif capitals with letter spacing at `bossName.y`, a small `{hp}/{max}` at the right end. The old top boss bar is removed.
- **Faixa da sala do chefe:** the existing banner (same `bannerAlpha` timing) restyled as a moment band: serif gold `SALA DO CHEFE`, a soft horizontal line of light behind it (§3).
- **Ajuda (H):** the same `helpLines` text on a gilded panel at `help`, never below `help.maxBottom`; the hint line restyled in small cream serif at the bottom left above the loadout.
- **Aviso:** `setNotice` text at `notice.y` on a dusk plate (like the menu notice), hidden when empty.

- [ ] **Step 1: Update the tests first** in `gameplayHud.test.ts`: remove the tests of the removed helpers; keep `HELP_LINES`, `helpLines`, `hintLine`, `bannerAlpha`, `runTag`, `enemyWisdomLine` tests; `bossBarFill` scales to the new width 640; add `bossName is GUARDIÃO DA ARENA` (exported `BOSS_NAME`).
- [ ] **Step 2: Run** `npx vitest run src/scenes/hud` — expected FAIL on the changed width / new export.
- [ ] **Step 3: Rewrite** `GameplayHud` as described; in `ArenaScene.update` pass `weaponId: player.equippedWeaponId`, `nowMs: performance.now()`, `flashes: this.flashes`.
- [ ] **Step 4: Run** `npx tsc --noEmit -p .` and `npx vitest run` — all pass.
- [ ] **Step 5: Verify in the browser** (`npm run dev`, `http://localhost:5173/?cloud=fake&admin=1&boss=demo`, 1280×720; Entrar / Criar conta → Jogar → "Aceito e quero jogar"): take damage (ghost holds then falls), sprint to empty stamina (EXAUSTO), try a guard with no stamina (shake), switch weapons 1/2/3 (spin), pick an item, press H (help clear of the boss bar), F4 to the boss room (banner, boss bar with name), Esc pause still over the HUD. No console errors.
- [ ] **Step 6: Commit** `feat: HUD épica do jogador com barras desenhadas, ícones e barra do chefe`.

### Task 4: Enemy bar over the head

**Files:**
- Create: `src/scenes/view/enemyHealthView.ts`
- Modify: `src/scenes/view/worldView.ts` (or `ArenaScene.ts`, wherever the enemy sprite and `enemy.hurt` events are handled)

**Interfaces:**
- Consumes: `EnemyBarVisibility`, `GhostBar` (Task 1).
- Produces: `EnemyHealthView` — a world-space Graphics (created before `CameraRig.attach`, not in the UI list) drawn 14 px above the enemy sprite's head, 48×5 px, red fill with ghost and a thin dark frame, depth just above the enemy sprite; `hit(nowMs)` on every `enemy.hurt` of a non-boss enemy; `update(nowMs, enemy)` each frame. The enemy key is the encounter identity the scene already has (`run/room/enc` indices); the boss uses the bottom bar instead and never shows this one.

- [ ] **Step 1: Implement** the view and wire it (hit on `enemy.hurt`, hidden in the boss room).
- [ ] **Step 2: Run** `npx tsc --noEmit -p .` and `npx vitest run` — all pass.
- [ ] **Step 3: Verify in the browser:** hit an enemy → bar appears over its head, disappears 3 s after the last hit; next encounter starts hidden; boss room shows only the bottom bar.
- [ ] **Step 4: Commit** `feat: barra de vida sobre a cabeça do inimigo comum`.

### Task 5: Version and notes

**Files:**
- Modify: `src/telemetry/schema.ts` (`VISUAL_VERSION = 'v2-epico-e4-hud'` and its doc comment), `docs/superpowers/specs/2026-11-11-rework-visual-epico-design.md` (§5.3: a short "Escolhas do construtor (HUD)" list: boss name, colours, icon technique, version string)

- [ ] **Step 1:** Make the edits; run `npx vitest run src/telemetry` — pass.
- [ ] **Step 2: Commit** `docs: versão visual da HUD e escolhas do construtor`.
