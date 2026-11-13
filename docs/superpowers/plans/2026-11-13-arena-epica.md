# Arena épica (etapa 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every room gets an epic, luminous look of its own: a stone theme, new kinds of tiles, an irregular silhouette with ruins and braziers around the playable area, a dusk sky with a far golden landmark, and light mist below instead of a black void. The playable area and every rule stay as they are.

**Architecture:** Pure, seeded modules decide everything (theme, tile layout, silhouette mask, prop placement) from the floor seed that already exists (`floorSeed(runSeed, roomIdx)`); Phaser views only draw what they are given. The floor keeps its chunked renderer, now with empty cells and theme tints. Tiles are re-rendered light and neutral in Blender so a multiplicative tint can turn them into each stone. Props are drawn procedurally (isometric Graphics), so no new art pack is needed.

**Tech Stack:** TypeScript 5.9 strict, Phaser 3.90, Vitest 2, Blender 5.2 (`C:\Program Files\Blender Foundation\Blender 5.2\blender.exe`) for the tiles.

**Spec:** `docs/superpowers/specs/2026-11-11-rework-visual-epico-design.md` §5.6 (Arena), with §3 (art direction) and §4 (constraints).

## Global Constraints

- Edit only `src/scenes/`, `src/visual/`, `tools/blender/`, `public/assets/tiles/`, `docs/`, plus the single constant `VISUAL_VERSION` in `src/telemetry/schema.ts` (spec §4.1 exception, §9). Never `src/combat/`, `src/boss/`, `src/enemy/`, `src/game/`, `src/ai/`, `src/opportunity/`, `src/predictor/`, `src/profile/`, `src/experiments/`, `src/cloud/`.
- `ARENA_BOUNDS` (1600×1200) and every game rule stay. No prop, void cell or decoration may sit inside `ARENA_BOUNDS` (spec §5.6 "Regra de oclusão").
- Visual determinism: everything derives from `floorSeed(runSeed, roomIdx)` through `createFloorRng` (never the game PRNG, never `Math.random` for layout). Same seed, same arena (spec §4.5).
- Depth order (spec §4.6): floor, floor decoration, telegraphs, shadows, characters and projectiles, impact particles, HUD. Props sort with characters by `x + y` like every sprite; low props only on the screen-bottom side.
- Function colours unchanged (spec §3): no theme may use the telegraph orange/red/cyan or the blocking blue as its main colour.
- 60 fps at 1280×720 (spec §4.7): the floor stays chunk-rendered; props are redrawn only on room change, except the brazier flames and banners (one Graphics updated per frame).
- `npm test` must not run Blender or Phaser; pure modules get the tests.
- `VISUAL_VERSION` becomes `'v2-epico-e4'` (what the player sees changed).
- UI text in Portuguese; code and comments in English. Commits without co-authorship, message approved by the author; no push or merge.

## Review Focus

1. A room whose plan is the narrow "bridge": the player standing at any edge of `ARENA_BOUNDS` must still see floor under their feet and one ring of floor beyond it. Pinned in Task 4 (`keeps the playable area and one ring around it tiled, for every plan and 200 seeds`).
2. The boss room and room changes rebuild the floor, the props and the sky tint without leaking textures or Graphics (rooms 1→N in one run). Pinned in Task 7's browser step (play 3 rooms + boss, watch the console and the frame time in the dev panel).
3. A tall prop (pillar, arch, banner) on the screen-bottom side would hide the player at the edge. Pinned in Task 5 (`only low props on the front side`).
4. The pre-WebGL-restore path: the floor redraws after a context restore; props and the medallion must also come back. Pinned in Task 7 (medallion is a plain image, props a Graphics: both survive a restore by construction; the step checks the `FloorView` restore path still passes its existing test).
5. Mossy theme on a run with many rooms: moss tiles never appear inside the playable area more than the weight allows, and never on the edge ring (the edge ring is the boundary marker). Pinned in Task 3 (`edge ring is always floor_edge`).

---

### Task 1: Light stone tiles

