// src/combat/projectile.ts
import type { AABB, Vec2 } from './types';
import { segmentIntersectsBox } from './collision';
import { PROJECTILE } from './movementDefs';

/**
 * One shot. The optional fields default to the player's bow (PROJECTILE speed/range/radius, no per-shot
 * damage), so a launch without them behaves exactly as before; enemy shots (the archer) pass their own.
 */
export interface ProjectileLaunch {
  origin: Vec2;
  dir: Vec2;
  actionId: string;
  /** px/s (default PROJECTILE.speed). */
  speed?: number;
  /** HP damage reported in `hitDamage` on a hit (default: none, the owner decides). */
  damage?: number;
  /** Max travel in px (default PROJECTILE.range). */
  range?: number;
  /** Collision radius in px (default PROJECTILE.radius). */
  radius?: number;
}

export interface Projectile {
  id: number;
  pos: Vec2;
  dir: Vec2;
  travelled: number;
  speed: number;
  range: number;
  radius: number;
  damage?: number;
}

/**
 * Straight-line projectiles. Each step sweeps the segment from the previous to
 * the new position against the target (inflated by the projectile radius), so
 * no step length can tunnel through it. A projectile that hits is removed and
 * reported once; one that reaches the range expires.
 */
export class ProjectileSystem {
  private projectiles: Projectile[] = [];
  private nextId = 1;

  get active(): readonly Projectile[] {
    return this.projectiles;
  }

  spawn(l: ProjectileLaunch): number {
    const id = this.nextId++;
    this.projectiles.push({
      id,
      pos: { x: l.origin.x, y: l.origin.y },
      dir: { x: l.dir.x, y: l.dir.y },
      travelled: 0,
      speed: l.speed ?? PROJECTILE.speed,
      range: l.range ?? PROJECTILE.range,
      radius: l.radius ?? PROJECTILE.radius,
      ...(l.damage !== undefined ? { damage: l.damage } : {}),
    });
    return id;
  }

  /** `hitDamage`: for each hit id, the damage its launch carried (undefined for the bow, which has none). */
  step(
    stepMs: number,
    target: AABB,
  ): { hits: number[]; expired: number[]; hitDamage: Map<number, number | undefined> } {
    const hits: number[] = [];
    const expired: number[] = [];
    const hitDamage = new Map<number, number | undefined>();
    const keep: Projectile[] = [];
    for (const p of this.projectiles) {
      const dist = Math.min((p.speed * stepMs) / 1000, p.range - p.travelled);
      const next = { x: p.pos.x + p.dir.x * dist, y: p.pos.y + p.dir.y * dist };
      if (segmentIntersectsBox(p.pos, next, target, p.radius)) {
        hits.push(p.id);
        hitDamage.set(p.id, p.damage);
        continue;
      }
      p.pos = next;
      p.travelled += dist;
      if (p.travelled >= p.range) expired.push(p.id);
      else keep.push(p);
    }
    this.projectiles = keep;
    return { hits, expired, hitDamage };
  }

  clear(): void {
    this.projectiles = [];
  }
}
