// src/experiments/v02/cliArgs.ts
// Pure parsing and validation of the V0.2 command line (no node:*, no process, no clock); same rules as the
// V0 one (src/experiments/v0/cliArgs.ts). tools/run-v02.ts is the only caller and does the I/O.
import { DEFAULT_V02, V02_OFFICIAL_SEED } from './config';
import { STYLE_IDS, type StyleId } from '../v0/styles';

export interface V02Options {
  styles: StyleId[];
  playersPerStyle: number;
  runs: number;
  runsPerSession: number;
  capMs: number;
  seed: number;
  /** null: default folder under experiments/v0/out/. */
  out: string | null;
  /** null: not informed. */
  reviewedBefore: boolean | null;
  smoke: boolean;
  full: boolean;
  force: boolean;
}

export type V02Parse = { ok: true; options: V02Options } | { ok: false; errors: string[] };

/** Smoke preset: tiny, on a seed that is never an experiment's. */
export const V02_SMOKE = {
  styles: ['bloqueador', 'evasivo'] as StyleId[],
  playersPerStyle: 4,
  runs: 5,
  capMs: 60_000,
  seed: 4242,
};

/** Seeds of earlier experiments (V0 pilot, V0.1 official): never reused by the V0.2. */
export const FORBIDDEN_SEEDS: readonly number[] = [20261019, 20261105];

/** A cross-fit by parity needs at least one even and one odd replicate per style (Task 2 finding m1). */
export const MIN_PLAYERS_PER_STYLE = 2;

const VALUE_FLAGS = ['styles', 'players', 'runs', 'runs-per-session', 'cap-ms', 'seed', 'out', 'reviewed-before'] as const;
const BOOL_FLAGS = ['smoke', 'full', 'force'] as const;
/** Parameters frozen by the pre-registration: a --full run never overrides them. */
const FROZEN_FLAGS = ['styles', 'players', 'runs', 'runs-per-session', 'cap-ms'] as const;

export function parseV02Args(argv: readonly string[]): V02Parse {
  const errors: string[] = [];
  const values = new Map<string, string>();
  const bools = new Set<string>();

  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--')) {
      errors.push(`unexpected argument "${tok}" (flags start with --)`);
      continue;
    }
    if (tok.includes('=')) {
      errors.push(`"${tok}": the --flag=value form is not supported; write --flag value`);
      continue;
    }
    const name = tok.slice(2);
    if ((BOOL_FLAGS as readonly string[]).includes(name)) {
      if (bools.has(name)) errors.push(`--${name} given twice`);
      bools.add(name);
    } else if ((VALUE_FLAGS as readonly string[]).includes(name)) {
      if (values.has(name)) errors.push(`--${name} given twice`);
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) {
        errors.push(`--${name} needs a value`);
      } else {
        values.set(name, v);
        i++;
      }
    } else {
      errors.push(`unknown argument "${tok}"`);
    }
  }

  const smoke = bools.has('smoke');
  const full = bools.has('full');
  const force = bools.has('force');

  const num = (name: string, fallback: number, min: number): number => {
    const v = values.get(name);
    if (v === undefined) return fallback;
    const n = Number(v);
    if (!/^\d+$/.test(v) || !Number.isSafeInteger(n) || n < min) {
      errors.push(`--${name} must be an integer >= ${min} (got "${v}")`);
      return fallback;
    }
    return n;
  };

  let styles: StyleId[] = smoke ? [...V02_SMOKE.styles] : [...DEFAULT_V02.styles];
  const stylesRaw = values.get('styles');
  if (stylesRaw !== undefined) {
    const ids = stylesRaw.split(',').map((s) => s.trim());
    if (ids.some((s) => s === '')) {
      errors.push('--styles must be a non-empty comma-separated list without empty entries');
    } else {
      const unknown = ids.filter((s) => !(STYLE_IDS as readonly string[]).includes(s));
      if (unknown.length > 0) errors.push(`unknown style(s) ${unknown.join(', ')}; valid: ${STYLE_IDS.join(', ')}`);
      const dup = ids.filter((s, i) => ids.indexOf(s) !== i);
      if (dup.length > 0) errors.push(`duplicate style(s) in --styles: ${[...new Set(dup)].join(', ')}`);
      if (unknown.length === 0 && dup.length === 0) styles = ids as StyleId[];
    }
  }

  const reviewedRaw = values.get('reviewed-before');
  let reviewedBefore: boolean | null = null;
  if (reviewedRaw !== undefined) {
    if (reviewedRaw === 'yes') reviewedBefore = true;
    else if (reviewedRaw === 'no') reviewedBefore = false;
    else errors.push(`--reviewed-before must be yes or no (got "${reviewedRaw}")`);
  }

  const seed = num('seed', smoke ? V02_SMOKE.seed : DEFAULT_V02.seed, 0);
  const options: V02Options = {
    styles,
    playersPerStyle: num('players', smoke ? V02_SMOKE.playersPerStyle : DEFAULT_V02.playersPerStyle, MIN_PLAYERS_PER_STYLE),
    runs: num('runs', smoke ? V02_SMOKE.runs : DEFAULT_V02.runsPerPlayer, 1),
    runsPerSession: num('runs-per-session', DEFAULT_V02.runsPerSession, 1),
    capMs: num('cap-ms', smoke ? V02_SMOKE.capMs : DEFAULT_V02.runCapMs, 1),
    seed,
    out: values.get('out') ?? null,
    reviewedBefore,
    smoke,
    full,
    force,
  };
  if (values.has('out') && values.get('out') === '') errors.push('--out must not be empty');

  if (FORBIDDEN_SEEDS.includes(seed)) {
    errors.push(`seed ${seed} belongs to the V0/V0.1 experiments and is never reused by the V0.2`);
  }
  const isFullSeed = seed === V02_OFFICIAL_SEED;
  if (smoke && full) {
    errors.push('--smoke and --full exclude each other');
  } else if (isFullSeed && smoke) {
    errors.push(`--smoke never runs with the pre-registered seed ${V02_OFFICIAL_SEED}`);
  } else if (isFullSeed) {
    const missing: string[] = [];
    if (!full) missing.push('--full');
    if (reviewedBefore === null) missing.push('--reviewed-before yes|no');
    if (missing.length > 0) {
      errors.push(
        `seed ${V02_OFFICIAL_SEED} is the pre-registered FULL run; it requires ${missing.join(' and ')}. ` +
          'For a trial run use --smoke or another --seed.',
      );
    }
    const overridden = FROZEN_FLAGS.filter((f) => values.has(f));
    if (full && overridden.length > 0) {
      errors.push(`the pre-registered FULL run uses the frozen parameters; remove ${overridden.map((f) => `--${f}`).join(', ')}`);
    }
  } else if (full) {
    errors.push(`--full is only for the pre-registered seed ${V02_OFFICIAL_SEED}`);
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, options };
}

/** The --out guard (the CLI checks the folder on disk): a folder with content needs --force. */
export function outDirError(options: V02Options, hasContent: boolean): string | null {
  return hasContent && !options.force ? 'output folder is not empty; use --force to overwrite or choose another --out' : null;
}

/** Default output folder name from LOCAL date and time: yyyy-mm-dd-HHMM-v02-seed<seed>[-smoke]. */
export function defaultV02OutName(seed: number, smoke: boolean, now: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
  return `${stamp}-v02-seed${seed}${smoke ? '-smoke' : ''}`;
}