**Files:**
- Modify: `tools/blender/render_floor_tiles.py` (palette, new tiles, medallion)
- Modify: `src/visual/floor/floorAssets.ts`, `src/visual/floor/floorAssets.test.ts`
- Create (rendered): `public/assets/tiles/floor/{floor_base,floor_a,floor_b,floor_worn,floor_edge,floor_cracked,floor_slab,floor_carved,floor_moss}.png`, `public/assets/tiles/floor/medallion.png`
- Modify: `public/assets/README.md` (how they were made)

**Interfaces:**
- Produces: `FLOOR_TILE_IDS = ['floor_base','floor_a','floor_b','floor_worn','floor_edge','floor_cracked','floor_slab','floor_carved','floor_moss']`; `MEDALLION_KEY = 'floor:medallion'`, `MEDALLION_URL = '/assets/tiles/floor/medallion.png'`, `MEDALLION_TEXTURE = { width: 640, height: 320 }` (a 5×5-cell diamond); `loadFloorTiles` also loads the medallion.

- [ ] **Step 1: Extend the format tests** in `floorAssets.test.ts`: the existing per-tile checks (128×64, transparent frame corners, opaque centre, lattice without leaks) run over all nine ids; new test `medallion is a 640x320 diamond with transparent corners and an opaque centre`; new test `the base tile is light stone` (mean luma of the opaque pixels of `floor_base.png` ≥ 150, so a multiplicative tint can produce every theme).
- [ ] **Step 2: Run** `npx vitest run src/visual/floor/floorAssets` — expected FAIL (new files missing, base tile too dark).
- [ ] **Step 3: Re-render.** In `render_floor_tiles.py`: palette becomes light, neutral, slightly warm (linear albedo: `MORTAR (0.42, 0.40, 0.37)`, `SLAB (0.80, 0.78, 0.74)`, `SLAB_SIDE (0.70, 0.68, 0.64)`, `WORN (0.74, 0.72, 0.68)`, `CRACK (0.45, 0.43, 0.40)`, `EDGE_SLAB (0.66, 0.64, 0.60)`, `EDGE_PANEL (0.60, 0.58, 0.55)`; docstring updated: light stone tinted per theme in the game). New tiles: `floor_cracked` (slab with 2–3 branching cracks, deeper than `floor_worn`), `floor_slab` (one slab across the whole cell, no inner seam — reads as a large flagstone), `floor_carved` (slab with an engraved rosette: a ring and 8 short radial grooves), `floor_moss` (slab whose joint strip and one corner carry moss patches in albedo `(0.30, 0.42, 0.20)`, so the tint of a theme still shows on the stone). Medallion: a separate 640×320 render of a 5×5-cell disc (radius 2.3 cells) of concentric rings and a 12-point star inlaid in gold (`(0.83, 0.62, 0.22)`, roughness 0.4), transparent outside the disc, same camera rules scaled ×5. Run: `"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --python tools/blender/render_floor_tiles.py -- --out public/assets/tiles/floor`.
- [ ] **Step 4: Register** the ids and the medallion in `floorAssets.ts`.
- [ ] **Step 5: Run** `npx vitest run src/visual/floor` — expected PASS.
- [ ] **Step 6: Commit** `feat: pisos de pedra clara para temas, quatro tiles novos e medalhão`.

### Task 2: Stone themes

**Files:**
- Create: `src/visual/arena/arenaTheme.ts`, `src/visual/arena/arenaTheme.test.ts`

**Interfaces:**
- Produces: `type ThemeId = 'limestone' | 'marble' | 'sandstone' | 'mossy'`; `interface ArenaTheme { id: ThemeId; floorTint: number; edgeTint: number; skirtFar: number; mistColor: number; lightColor: number; mossWeight: number }`; `ARENA_THEMES: Record<ThemeId, ArenaTheme>` with values: limestone (golden limestone) `floorTint 0xf3dfb0, edgeTint 0xd9b877, skirtFar 0x9a8a6c, mistColor 0xf6e7c8, lightColor 0xffc66b, mossWeight 0`; marble (light marble) `0xf4f1ea, 0xd2c9b8, 0x9c9a95, 0xeef0f5, 0xfff1cf, 0`; sandstone (warm) `0xefc08f, 0xd1945e, 0x9a6f4f, 0xf6dcc0, 0xffb35c, 0`; mossy (stone with moss) `0xd9dccb, 0xb8bda4, 0x7c8470, 0xe6eee0, 0xffd27a, 2`. `themeForSeed(seed: number): ArenaTheme` (one draw of `createFloorRng(floorSeed(seed, 0x7e3a))`, uniform over the four).

