import { describe, it, expect } from 'vitest';
import type { LoggedEvent } from '../../telemetry/schema';
import { SCHEMA_VERSION } from '../../telemetry/schema';
import { checkCriterion, measurePressure, pressureFromLog, pressureRatios, type PressureReport } from './calibrate';

function ev(type: string, t_ms: number, run_idx: number, extra: Record<string, unknown> = {}, session_id = 's0'): LoggedEvent {
  return { v: SCHEMA_VERSION, seq: 0, t_ms, player_id: 'p', session_id, run_idx, room_idx: 0, enc_idx: 0, type, ...extra };
}

const rep = (styleId: PressureReport['styleId'], w: number, attacksPerMin: number, hpLostPerMin: number, survivedMs: number): PressureReport => ({
  styleId, w, attacksPerMin, hpLostPerMin, survivedMs,
});

describe('pressureFromLog', () => {
  it('counts enemy.attack_start and player.hurt dmg per simulated minute of run', () => {
    const log: LoggedEvent[] = [
      ev('run.start', 0, 0),
      ev('enemy.attack_start', 1000, 0, { kind: 'combo', hit: 1 }),
      ev('enemy.attack_start', 2000, 0, { kind: 'combo', hit: 2 }),
      ev('player.hurt', 2100, 0, { dmg: 10, hp_after: 90 }),
      ev('enemy.attack_start', 30_000, 0, { kind: 'lunge' }),
      ev('run.end', 60_000, 0, { cause: 'death' }),
      ev('run.start', 60_000, 1),
      ev('enemy.attack_start', 70_000, 1, { kind: 'combo', hit: 1 }),
      ev('player.hurt', 80_000, 1, { dmg: 5, hp_after: 95 }),
      ev('run.end', 90_000, 1, { cause: 'death' }),
    ];
    const p = pressureFromLog(log);
    expect(p.attacks).toBe(4);
    expect(p.hpLost).toBe(15);
    expect(p.playedMs).toBe(90_000); // 60 s + 30 s
    expect(p.runs).toBe(2);
  });

  it('ignores runs closed as abandoned by a later session and runs with no evidence', () => {
    const log: LoggedEvent[] = [
      ev('run.start', 0, 0),
      ev('enemy.attack_start', 1000, 0, { kind: 'combo', hit: 1 }),
      ev('pos.sample', 30_000, 0),
      // empty run opened right after the death that ended session s0
      ev('run.start', 30_000, 1),
      // next session closes run 1 as abandoned at its own t_ms (must not count as played time)
      ev('run.end', 500, 1, { cause: 'abandoned' }, 's1'),
      ev('run.start', 500, 2, {}, 's1'),
      ev('enemy.attack_start', 1500, 2, { kind: 'lunge' }, 's1'),
      ev('pos.sample', 30_500, 2, {}, 's1'),
    ];
    const p = pressureFromLog(log);
    expect(p.attacks).toBe(2);
    expect(p.playedMs).toBe(60_000);
    expect(p.runs).toBe(2);
  });
});

describe('pressureRatios', () => {
  it('divides W=1 by W=0 per style, matching by styleId', () => {
    const w0 = [rep('agressivo', 0, 10, 20, 60_000), rep('evasivo', 0, 8, 4, 120_000)];
    const w1 = [rep('evasivo', 1, 10, 5, 100_000), rep('agressivo', 1, 12, 30, 50_000)];
    expect(pressureRatios(w0, w1)).toEqual([
      { styleId: 'agressivo', attacks: 1.2, damage: 1.5 },
      { styleId: 'evasivo', attacks: 1.25, damage: 1.25 },
    ]);
  });

  it('returns NaN for a zero baseline and throws for a missing style', () => {
    expect(pressureRatios([rep('paciente', 0, 0, 0, 1)], [rep('paciente', 1, 3, 0, 1)])[0].attacks).toBeNaN();
    expect(() => pressureRatios([rep('paciente', 0, 1, 1, 1)], [])).toThrow();
  });
});

describe('checkCriterion', () => {
  it('passes with median attacks ratio in [1.15, 1.25] and the longest survivor damage <= 1.30', () => {
    const w0 = [rep('agressivo', 0, 10, 20, 60_000), rep('evasivo', 0, 10, 10, 120_000), rep('paciente', 0, 10, 10, 90_000)];
    const w1 = [rep('agressivo', 1, 11, 40, 1), rep('evasivo', 1, 12, 13, 1), rep('paciente', 1, 13, 20, 1)];
    const c = checkCriterion(w0, w1);
    expect(c.medianAttacks).toBeCloseTo(1.2, 9);
    expect(c.survivorStyle).toBe('evasivo');
    expect(c.survivorDamage).toBeCloseTo(1.3, 9);
    expect(c.pass).toBe(true);
  });

  it('fails when the median is outside the band or the survivor takes too much damage', () => {
    const w0 = [rep('agressivo', 0, 10, 10, 1), rep('evasivo', 0, 10, 10, 2)];
    expect(checkCriterion(w0, [rep('agressivo', 1, 11, 10, 1), rep('evasivo', 1, 11, 10, 1)]).pass).toBe(false);
    expect(checkCriterion(w0, [rep('agressivo', 1, 12, 10, 1), rep('evasivo', 1, 12, 14, 1)]).pass).toBe(false);
  });
});

describe('measurePressure', () => {
  it('is deterministic for a seed and reports one row per requested style', () => {
    const opts = { seed: 4242, runsPerStyle: 2, w: 1, styles: ['agressivo', 'paciente'] as const, runCapMs: 20_000 };
    const a = measurePressure(opts);
    const b = measurePressure(opts);
    expect(a).toEqual(b);
    expect(a.map((r) => r.styleId)).toEqual(['agressivo', 'paciente']);
    for (const r of a) {
      expect(r.w).toBe(1);
      expect(r.attacksPerMin).toBeGreaterThan(0);
      expect(r.survivedMs).toBeGreaterThan(0);
      expect(r.hpLostPerMin).toBeGreaterThanOrEqual(0);
    }
  }, 120_000);
});
