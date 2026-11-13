# Menu épico Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the main menu (and its sub-screens) the same epic, luminous look as the loading curtain: dusk sky, the arena far away, a serif title and gilded items. Content, options and behaviour stay as they are.

**Architecture:** The sky, mountains, halo and embers now drawn inside `LoadingScene` move to a shared Phaser view (`EpicBackdrop`), with the ember motion as a pure, tested module. `MenuScene` draws that backdrop plus a far-away arena silhouette, and restyles its existing objects (title, buttons, status lines, sub-screens) from a pure layout/theme module. The game opens behind the curtain (boot kind) instead of on a bare menu.

**Tech Stack:** TypeScript 5.9 strict, Phaser 3.90, Vitest 2.

**Spec:** `docs/superpowers/specs/2026-11-11-rework-visual-epico-design.md` (§3 art direction, §5.4 "Carregamento" and "Menu", §5.8). Read with it: the pause added on 2026-11-12 (commit 733c9b9) by the author's decision, which this plan records in the spec (Task 5).

## Global Constraints

- Only the presentation layer changes: edit only `src/scenes/`, `src/visual/`, `docs/`. Never `src/combat/`, `src/boss/`, `src/enemy/`, `src/game/`, `src/ai/`, `src/opportunity/`, `src/predictor/`, `src/profile/`, `src/experiments/`, `src/telemetry/`, `src/cloud/`.
- Menu content is unchanged: the items and their labels come from `buildMenuItems` / `MENU_ITEMS` as today; keys (↑/↓, Enter, Esc, ←/→ in Opções), mouse hover/click, the Clerk keyboard hand-off and the DOM account panels behave as today.
- Palette (from `LoadingScene`): sky `0x18204a` → `0x3a3f7a` → horizon `0xe6a35c`; gold `0xf2c46d`; light gold `0xffe7a8`; cream text `#f6ead0`. No black background (§3: `#1a1a1a` goes away).
- Fonts: serif stack `Georgia, "Times New Roman", serif` for titles and items; no font download (needs the author's authorization). Numbers and the history text may stay monospace.
- UI text in Portuguese; code and comments in English.
- `npm test` must not depend on Phaser for the new pure modules (`embers.ts`, `menuLayout.ts`, `loaderModel.ts`).
- Commits without Claude co-authorship; messages approved by the author; no push or merge.

## Review Focus

1. Signed-in cloud menu has 6 items (Jogar, Como jogar, Opções, Análise, Sair (e-mail), Apagar meus dados): all buttons must fit between the status line and the notice line without overlap. Pinned in Task 2 (`fits every item count the menu can show`).
2. A long e-mail in "Sair (…)" or a long status line ("nuvem simulada · jogador@… · termo pendente") must not overflow the button or the screen. Pinned in Task 2 (`labelFontSize shrinks long labels`).
3. The DOM panels (consent, import, delete) and Clerk's window open over the new backdrop: the backdrop must not take pointer input from them (no interactive objects outside the buttons). Checked in Task 3's browser step.
4. Coming back from the arena, the menu must not flash its bare state before the curtain drops: the curtain is released only at the end of `create()` (already so). Checked in Task 4's browser step.
5. Opening the game straight into a slow Clerk load: the boot curtain must still drop (released by the menu's `create()`, not by the account), and the spinner then shows "carregando conta…". Pinned in Task 4 (`boot cover is opaque at once and releases after the minimum`).

---

### Task 1: Shared epic backdrop

**Files:**
- Create: `src/visual/backdrop/embers.ts`
- Test: `src/visual/backdrop/embers.test.ts`
- Create: `src/scenes/view/epicBackdrop.ts`
- Modify: `src/scenes/LoadingScene.ts` (use the backdrop; keep sword, rings, title, line and bar)

**Interfaces:**
- Produces: `interface Ember { x: number; y: number; speed: number; sway: number; phase: number; size: number }`; `spawnEmber(rand: () => number, width: number, height: number, anywhere: boolean): Ember`; `stepEmbers(embers: Ember[], dtMs: number, rand: () => number, width: number, height: number): void` (moves up by `speed * dt / 1000`, respawns below the bottom edge once `y < -10`); `emberAlpha(e: Ember, height: number): number` (0..1, fades near the bottom and near the top).
- Produces: `class EpicBackdrop { constructor(scene: Phaser.Scene, opts?: { halo?: { x: number; y: number }; farArena?: boolean }); readonly objects: Phaser.GameObjects.GameObject[]; update(nowMs: number, deltaMs: number): void; setVisible(on: boolean): void }`. Draws sky gradient + mountains once, and per frame the halo (when `halo` given), light rays and embers. `farArena` is drawn in Task 3.

- [ ] **Step 1: Write the failing tests** in `embers.test.ts`:
  - `spawnEmber anywhere places it inside the screen, otherwise just below it`: with `rand = () => 0.5`, `anywhere` → `y` in `[0, 720]`; not anywhere → `y >= 720`.
  - `stepEmbers moves up by speed and respawns below once off the top`: an ember `{ y: 100, speed: 50 }` after `stepEmbers(…, 1000, …)` has `y === 50`; one at `y: -5, speed: 50` after 1000 ms ends with `y >= 720`.
  - `emberAlpha is 0 at the very bottom and top, 1 in the middle`: `y = 720` → 0, `y = 0` → 0, `y = 360` → 1.
- [ ] **Step 2: Run** `npx vitest run src/visual/backdrop` — expected FAIL (module missing).
- [ ] **Step 3: Implement `embers.ts`** (fade: `min(1, (height - y) / 120) * min(1, y / 160)`, clamped to 0..1).
- [ ] **Step 4: Run** `npx vitest run src/visual/backdrop` — expected PASS.
- [ ] **Step 5: Implement `EpicBackdrop`** by moving the sky, mountains, halo, rays and embers code out of `LoadingScene` (same colours and numbers), with `Math.random` as `rand`. `LoadingScene` creates `new EpicBackdrop(this, { halo: { x: 640, y: 300 } })`, puts `backdrop.objects` first in its container and calls `backdrop.update` from its `update`.
- [ ] **Step 6: Verify** `npx tsc --noEmit -p .` clean and `npx vitest run` all pass; open the game (`?cloud=fake&admin=1`), click Jogar: the curtain looks as before.
- [ ] **Step 7: Commit** `refactor: fundo épico compartilhado (céu, montanhas, auréola e brasas)`.

### Task 2: Menu layout and theme (pure)

**Files:**
- Create: `src/scenes/menu/menuLayout.ts`
- Test: `src/scenes/menu/menuLayout.test.ts`

**Interfaces:**
- Produces: `MENU_LAYOUT = { titleY: 128, subtitleY: 184, statusY: 222, firstButtonY: 284, buttonW: 440, buttonH: 46, gap: 14, noticeY: 650, hintY: 690 } as const`; `menuButtonYs(count: number): number[]` (centres from `firstButtonY`, step `buttonH + gap`); `labelFontSize(label: string): number` (24 up to 22 characters, then shrinking by 1 per extra 2 characters, never below 16); `MENU_THEME` with `idle: 0x1d2350`, `selected: 0x2f3570`, `disabled: 0x161a36`, `border: 0x8a7448`, `borderSelected: 0xf2c46d`, `text: '#f6ead0'`, `textSelected: '#ffe7a8'`, `textDisabled: '#7d7aa0'`.

- [ ] **Step 1: Write the failing tests:**
  - `fits every item count the menu can show`: for `n` in 1..6 (6 is the most `buildMenuItems` returns), the last centre `+ buttonH / 2` is `< MENU_LAYOUT.noticeY - 12`, and the first centre `- buttonH / 2` is `> MENU_LAYOUT.statusY + 16`.
  - `spaces the buttons evenly`: `menuButtonYs(3)` equals `[284, 344, 404]`.
  - `labelFontSize shrinks long labels`: `labelFontSize('Jogar') === 24`; `labelFontSize('Sair (jogador@simulado.invalid)') < 24`; for any label up to 60 characters it is `>= 16`.
- [ ] **Step 2: Run** `npx vitest run src/scenes/menu/menuLayout` — expected FAIL.
- [ ] **Step 3: Implement** `menuLayout.ts`.
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat: medidas e cores do menu épico`.

### Task 3: Menu presentation

**Files:**
- Modify: `src/scenes/MenuScene.ts` (`create`, `buildButtons`, `select`, `showScreen`, `renderOptions`)
- Modify: `src/scenes/view/epicBackdrop.ts` (`farArena`)

**Interfaces:**
- Consumes: `EpicBackdrop` (Task 1); `MENU_LAYOUT`, `MENU_THEME`, `menuButtonYs`, `labelFontSize` (Task 2); `RuneSpinner` (exists).

- [ ] **Step 1: Far arena.** In `EpicBackdrop`, `farArena: true` draws, on the horizon at about `y = 560`, a small isometric platform (a flattened diamond about 360 × 70 px in light stone `0xd9cdb4` with a darker rim `0x9c8f78`), 6 to 8 thin pillars along its back edge (some shorter, as ruins), and two braziers with a warm glow (soft circles in `0xffb347`, flickering by `sin(now)`). No interactive objects.
- [ ] **Step 2: Menu backdrop and title.** `MenuScene.create` builds `new EpicBackdrop(this, { halo: { x: 640, y: 150 }, farArena: true })` first (under everything) and calls its `update` from `MenuScene.update`. Title `ARENA ADAPTATIVA` (serif, 52 px, light gold, letter spacing 10, gold glow shadow) at `titleY`; under it a gold rule with a diamond in the middle; subtitle `protótipo ${GAME_VERSION}` (serif italic, 16 px, cream) at `subtitleY`; status line at `statusY` (serif 16 px, `#cfe3ff`); notice at `noticeY`; hint `↑ ↓ e Enter, ou o mouse` at `hintY`.
- [ ] **Step 3: Gilded buttons.** `buildButtons` uses `menuButtonYs(items.length)`, `MENU_THEME` and `labelFontSize`. Selected: fill `selected`, 2 px `borderSelected` stroke, label in `textSelected` framed as `◆  label  ◆` (as in the pause panel). Idle: fill `idle`, 1 px `border`. Disabled: fill `disabled`, no hand cursor, `textDisabled`. Hover and click behave as today.
- [ ] **Step 4: Sub-screens on a panel.** Como jogar, Opções and the Análise loading/error text are drawn on one gilded panel (the frame of `PauseOverlay`: gradient fill, double gold border, corner diamonds), sized to the screen with a 48 px margin; the main-screen objects hide as today. Opções keeps its rows; the selected row is marked with `◆` and light gold instead of `▶`. The back hint (`Esc: voltar`, or the Opções hint) sits under the panel in serif.
- [ ] **Step 5: Verify in the browser** (`npm run dev`, `?cloud=fake&admin=1`, viewport 1280×720): signed-out menu (5 items, two disabled), signed-in menu (6 items, long "Sair (…)" label inside its button), Como jogar, Opções (←/→ still change values), Análise, the consent panel opening over the backdrop and accepting (Review Focus 3), Jogar → curtain → arena → Esc → Voltar ao menu → curtain → menu. No console errors.
- [ ] **Step 6: Run** `npx tsc --noEmit -p .` and `npx vitest run` — all pass.
- [ ] **Step 7: Commit** `feat: menu com fundo épico, título em capitular e itens dourados`.

### Task 4: Boot curtain

**Files:**
- Modify: `src/visual/loader/loaderModel.ts`, `src/visual/loader/loaderModel.test.ts`
- Modify: `src/scenes/LoadingScene.ts`

**Interfaces:**
- Produces: `LoaderKind = 'boot' | 'enter' | 'leave'`; `LOADER_LINES.boot = ['Despertando o mundo', 'Reunindo as lendas', 'Abrindo os portões']`; `LoaderModel.cover(nowMs, kind, instant = false)` — `instant` makes it opaque at once (alpha 1, `covered` true) and still counts `MIN_VISIBLE_MS` from `nowMs`.

- [ ] **Step 1: Write the failing test** `boot cover is opaque at once and releases after the minimum`: `cover(0, 'boot', true)` → `alpha(0) === 1`, `covered(0) === true`; `release(10)` → `alpha(MIN_VISIBLE_MS - 1) === 1`, `active(MIN_VISIBLE_MS + FADE_OUT_MS) === false`. Extend the existing lines test to the `boot` kind.
- [ ] **Step 2: Run** `npx vitest run src/visual/loader` — expected FAIL.
- [ ] **Step 3: Implement** the `instant` flag and the `boot` lines.
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Wire it.** `LoadingScene.create` ends with `this.model.cover(performance.now(), 'boot', true)` (the game opens behind the curtain); `MenuScene.create` already calls `loadingCurtain(this).release()` at its end. Because `LoadingScene` is created after `MenuScene` on boot, the release that comes first must not be lost: `LoadingScene` keeps a `releasedEarly` flag set by `release()` before `create()`, and releases right after its boot cover when it is set.
- [ ] **Step 6: Verify in the browser:** reload the page → curtain with "Despertando o mundo…" → fades into the menu; with the network throttled the menu still appears and the status spinner shows "carregando conta…" (Review Focus 5).
- [ ] **Step 7: Commit** `feat: cortina de abertura do jogo`.

### Task 5: Spec update

**Files:**
- Modify: `docs/superpowers/specs/2026-11-11-rework-visual-epico-design.md` (§5.8 first paragraph; §5.4 "Carregamento")

- [ ] **Step 1:** In §5.8 replace "O jogo não tem pausa hoje e não ganha uma (seria tempo de reflexão no meio da luta, fora do escopo)." with "Pausa no Esc (decisão do autor, 2026-11-12): congela a simulação, abaixa a música e oferece Continuar ou Voltar ao menu; a run interrompida não é descartada nem esperada para envio." In §5.4 "Carregamento", add that the curtain also covers menu ↔ arena and the arena's own loading, and that in-menu waits show a turning rune ring.
- [ ] **Step 2: Commit** `docs: registra a pausa e a cortina de carregamento no design do rework`.