- [ ] **Step 1: Write the failing tests:** `the same seed always gives the same theme`; `all four themes come up over 400 seeds, none above 40%`; `no theme uses a function colour as its floor tint` (each `floorTint` channel-distance from `0xff9800` orange, `0xf44336` red, `0x00bcd4` cyan and `0x2196f3` blue is > 120); `only the mossy theme grows moss` (`mossWeight > 0` only for `mossy`).
- [ ] **Step 2: Run** `npx vitest run src/visual/arena/arenaTheme` — expected FAIL.
- [ ] **Step 3: Implement** `arenaTheme.ts`.
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat: quatro temas de pedra sorteados pela semente da sala`.

### Task 3: Arena floor composition

**Files:**
- Create: `src/visual/arena/composeArena.ts`, `src/visual/arena/composeArena.test.ts`
- Modify: `src/visual/floor/composeFloor.ts` (`FloorLayout.tiles` becomes `(string | null)[][]`; `null` = no floor)

**Interfaces:**
- Consumes: `composeFloorWithSkirt`, `createFloorRng`, `floorSeed` (exist); `ArenaTheme` (Task 2).
- Produces: `composeArenaFloor(seed: number, cols: number, rows: number, skirt: number, theme: ArenaTheme): FloorLayout & { medallion: { col: number; row: number } }`. Rules, in this order, all from one `createFloorRng(floorSeed(seed, 0xa7e4))`: (1) start from `composeFloorWithSkirt(seed, cols, rows, skirt, ARENA_TILESET)` where `ARENA_TILESET.interior` = `floor_base 6 repeatable`, `floor_a 2`, `floor_b 2`, `floor_slab 2`, `floor_worn 1`, `floor_cracked 1`, plus `floor_moss` with `theme.mossWeight` when > 0; (2) wear patches: 3–5 patches of radius 1–2 cells, inside the playable interior (not the edge ring), each cell turned `floor_worn` or `floor_cracked` with probability 0.5; (3) ornamental ring: cells whose distance to the playable centre (in cells, Euclidean) is within 0.5 of `min(cols, rows) * 0.32` become `floor_carved`; (4) the 5×5 cells around the centre are reserved for the medallion (stay `floor_slab`), and `medallion` is that centre cell. The playable edge ring stays `floor_edge` (the boundary line of §5.6).

- [ ] **Step 1: Write the failing tests:** `same seed and theme give the same floor`; `edge ring is always floor_edge` (every cell on the playable frame, 50 seeds × 4 themes); `moss only with the mossy theme`; `the ornamental ring is there and round` (count of `floor_carved` > 0 and every carved cell within the ring band); `medallion sits at the playable centre on a 5x5 of floor_slab`; `wear stays inside the playable interior`.
- [ ] **Step 2: Run** `npx vitest run src/visual/arena/composeArena` — expected FAIL.
- [ ] **Step 3: Widen** `FloorLayout.tiles` to `(string | null)[][]` (existing composers never produce `null`; existing tests unchanged) and **implement** `composeArenaFloor`.
- [ ] **Step 4: Run** `npx vitest run src/visual` — expected PASS (old floor tests included).
- [ ] **Step 5: Commit** `feat: composição da arena com desgaste, anel ornamental e medalhão`.

### Task 4: Silhouettes

**Files:**
- Create: `src/visual/arena/arenaPlan.ts`, `src/visual/arena/arenaPlan.test.ts`

**Interfaces:**
- Produces: `type PlanId = 'circle' | 'octagon' | 'courtyard' | 'bridge'`; `planForSeed(seed: number): PlanId` (uniform, `createFloorRng(floorSeed(seed, 0x91a0))`); `applyPlan(layout: FloorLayout, plan: PlanId, seed: number): FloorLayout` — sets skirt cells outside the shape to `null`. Shapes, with `p` = the playable rectangle and `s` = skirt width: circle = ellipse through the skirt's mid-depth (`s * 0.6` beyond each side of `p`); octagon = the skirt rectangle with corners cut at 45° by `s * 0.7`; courtyard = rectangle `s * 0.55` beyond `p`, with 2-cell notches every 6 cells along it (the colonnade bays); bridge = full skirt width left and right, only 2 cells beyond `p` above and below. Then a ragged edge: each boundary cell is dropped with probability 0.25, and 2–4 "fallen sections" (bites of 2–3 cells) are cut from the outer boundary.

- [ ] **Step 1: Write the failing tests:** `keeps the playable area and one ring around it tiled, for every plan and 200 seeds`; `each plan leaves some void outside` (some `null` in the skirt); `same seed, same silhouette`; `all four plans come up over 400 seeds`; `the bridge is wide sideways and short above and below` (tiled cells left/right of `p` > 3× those above/below).
- [ ] **Step 2: Run** `npx vitest run src/visual/arena/arenaPlan` — expected FAIL.
- [ ] **Step 3: Implement** `arenaPlan.ts`.
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat: quatro plantas de silhueta com borda quebrada`.

