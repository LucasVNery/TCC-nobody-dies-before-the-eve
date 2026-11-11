// src/combat/bossAdvice.test.ts
// Predictive boss (6a) counter-measures inside the controller: A shadow, B chained lunge, C tilt, D guard hold.
import { describe, it, expect } from 'vitest';
import { EventBus } from '../core/eventBus';
import type { GameEvents } from '../core/events';
import { OpportunitySystem } from '../opportunity/opportunitySystem';
import { AssaltanteController } from './assaltanteController';
import { primeElite } from './testing/eliteTestKit';
import { ASSALTANTE_CHASE_SPEED, LUNGE } from './movementDefs';
import { ELITE } from './eliteDefs';
import type { Vec2 } from './types';
import { patternBiasFor, type BossAdvice } from '../boss/predictive/advice';
import type { Counter } from '../boss/predictive/policy';
import { PREDICTIVE } from '../boss/predictive/curves';

const STEP = 16;
const ADVANCE = 1.4;

function makeBoss(x = 100, y = 600, boss = true) {
  const bus = new EventBus<GameEvents>();
  const opp = new OpportunitySystem(bus);
  const enemy = new AssaltanteController(bus, opp, { x, y, width: 20, height: 20 });
  if (boss) enemy.configureBoss({ maxHp: 400, advanceMult: ADVANCE, bodyScale: 1 });
  const starts: Array<{ t: number; kind: string; hit?: number }> = [];
  let t = 0;
  bus.on('enemy.attack_start', (e) => starts.push({ t, kind: e.kind, ...('hit' in e && e.hit !== undefined ? { hit: e.hit } : {}) }));
  const tick = (player: Vec2) => {
    enemy.step(STEP, player);
    t += STEP;
  };
  return { bus, opp, enemy, starts, tick, now: () => t };
}

const advice = (counters: readonly Counter[], extra: Partial<BossAdvice> = {}): BossAdvice => ({
  counters,
  usedClass: null,
  lead: 1,
  weightMult: 1,
  holdMaxMs: 800,
  ...extra,
});

describe('patternBiasFor', () => {
  it('only with tilt; class table dodge->combo, retreat->lunge, block/parry->slam, attacks->slam+lunge', () => {
    expect(patternBiasFor('dodge', ['chain'], 3)).toEqual({});
    expect(patternBiasFor(null, ['tilt'], 3)).toEqual({});
    expect(patternBiasFor('dodge', ['chain', 'tilt'], 3)).toEqual({ combo: 3 });
    expect(patternBiasFor('retreat', ['tilt'], 2)).toEqual({ lunge: 2 });
    expect(patternBiasFor('block', ['tilt'], 2)).toEqual({ slam: 2 });
    expect(patternBiasFor('parry', ['tilt'], 2)).toEqual({ slam: 2 });
    for (const c of ['light', 'heavy', 'charged', 'throw', 'utility'] as const) {
      expect(patternBiasFor(c, ['tilt'], 2.5)).toEqual({ slam: 2.5, lunge: 2.5 });
    }
  });

  it('an invalid multiplier yields no bias', () => {
    expect(patternBiasFor('dodge', ['tilt'], Number.NaN)).toEqual({});
    expect(patternBiasFor('dodge', ['tilt'], -1)).toEqual({});
  });
});

