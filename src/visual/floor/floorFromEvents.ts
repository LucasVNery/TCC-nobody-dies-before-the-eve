// Rebuilds the floor (and the arena around it) from the telemetry log (pure; type-only telemetry import).
import type { LoggedEvent } from '../../telemetry/schema';
import { composeFloorWithSkirt, type FloorLayout, type TileSet } from './composeFloor';
import { floorSeed } from './floorSeed';
import { themeForSeed, type ArenaTheme } from '../arena/arenaTheme';
import { composeArenaFloor } from '../arena/composeArena';
import { applyPlan, planForSeed, type PlanId } from '../arena/arenaPlan';
import { placeProps, type Prop } from '../arena/arenaProps';

/** The playable rectangle in world units (structurally ARENA_BOUNDS; floor modules never import combat). */
export interface WorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Fallback run seed when no run.start has been seen. */
export const DEFAULT_FLOOR_SEED = 0x2f0a;

/** Everything one room shows around the fight, derived from the room seed alone. */
export interface ArenaRoom {
  layout: FloorLayout;
  theme: ArenaTheme;
  plan: PlanId;
  props: Prop[];
  /** World position of the medallion's centre (the centre of its 5x5 slab block). */
  medallion: { x: number; y: number };
}

function finiteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** The seed of run `runIdx` as logged by its run.start; null when missing or not a finite number. */
function runSeedFromEvents(events: readonly LoggedEvent[], runIdx: number): number | null {
  for (const e of events) {
    if (e?.type !== 'run.start' || e.run_idx !== runIdx) continue;
    return finiteNumber(e.seed);
  }
  return null;
}

/**
 * @deprecated Legacy: the pre-arena floor (a plain tileset, no theme, plan, props or medallion). It no longer
 * rebuilds what the game showed and has no production caller. To replay a logged room as the player saw it, use
 * arenaRoomFromEvents (the game's FloorTracker goes through the same buildArenaRoom).
 */
export function floorFromEvents(
  events: readonly LoggedEvent[],
  runIdx: number,
  roomIdx: number,
  colunas: number,
  linhas: number,
  skirt: number,
  tileset: TileSet,
): FloorLayout | null {
  const seed = runSeedFromEvents(events, runIdx);
  return seed === null ? null : composeFloorWithSkirt(floorSeed(seed, roomIdx), colunas, linhas, skirt, tileset);
}

/**
 * One room's arena from its room seed (floorSeed(runSeed, roomIdx)): theme, plan, floor, props and medallion.
 * Every module salts its own rng from the same seed, so the same seed always gives the same arena.
 */
export function buildArenaRoom(
  seed: number,
  cols: number,
  rows: number,
  skirt: number,
  bounds: WorldRect,
  cellSize: number,
): ArenaRoom {
  const theme = themeForSeed(seed);
  const plan = planForSeed(seed);
  const composed = composeArenaFloor(seed, cols, rows, skirt, theme);
  const planned = applyPlan(composed, plan, seed);
  const layout: FloorLayout = { tiles: planned.tiles, playable: planned.playable };
  const props = placeProps(layout, plan, seed, bounds, cellSize);
  const medallion = {
    x: bounds.x + composed.medallion.col * cellSize + cellSize / 2,
    y: bounds.y + composed.medallion.row * cellSize + cellSize / 2,
  };
  return { layout, theme, plan, props, medallion };
}

/** The arena of room `roomIdx` of run `runIdx`, rebuilt from the log; null without a usable run.start. */
export function arenaRoomFromEvents(
  events: readonly LoggedEvent[],
  runIdx: number,
  roomIdx: number,
  cols: number,
  rows: number,
  skirt: number,
  bounds: WorldRect,
  cellSize: number,
): ArenaRoom | null {
  const seed = runSeedFromEvents(events, runIdx);
  return seed === null ? null : buildArenaRoom(floorSeed(seed, roomIdx), cols, rows, skirt, bounds, cellSize);
}

export class FloorTracker {
  private seed = DEFAULT_FLOOR_SEED;

  constructor(
    private readonly cols: number,
    private readonly rows: number,
    private readonly skirt: number,
    private readonly bounds: WorldRect,
    private readonly cellSize: number,
  ) {}

  apply(ev: LoggedEvent): ArenaRoom | null {
    try {
      if (ev?.type === 'run.start') {
        const seed = finiteNumber(ev.seed);
        if (seed !== null) this.seed = seed;
        return null;
      }
      if (ev?.type === 'room.enter') {
        const room = finiteNumber(ev.room_idx);
        if (room === null) return null;
        return this.build(room);
      }
    } catch {
      return null;
    }
    return null;
  }

  initial(): ArenaRoom {
    return this.build(0, DEFAULT_FLOOR_SEED);
  }

  private build(room: number, seed: number = this.seed): ArenaRoom {
    return buildArenaRoom(floorSeed(seed, room), this.cols, this.rows, this.skirt, this.bounds, this.cellSize);
  }
}