### Task 5: Props placement

**Files:**
- Create: `src/visual/arena/arenaProps.ts`, `src/visual/arena/arenaProps.test.ts`

**Interfaces:**
- Consumes: `FloorLayout` with `null` cells (Tasks 3–4); `GROUND_PROJECTION`, `ARENA_BOUNDS` (exist, read-only).
- Produces: `type PropKind = 'pillar' | 'pillar_broken' | 'arch' | 'wall_low' | 'brazier' | 'banner'`; `interface Prop { kind: PropKind; x: number; y: number; variant: number }` (world coordinates, the same space as `ARENA_BOUNDS`); `TALL_PROPS: ReadonlySet<PropKind> = {pillar, arch, banner}`; `placeProps(layout: FloorLayout, plan: PlanId, seed: number, bounds: AABB, cellSize: number): Prop[]`. Placement: props stand only on tiled skirt cells at least 1 cell outside `bounds`; pillars every 3–4 cells along the shape's inner skirt on the back sides (top and left of the screen); one arch centred on each back side (courtyard: arches between pillars); low walls and broken pillars fill the front sides (bottom and right of the screen); 4 braziers at the corners of `bounds` plus 2 more for the bridge ends; banners hang on 2 back pillars. "Front side" = cells whose `x + y` is greater than the `x + y` of the nearest point of `bounds` (the screen-bottom side in this projection).

- [ ] **Step 1: Write the failing tests:** `no prop inside ARENA_BOUNDS (200 seeds, all plans)`; `every prop stands on a tiled cell`; `only low props on the front side` (no `TALL_PROPS` kind there); `braziers mark the four corners`; `same seed, same props`.
- [ ] **Step 2: Run** `npx vitest run src/visual/arena/arenaProps` — expected FAIL.
- [ ] **Step 3: Implement** `arenaProps.ts`.
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat: posição de pilares, arcos, muros, braseiros e estandartes`.

### Task 6: Floor renderer with void and themes

**Files:**
- Modify: `src/visual/floor/floorTileGrid.ts` (+ test), `src/visual/floor/floorChunks.ts` (+ test), `src/visual/floor/skirtTint.ts` (+ test), `src/scenes/view/floorView.ts`

**Interfaces:**
- Produces: `floorTileGrid(layout, tileIds, theme?: ArenaTheme)` — `indices[r][c]` is `-1` for a `null` cell; `tintFor(r, c)` returns the theme colour: `theme.edgeTint` on the playable frame, `theme.floorTint` inside, and in the skirt `themeSkirtTint(distance, skirt, theme)` (blend from `floorTint` at the playable edge to `skirtFar` at the outer ring, linear per channel); without a theme it behaves exactly as today. `planFloorChunks` skips `-1` cells (no stamp). `FloorView.rebuild(layout, theme?)`.

- [ ] **Step 1: Write the failing tests:** `floorTileGrid marks null cells -1 and the chunk plan stamps nothing there`; `themeSkirtTint goes from floorTint at the edge to skirtFar at the outer ring`; `with a theme the playable frame takes edgeTint and the interior floorTint`; existing tests unchanged and still passing.
- [ ] **Step 2: Run** `npx vitest run src/visual/floor src/scenes/view` — expected FAIL on the new tests only.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat: piso com vazios e cores do tema`.

