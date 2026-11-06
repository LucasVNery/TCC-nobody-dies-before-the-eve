// tools/run-v02.ts
// Command line of the V0.2 experiment (profile closure by simulation; spec 2026-11-05-perfil-v1-design).
//
//   npm run v02 -- [--styles a,b,...] [--players N] [--runs N] [--runs-per-session N] [--cap-ms N]
//                  [--seed N] [--out DIR] [--reviewed-before yes|no] [--smoke] [--full] [--force]
//
// Argument parsing and validation are pure and tested (src/experiments/v02/cliArgs.ts). This is the ONLY file
// of the V0.2 that touches node:fs / node:path, process.argv and the clock (src/experiments/v02 is pure).
// tools/ is outside the tsconfig include (src only), so `process` is declared minimally below instead of
// pulling in @types/node; the node:* imports are resolved by vite-node at run time, not by `tsc`.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GAME_VERSION } from '../src/telemetry/schema';
import { createPrng } from '../src/core/prng';
import { mixSeed } from '../src/experiments/v0/agentRunner';
import { defaultV02OutName, outDirError, parseV02Args } from '../src/experiments/v02/cliArgs';
import type { V02Config } from '../src/experiments/v02/config';
import { checkRecords, evaluateV02 } from '../src/experiments/v02/evaluate';
import { playAllPlayers } from '../src/experiments/v02/playerRecord';
import { buildV02Report } from '../src/experiments/v02/report';

declare const process: { argv: string[]; exit(code?: number): never };

/** Stream constant of the V0.2 analysis rng (bootstrap), distinct from the V0's 0xa7a15 and the game's streams. */
const STREAM_ANALYSIS_V02 = 0xa7a16;

const parsed = parseV02Args(process.argv.slice(2));
if (!parsed.ok) {
  console.error(`run-v02: invalid arguments\n  ${parsed.errors.join('\n  ')}`);
  process.exit(2);
}
const o = parsed.options;

const outDir = o.out ?? join('experiments', 'v0', 'out', defaultV02OutName(o.seed, o.smoke, new Date()));
const outError = outDirError(o, existsSync(outDir) && readdirSync(outDir).length > 0);
if (outError !== null) {
  console.error(`run-v02: "${outDir}": ${outError}`);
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
  `config: seed ${cfg.seed}, styles ${cfg.styles.join(',')}, ${cfg.playersPerStyle} players/style x 2 noise levels, ` +
    `${cfg.runsPerPlayer} runs/player, ${cfg.runsPerSession} runs/session, cap ${cfg.runCapMs / 1000} s/run${o.full ? ' (FULL RUN)' : ''}`,
);

const started = Date.now();
let lastLog = started;
const records = playAllPlayers(cfg, (done, total) => {
  const now = Date.now();
  if (done === total || now - lastLog >= 10_000) {
    lastLog = now;
    console.log(`  players ${done}/${total} (${Math.round((now - started) / 1000)} s)`);
  }
});
const playedMs = Date.now() - started;
const prng = createPrng(mixSeed(cfg.seed, STREAM_ANALYSIS_V02));
const { results, tables } = evaluateV02(records, cfg, () => prng.next());
const elapsedMs = Date.now() - started;

const files = buildV02Report({
  cfg,
  gameVersion: GAME_VERSION,
  generatedAtIso: new Date().toISOString(),
  elapsedMs,
  records,
  results,
  tables,
  reviewedBefore: o.reviewedBefore,
});

mkdirSync(outDir, { recursive: true });
for (const [name, text] of Object.entries(files)) writeFileSync(join(outDir, name), text, 'utf8');

console.log(`V0.2 report written to ${outDir}`);
console.log(`elapsed: ${elapsedMs} ms (play ${playedMs} ms, analysis ${elapsedMs - playedMs} ms; ${records.length} players)`);
for (const r of results) console.log(`  ${r.id}: ${r.verdict}`);

const checks = checkRecords(records, cfg);
if (checks.short.length > 0) console.warn(`players with fewer runs of evidence (excluded, counted in the report):\n  ${checks.short.join('\n  ')}`);
if (checks.failures.length > 0) {
  console.error(`RECORD CHECKS FAILED:\n  ${checks.failures.join('\n  ')}`);
  process.exit(1);
}
console.log('record checks: all ok');
