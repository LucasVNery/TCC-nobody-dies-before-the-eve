// tools/run-preditor.ts
// Command line of the offline predictor evaluation (5b-1; spec 2026-11-08-preditivo-boss-design §5).
//
//   npm run preditor -- [--styles a,b,...] [--players N] [--runs N] [--runs-per-session N] [--cap-ms N]
//                       [--seed N] [--out DIR] [--smoke] [--force]
//
// Argument parsing and validation are pure and tested (src/experiments/preditor/cliArgs.ts). This is the ONLY file
// of the predictor evaluation that touches node:fs / node:path, process.argv and the clock (src/experiments/preditor
// is pure). tools/ is outside the tsconfig include (src only), so `process` is declared minimally below instead of
// pulling in @types/node; the node:* imports are resolved by vite-node at run time, not by `tsc`.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GAME_VERSION } from '../src/telemetry/schema';
import { meanOf, type StepScore } from '../src/predictor/prequential';
import type { V02Config } from '../src/experiments/v02/config';
import { defaultPreditorOutName, outDirError, parsePreditorArgs } from '../src/experiments/preditor/cliArgs';
import { evaluateHypotheses } from '../src/experiments/preditor/evaluate';
import { playAllResults } from '../src/experiments/preditor/players';
import { buildReport } from '../src/experiments/preditor/report';

declare const process: { argv: string[]; exit(code?: number): never };

const parsed = parsePreditorArgs(process.argv.slice(2));
if (!parsed.ok) {
  console.error(`run-preditor: invalid arguments\n  ${parsed.errors.join('\n  ')}`);
  process.exit(2);
}
const o = parsed.options;

const outDir = o.out ?? join('experiments', 'preditor', 'out', defaultPreditorOutName(o.seed, o.smoke, new Date()));
const outError = outDirError(o, existsSync(outDir) && readdirSync(outDir).length > 0);
if (outError !== null) {
  console.error(`run-preditor: "${outDir}": ${outError}`);
  process.exit(2);
}

const cfg: V02Config = {
  seed: o.seed,
  styles: o.styles,
  playersPerStyle: o.playersPerStyle,
  runsPerPlayer: o.runs,
  runsPerSession: o.runsPerSession,
  runCapMs: o.capMs,
};

console.log(`game version ${GAME_VERSION}`);
console.log(
  `config: seed ${cfg.seed}, styles ${cfg.styles.join(',')}, ${cfg.playersPerStyle} players/style (normal noise), ` +
    `${cfg.runsPerPlayer} runs/player, ${cfg.runsPerSession} runs/session, cap ${cfg.runCapMs / 1000} s/run${o.smoke ? ' (SMOKE)' : ''}`,
);

const started = Date.now();
let lastLog = started;
const results = playAllResults(cfg, (done, total) => {
  const now = Date.now();
  if (done === total || now - lastLog >= 10_000) {
    lastLog = now;
    console.log(`  players ${done}/${total} (${Math.round((now - started) / 1000)} s)`);
  }
});
// Task 4 builds the real two-target report; for now only the symbol target feeds it.
const symbolResults = results.filter((r) => r.target === 'simbolo');
const reports = evaluateHypotheses(symbolResults, 'simbolo');
const markdown = buildReport(symbolResults, reports, { seed: cfg.seed, gameVersion: GAME_VERSION, smoke: o.smoke, runsPerPlayer: cfg.runsPerPlayer });
const elapsedMs = Date.now() - started;

/** Per-player means only (the step lists of a full run would make a huge file). */
const summary = (steps: readonly StepScore[]) => ({
  steps: steps.length,
  top1: meanOf(steps, (s) => (s.top1Hit ? 1 : 0)),
  top3: meanOf(steps, (s) => (s.top3Hit ? 1 : 0)),
  logLoss: meanOf(steps, (s) => s.logLoss),
  brier: meanOf(steps, (s) => s.brier),
  confidence: meanOf(steps, (s) => s.confidence),
});
const json = {
  meta: { seed: cfg.seed, gameVersion: GAME_VERSION, smoke: o.smoke, cfg, generatedAtIso: new Date().toISOString(), elapsedMs },
  hypotheses: reports,
  players: symbolResults.map((r) => ({
    styleId: r.styleId,
    replicate: r.replicate,
    decisions: r.decisions,
    models: {
      baselineA: summary(r.scores.baselineA),
      baselineB: summary(r.scores.baselineB),
      ngram: summary(r.scores.ngram),
      ngramDecay: summary(r.scores.ngramDecay),
    },
  })),
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'report.md'), markdown, 'utf8');
writeFileSync(join(outDir, 'results.json'), `${JSON.stringify(json, null, 2)}\n`, 'utf8');

console.log(`predictor report written to ${outDir}`);
console.log(`elapsed: ${elapsedMs} ms (${symbolResults.length} players)`);
for (const r of reports) console.log(`  ${r.id}: ${r.verdict}`);
if (o.smoke) console.log('SMOKE run: descriptive plumbing check only, not a result.');