describe('BossAdvice: null / absent / outside boss mode', () => {
  /** A long scripted fight: the player orbits the boss at a varying distance, so every pattern and the lunge happen. */
  function fight(setup: (enemy: AssaltanteController) => void, boss = true) {
    const ctx = makeBoss(800, 600, boss);
    ctx.enemy.reseed(1234);
    setup(ctx.enemy);
    const trace: string[] = [];
    for (let i = 0; i < 3000; i++) {
      const a = i * 0.004;
      const r = 40 + 200 * (0.5 + 0.5 * Math.sin(i * 0.0021));
      const c = ctx.enemy.position;
      ctx.tick({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
      trace.push(`${ctx.enemy.state}:${ctx.enemy.position.x},${ctx.enemy.position.y}`);
    }
    return { trace, starts: ctx.starts };
  }

  it('without setBossAdvice or with null the boss is identical to the base', () => {
    const base = fight(() => {});
    expect(base.starts.length).toBeGreaterThan(5);
    expect(fight((e) => e.setBossAdvice(null))).toEqual(base);
    expect(fight((e) => e.setPlayerBlocking(true))).toEqual(base);
  });

  it('setBossAdvice is ignored outside boss mode', () => {
    const base = fight(() => {}, false);
    const all = advice(['shadow', 'chain', 'tilt', 'hold'], { usedClass: 'dodge', weightMult: 3 });
    expect(
      fight((e) => {
        e.setBossAdvice(all);
        e.setPlayerBlocking(true);
      }, false),
    ).toEqual(base);
  });

  it('clearBoss drops the advice', () => {
    const base = fight((e) => e.clearBoss());
    expect(
      fight((e) => {
        e.setBossAdvice(advice(['shadow', 'chain', 'tilt', 'hold'], { usedClass: 'dodge', weightMult: 3 }));
        e.clearBoss();
      }),
    ).toEqual(base);
  });
});

describe('A: shadow', () => {
  /** Fresh boss (opening delay running: it only chases), player 200 px to the right walking down at 100 px/s. */
  function run(setup: (enemy: AssaltanteController) => void, steps = 20, vy = 100) {
    const ctx = makeBoss(100, 600);
    setup(ctx.enemy);
    const positions: Vec2[] = [];
    const players: Vec2[] = [];
    for (let i = 0; i < steps; i++) {
      const p = { x: 300, y: 600 + (vy * i * STEP) / 1000 };
      players.push(p);
      ctx.tick(p);
      positions.push(ctx.enemy.position);
    }
    return { positions, players, enemy: ctx.enemy };
  }

  it('lead 1 chases toward the interception point (deviates in the direction of the movement)', () => {
    const base = run(() => {});
    const shadow = run((e) => e.setBossAdvice(advice(['shadow'], { usedClass: 'retreat', lead: 1 })));
    // step 1 has no velocity measured yet: same move
    expect(shadow.positions[0]).toEqual(base.positions[0]);
    // step 2: velocity 100 px/s down; the move points at player + v * (distance / speed)
    const from = shadow.positions[0];
    const to = shadow.positions[1];
    const p = shadow.players[1];
    const dist = Math.hypot(p.x - from.x, p.y - from.y);
    const t = dist / (ASSALTANTE_CHASE_SPEED * ADVANCE);
    const ix = p.x - from.x;
    const iy = p.y + 100 * t - from.y;
    const moved = Math.hypot(to.x - from.x, to.y - from.y);
    expect((to.x - from.x) / moved).toBeCloseTo(ix / Math.hypot(ix, iy), 6);
    expect((to.y - from.y) / moved).toBeCloseTo(iy / Math.hypot(ix, iy), 6);
    // and it ends further down than the base boss
    expect(shadow.positions[19].y).toBeGreaterThan(base.positions[19].y + 5);
  });

  it('lead 0 gives the base trajectory exactly', () => {
    const base = run(() => {});
    const shadow = run((e) => e.setBossAdvice(advice(['shadow'], { usedClass: 'retreat', lead: 0 })));
    expect(shadow.positions).toEqual(base.positions);
  });

  it('without shadow in the counters the trajectory is the base one', () => {
    const base = run(() => {});
    expect(run((e) => e.setBossAdvice(advice(['tilt'], { usedClass: 'retreat', lead: 1 }))).positions).toEqual(
      base.positions,
    );
  });

  it('the speed never exceeds ASSALTANTE_CHASE_SPEED x advanceMult, even against a dashing player', () => {
    const shadow = run((e) => e.setBossAdvice(advice(['shadow'], { usedClass: 'retreat', lead: 1 })), 60, 900);
    const cap = (ASSALTANTE_CHASE_SPEED * ADVANCE * STEP) / 1000;
    let prev = { x: 100, y: 600 };
    for (const p of shadow.positions) {
      expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThanOrEqual(cap + 1e-9);
      prev = p;
    }
  });
});

describe('B: chained lunge', () => {
  const FAR_LEFT = { x: -5000, y: 600 };
  /** Boss pinned on the left wall, aged until the short lunge is ready; the player then flees at a constant 200 u. */
  function ready(setup: (enemy: AssaltanteController) => void = () => {}) {
    const ctx = makeBoss(0, 600);
    for (let t = 0; t < LUNGE.cooldownMs; t += STEP) ctx.enemy.step(STEP, FAR_LEFT);
    setup(ctx.enemy);
    const flee = () => ({ x: ctx.enemy.position.x + 200, y: ctx.enemy.position.y });
    return { ...ctx, flee };
  }
  const lungeStarts = (starts: Array<{ t: number; kind: string }>) => starts.filter((s) => s.kind === 'lunge');

  it('base: the second lunge waits the 6000 ms cooldown', () => {
    const { tick, flee, starts } = ready();
    for (let i = 0; i < 400; i++) tick(flee());
    expect(lungeStarts(starts).map((s) => s.t)).toEqual([0, LUNGE.cooldownMs]);
  });

  it('chain queues exactly one more lunge right after the drawn one, with the full telegraph; own 6000 ms cooldown', () => {
    const { enemy, tick, flee, starts } = ready((e) => e.setBossAdvice(advice(['chain', 'tilt'], { usedClass: 'dodge' })));
    let telegraphMs = 0;
    for (let i = 0; i < 360; i++) {
      tick(flee());
      if (lungeStarts(starts).length === 2 && enemy.lungePhase === 'telegraph') telegraphMs += STEP;
    }
    const lunges = lungeStarts(starts);
    expect(lunges.length).toBe(2); // within 5760 ms: the drawn lunge and one chained lunge, no second chain
    expect(lunges[1].t).toBeLessThan(2000); // right after the first lunge's recovery, no pattern pause
    // the chained lunge passed through the normal start: full telegraph (at least LUNGE.telegraphMs)
    expect(telegraphMs + STEP).toBeGreaterThanOrEqual(LUNGE.telegraphMs);
    expect(PREDICTIVE.chainMs).toBe(6000);
  });

  it('only after a lunge the base draw chose: a boss in melee range never lunges', () => {
    const ctx = makeBoss(800, 600);
    primeElite(ctx.enemy);
    ctx.enemy.setBossAdvice(advice(['chain'], { usedClass: 'dodge' }));
    for (let i = 0; i < 400; i++) ctx.tick({ x: ctx.enemy.position.x + 40, y: ctx.enemy.position.y });
    expect(ctx.starts.length).toBeGreaterThan(2);
    expect(lungeStarts(ctx.starts)).toEqual([]);
  });

  it('the chain is latched at the drawn lunge: clearing the advice afterwards still fires it', () => {
    const { enemy, tick, flee, starts } = ready((e) => e.setBossAdvice(advice(['chain'], { usedClass: 'dodge' })));
    tick(flee());
    enemy.setBossAdvice(null);
    for (let i = 0; i < 150; i++) tick(flee());
    expect(lungeStarts(starts).length).toBe(2);
  });

  const interrupts: Array<[string, (enemy: AssaltanteController) => void]> = [
    ['parry', (e) => e.onPlayerParrySuccess()],
    ['stagger', (e) => e.stagger(300)],
    ['player death (respawn)', (e) => e.respawn(e.position, 'player_dead')],
    ['player down', (e) => e.onPlayerDown()],
    ['boss death', (e) => e.takeDamage(10_000)],
  ];
  for (const [name, interrupt] of interrupts) {
    it(`${name} clears the queued chain`, () => {
      const { enemy, tick, flee, starts } = ready((e) => e.setBossAdvice(advice(['chain'], { usedClass: 'dodge' })));
      tick(flee()); // drawn lunge starts, chain armed
      for (let i = 0; i < 40 && enemy.lungePhase !== 'charge'; i++) tick(flee());
      interrupt(enemy);
      for (let i = 0; i < 150; i++) tick(flee()); // 2400 ms: no chained lunge
      expect(lungeStarts(starts).length).toBe(1);
    });
  }

  it('logs boss.counter: chain_armed at the drawn lunge, chain_fired at the chained one, nothing without the counter', () => {
    const on = ready((e) => e.setBossAdvice(advice(['chain'], { usedClass: 'dodge' })));
    const seen: string[] = [];
    on.bus.on('boss.counter', (e) => seen.push(e.kind));
    for (let i = 0; i < 360; i++) on.tick(on.flee());
    expect(seen).toEqual(['chain_armed', 'chain_fired']);
    const off = ready();
    const none: string[] = [];
    off.bus.on('boss.counter', (e) => none.push(e.kind));
    for (let i = 0; i < 360; i++) off.tick(off.flee());
    expect(none).toEqual([]);
  });

  it('logs chain_dropped when an armed chain is cleared, and only then', () => {
    const { enemy, bus, tick, flee } = ready((e) => e.setBossAdvice(advice(['chain'], { usedClass: 'dodge' })));
    const seen: string[] = [];
    bus.on('boss.counter', (e) => seen.push(e.kind));
    tick(flee()); // drawn lunge starts, chain armed
    enemy.onPlayerDown();
    enemy.onPlayerDown(); // nothing left to drop
    expect(seen).toEqual(['chain_armed', 'chain_dropped']);
  });

  it('without chain in the advice nothing changes', () => {
    const base = ready();
    for (let i = 0; i < 400; i++) base.tick(base.flee());
    const other = ready((e) => e.setBossAdvice(advice(['shadow', 'hold'], { usedClass: 'retreat', lead: 0 })));
    for (let i = 0; i < 400; i++) other.tick(other.flee());
    expect(other.starts).toEqual(base.starts);
  });
});

describe('C: tilt inside the controller', () => {
  it('a dodge tilt (combo x3) raises the combo share in melee', () => {
    const count = (a: BossAdvice | null) => {
      const ctx = makeBoss(800, 600);
      ctx.enemy.reseed(99);
      ctx.enemy.setBossAdvice(a);
      for (let i = 0; i < 20000; i++) ctx.tick({ x: ctx.enemy.position.x + 40, y: ctx.enemy.position.y });
      const firsts = ctx.starts.filter((s) => s.hit !== 2);
      return firsts.filter((s) => s.kind === 'combo').length / firsts.length;
    };
    const base = count(null);
    const tilted = count(advice(['chain', 'tilt'], { usedClass: 'dodge', weightMult: 3 }));
    expect(tilted).toBeGreaterThan(base + 0.15);
  });
});

describe('D: guard hold', () => {
  /** Primed boss with the player 40 px away (melee range), guard up. */
  function held(holdMaxMs: number, counters: readonly Counter[] = ['hold']) {
    const ctx = makeBoss(800, 600);
    primeElite(ctx.enemy);
    ctx.enemy.setBossAdvice(advice(counters, { usedClass: 'block', holdMaxMs }));
    ctx.enemy.setPlayerBlocking(true);
    const player = { x: 840, y: 600 };
    return { ...ctx, player };
  }
  const since = (e: AssaltanteController) => (e as unknown as { sincePatternMs: number }).sincePatternMs;

  it('stands still with no attack_start until holdMaxMs, then strikes anyway; the hold does not add to sincePatternMs', () => {
    const { enemy, tick, starts, player, now } = held(600);
    const pos = enemy.position;
    const s0 = since(enemy);
    while (starts.length === 0 && now() < 2000) {
      tick(player);
      if (starts.length === 0) {
        expect(enemy.position).toEqual(pos);
        expect(enemy.state).toBe('idle');
        expect(since(enemy)).toBe(s0);
      }
    }
    expect(starts.length).toBe(1);
    expect(starts[0].t).toBeGreaterThan(600 - 2 * STEP); // the tick counter is read after the step
    expect(starts[0].t).toBeLessThanOrEqual(600);
  });

  it('logs boss.counter hold_start once and hold_end with the held time when the cap releases the strike', () => {
    const { bus, tick, starts, player, now } = held(600);
    const seen: Array<{ kind: string; held_ms?: number }> = [];
    bus.on('boss.counter', (e) => seen.push({ kind: e.kind, ...(e.held_ms !== undefined ? { held_ms: e.held_ms } : {}) }));
    while (starts.length === 0 && now() < 2000) tick(player);
    expect(seen.map((s) => s.kind)).toEqual(['hold_start', 'hold_end']);
    expect(seen[1].held_ms).toBeGreaterThan(600 - 2 * STEP);
    expect(seen[1].held_ms).toBeLessThanOrEqual(600);
  });

  it('closes the hold event when the guard drops, and when a stagger interrupts it', () => {
    const a = held(800);
    const seenA: string[] = [];
    a.bus.on('boss.counter', (e) => seenA.push(e.kind));
    for (let i = 0; i < 5; i++) a.tick(a.player);
    a.enemy.setPlayerBlocking(false);
    a.tick(a.player);
    expect(seenA).toEqual(['hold_start', 'hold_end']);
    const b = held(800);
    const seenB: string[] = [];
    b.bus.on('boss.counter', (e) => seenB.push(e.kind));
    for (let i = 0; i < 5; i++) b.tick(b.player);
    b.enemy.stagger(300);
    expect(seenB).toEqual(['hold_start', 'hold_end']);
  });

  it('strikes as soon as the guard drops', () => {
    const { enemy, tick, starts, player, now } = held(800);
    while (now() < 200) tick(player);
    expect(starts).toEqual([]);
    enemy.setPlayerBlocking(false);
    tick(player);
    expect(starts.length).toBe(1);
  });

  it('holdMaxMs is capped at 800 ms', () => {
    const { tick, starts, player, now } = held(5000);
    while (starts.length === 0 && now() < 3000) tick(player);
    expect(starts[0].t).toBeLessThanOrEqual(800);
  });

  it('without the guard, without hold in the counters or out of range: the base boss', () => {
    const base = makeBoss(800, 600);
    primeElite(base.enemy);
    base.tick({ x: 840, y: 600 });
    expect(base.starts.length).toBe(1);
    const noGuard = held(800);
    noGuard.enemy.setPlayerBlocking(false);
    noGuard.tick(noGuard.player);
    expect(noGuard.starts).toEqual(base.starts);
    const noHold = held(800, ['tilt']);
    noHold.tick(noHold.player);
    expect(noHold.starts.length).toBe(1);
    const far = held(800);
    far.tick({ x: 1100, y: 600 });
    expect(far.enemy.state).toBe('chasing');
  });

  it('the hold restarts per attack: the next strike waits the full hold again', () => {
    const run = (holdMs: number | null) => {
      const ctx = makeBoss(800, 600);
      primeElite(ctx.enemy);
      if (holdMs !== null) ctx.enemy.setBossAdvice(advice(['hold'], { usedClass: 'block', holdMaxMs: holdMs }));
      ctx.enemy.setPlayerBlocking(true);
      while (ctx.starts.filter((s) => s.hit !== 2).length < 2 && ctx.now() < 10_000) ctx.tick({ x: 840, y: 600 });
      const f = ctx.starts.filter((s) => s.hit !== 2);
      return f[1].t - f[0].t;
    };
    const baseGap = run(null);
    const heldGap = run(600);
    expect(heldGap - baseGap).toBeGreaterThanOrEqual(600 - 2 * STEP);
    expect(heldGap - baseGap).toBeLessThanOrEqual(600 + STEP);
  });

  it('a stagger mid-hold resets it: after the recovery the hold runs in full', () => {
    const { enemy, tick, starts, player, now } = held(600);
    while (now() < 300) tick(player);
    enemy.stagger(200);
    const t0 = now();
    while (starts.length === 0 && now() < 5000) tick(player);
    // recovery 200 + pattern pause 700 + full hold 600
    expect(starts[0].t - t0).toBeGreaterThanOrEqual(200 + ELITE.patternPauseMs + 600 - 3 * STEP);
  });
});
