// tools/calibrate-sabedoria.ts
// Calibration of enemy wisdom pressure (spec 2026-11-08 §5): synthetic V0 agents at W = 0 vs W = 1.
//
//   npm run calibrate:sabedoria -- [--seed 4242] [--runs 10] [--styles agressivo,evasivo]
//
// Criterion: median over styles of attacks/min ratio (W=1 / W=0) in [1.15, 1.25], and for the
// style with the highest survivedMs at W = 0 the damage/min ratio <= 1.30. The official experiment
// seeds are refused: this is calibration only.
import {
  CRITERION, DEFAULT_CALIBRATION_SEED, RESERVED_SEEDS, checkCriterion, measurePressure, pressureRatios,
} from '../src/experiments/sabedoria/calibrate';
import { PRESSURE_CONFIG } from '../src/enemy/pressure';
import { STYLE_IDS, type StyleId } from '../src/experiments/v0/styles';

declare const process: { argv: string[]; exit(code?: number): never };

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const f = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '—');
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;

function main(): void {
  const seed = Number(arg('seed') ?? DEFAULT_CALIBRATION_SEED);
  const runs = Number(arg('runs') ?? 10);
  if (!Number.isInteger(seed) || RESERVED_SEEDS.includes(seed)) {
    console.error(`calibrate-sabedoria: refusing seed ${arg('seed')}; official experiment seeds (${RESERVED_SEEDS.join(', ')}) are never used for calibration`);
    process.exit(2);
  }
  if (!Number.isInteger(runs) || runs < 1) {
    console.error('calibrate-sabedoria: --runs must be a positive integer');
    process.exit(2);
  }
  const styles = (arg('styles')?.split(',') as StyleId[] | undefined) ?? STYLE_IDS;
  for (const s of styles) {
    if (!STYLE_IDS.includes(s)) {
      console.error(`calibrate-sabedoria: unknown style ${s}`);
      process.exit(2);
    }
  }

  const t0 = Date.now();
  const w0 = measurePressure({ seed, runsPerStyle: runs, w: 0, styles });
  const w1 = measurePressure({ seed, runsPerStyle: runs, w: 1, styles });
  const ratios = pressureRatios(w0, w1);
  const c = checkCriterion(w0, w1);

  console.log(`Seed ${seed}, ${runs} runs/style, wall ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`PRESSURE_CONFIG ${JSON.stringify(PRESSURE_CONFIG)}\n`);
  console.log(row(['style', 'attacks/min W0', 'attacks/min W1', 'ratio', 'hp lost/min W0', 'hp lost/min W1', 'ratio', 'mean run s W0', 'mean run s W1']));
  console.log(row(Array(9).fill('---')));
  for (const r of ratios) {
    const a = w0.find((x) => x.styleId === r.styleId)!;
    const b = w1.find((x) => x.styleId === r.styleId)!;
    console.log(row([
      r.styleId, f(a.attacksPerMin), f(b.attacksPerMin), f(r.attacks, 3),
      f(a.hpLostPerMin), f(b.hpLostPerMin), f(r.damage, 3),
      f(a.survivedMs / 1000, 1), f(b.survivedMs / 1000, 1),
    ]));
  }
  console.log('');
  console.log(`Median attacks ratio: ${f(c.medianAttacks, 3)} (target [${CRITERION.attacksMin}, ${CRITERION.attacksMax}])`);
  console.log(`Longest survivor at W=0: ${c.survivorStyle}, damage ratio ${f(c.survivorDamage, 3)} (max ${CRITERION.survivorDamageMax})`);
  console.log(`Verdict: ${c.pass ? 'PASS' : 'FAIL'}`);
}

main();
