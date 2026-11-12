// src/visual/fx/particles.ts
// A fixed-size particle pool in screen space. Pure: the view only draws what forEachLive hands out.

export interface ParticleSpec {
  count: number;
  /** Initial speed range, px/s. */
  speed: [number, number];
  lifeMs: [number, number];
  /** Radius range, px. */
  size: [number, number];
  color: number;
  /** Full width of the cone around the burst direction, radians (2π = every direction). */
  spreadRad: number;
  /** Downward acceleration on screen, px/s². Negative rises. */
  gravity: number;
  /** Velocity lost per second, 1/s. */
  drag: number;
}

export interface LiveParticle {
  x: number;
  y: number;
  size: number;
  color: number;
  /** 1 when born, 0 at the end of its life. */
  alpha: number;
}

interface Particle {
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: number;
  gravity: number;
  drag: number;
  bornMs: number;
  lifeMs: number;
  lastMs: number;
}

const between = (range: [number, number], t: number): number => range[0] + (range[1] - range[0]) * t;

export class ParticlePool {
  private readonly slots: Particle[];
  /** Next slot to write; once the pool is full this is also the oldest particle, which gets recycled. */
  private cursor = 0;
  private count = 0;
  private readonly view: LiveParticle = { x: 0, y: 0, size: 0, color: 0, alpha: 0 };

  constructor(
    capacity = 400,
    private readonly rand: () => number = Math.random,
  ) {
    this.slots = Array.from({ length: Math.max(1, capacity) }, () => ({
      alive: false, x: 0, y: 0, vx: 0, vy: 0, size: 0, color: 0, gravity: 0, drag: 0, bornMs: 0, lifeMs: 1, lastMs: 0,
    }));
  }

  get liveCount(): number {
    return this.count;
  }

  /** Emits `spec.count` particles from (x, y) in a cone around `dirRad`. A full pool recycles its oldest particles. */
  burst(spec: ParticleSpec, x: number, y: number, dirRad: number, nowMs: number): void {
    for (let i = 0; i < spec.count; i++) {
      const p = this.slots[this.cursor];
      this.cursor = (this.cursor + 1) % this.slots.length;
      if (!p.alive) this.count++;
      const angle = dirRad + (this.rand() - 0.5) * spec.spreadRad;
      const speed = between(spec.speed, this.rand());
      p.alive = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.size = between(spec.size, this.rand());
      p.color = spec.color;
      p.gravity = spec.gravity;
      p.drag = spec.drag;
      p.bornMs = nowMs;
      p.lifeMs = Math.max(1, between(spec.lifeMs, this.rand()));
      p.lastMs = nowMs;
    }
  }

  /** Advances every live particle to `nowMs` and retires the ones past their life. */
  update(nowMs: number): void {
    for (const p of this.slots) {
      if (!p.alive) continue;
      if (nowMs - p.bornMs >= p.lifeMs) {
        p.alive = false;
        this.count--;
        continue;
      }
      const dt = Math.max(0, nowMs - p.lastMs) / 1000;
      p.lastMs = nowMs;
      const keep = Math.max(0, 1 - p.drag * dt);
      p.vx *= keep;
      p.vy = p.vy * keep + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  /** Visits the live particles as of the last update. The argument is reused between calls: copy it to keep it. */
  forEachLive(cb: (p: LiveParticle) => void): void {
    const v = this.view;
    for (const p of this.slots) {
      if (!p.alive) continue;
      v.x = p.x;
      v.y = p.y;
      v.size = p.size;
      v.color = p.color;
      v.alpha = Math.min(1, Math.max(0, 1 - (p.lastMs - p.bornMs) / p.lifeMs));
      cb(v);
    }
  }
}