### Task 7: Props, medallion, sky and mist (views)

**Files:**
- Create: `src/scenes/view/arenaPropsView.ts`, `src/scenes/view/arenaSkyScene.ts`
- Modify: `src/scenes/view/worldView.ts`, `src/visual/floor/floorFromEvents.ts` (+ test), `src/visual/cameraDefaults.ts`, `src/main.ts`, `src/scenes/ArenaScene.ts`, `src/telemetry/schema.ts` (`VISUAL_VERSION` only)

**Interfaces:**
- Consumes: Tasks 1–6.
- Produces: `FloorTracker.apply(ev)` / `initial()` return `ArenaRoom | null` with `interface ArenaRoom { layout: FloorLayout; theme: ArenaTheme; plan: PlanId; props: Prop[]; medallion: { x: number; y: number } }` (built by one pure function `buildArenaRoom(seed, cols, rows, skirt, bounds, cellSize)` in `floorFromEvents.ts`). `ArenaPropsView` (static props in one Graphics redrawn per room, sorted by `x + y` depth bands; brazier flames and banner cloth in a second Graphics updated per frame, flames in `theme.lightColor` with a soft additive glow). `ArenaSkyScene` (key `'ArenaSky'`, launched by `ArenaScene` and sent to the back, stopped on its shutdown): dusk gradient as `EpicBackdrop` without halo, 5 slow clouds (light ellipse clusters drifting 4–10 px/s), and far on the horizon a great golden landmark — a tall luminous spire of light with a branching crown of thin rays, breathing slowly (inspired by a world-tree landmark, not a copy of any); it exposes `setTheme(theme)` to tint its horizon toward `theme.mistColor`. Main camera background becomes transparent (`VOID_COLOR` alpha 0) so the sky shows through void cells; under the floor (world space, depth below the floor container) a mist layer of large soft light ellipses in `theme.mistColor`.

- [ ] **Step 1: Write the failing test** in `floorFromEvents.test.ts`: `buildArenaRoom is deterministic and its props never enter the bounds`; the existing FloorTracker tests updated to read `.layout` (ledger the ruling: return type widened).
- [ ] **Step 2: Run** — expected FAIL.
- [ ] **Step 3: Implement** `buildArenaRoom`, the two views, the wiring (WorldView rebuilds floor, props, medallion image at `room.medallion` with depth just above the floor, sky `setTheme` on every room), `VISUAL_VERSION = 'v2-epico-e4'` (and its test if it pins the string).
- [ ] **Step 4: Run** `npx tsc --noEmit -p .` and `npx vitest run` — all pass.
- [ ] **Step 5: Verify in the browser** (`?cloud=fake&admin=1&boss=demo`, 1280×720): enter the arena, play through 3 rooms (F4 to the boss): each room has a theme, a silhouette and props; the player at each edge of the playable area is never hidden by a prop; void cells show the sky and mist, not black; no console errors; the dev panel (Tab) frame time stays near 16 ms.
- [ ] **Step 6: Commit** `feat: arena épica com adereços, medalhão, céu com marco dourado e névoa`.

### Task 8: Spec and README

**Files:**
- Modify: `docs/superpowers/specs/2026-11-11-rework-visual-epico-design.md` (§5.6: note the builder choices — props drawn procedurally, medallion as one 5×5 image, the four plan shapes as built), `tools/blender/README.md` (new tiles and medallion)

- [ ] **Step 1:** Write the notes.
- [ ] **Step 2: Commit** `docs: escolhas da etapa 4 (arena) no design e no README do Blender`.
