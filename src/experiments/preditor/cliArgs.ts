// src/experiments/preditor/cliArgs.ts
// Pure parsing and validation of the predictor-evaluation command line (no node:*, no process, no clock); same
// format and messages as src/experiments/v02/cliArgs.ts. tools/run-preditor.ts is the only caller and does the I/O.
import { STYLE_IDS, type StyleId } from '../v0/styles';
import { DEFAULT_PREDITOR, PREDITOR_FORBIDDEN_SEEDS, PREDITOR_SMOKE } from './config';

export interface PreditorOptions {
  styles: StyleId[];
  playersPerStyle: number;
  runs: number;
  runsPerSession: number;
  capMs: number;
  seed: number;
  /** null: default folder under experiments/preditor/out/. */
  out: string | null;
  smoke: boolean;
  force: boolean;
}

export type PreditorParse = { ok: true; options: PreditorOptions } | { ok: false; errors: string[] };

const VALUE_FLAGS = ['styles', 'players', 'runs', 'runs-per-session', 'cap-ms', 'seed', 'out'] as const;
const BOOL_FLAGS = ['smoke', 'force'] as const;

export function parsePreditorArgs(argv: readonly string[]): PreditorParse {
  const errors: string[] = [];
  const values = new Map<string, string>();
  const bools = new Set<string>();

  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i]!;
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

  let styles: StyleId[] = smoke ? [...PREDITOR_SMOKE.styles] : [...DEFAULT_PREDITOR.styles];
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

  const seed = num('seed', smoke ? PREDITOR_SMOKE.seed : DEFAULT_PREDITOR.seed, 0);
  const options: PreditorOptions = {
    styles,
    playersPerStyle: num('players', smoke ? PREDITOR_SMOKE.playersPerStyle : DEFAULT_PREDITOR.playersPerStyle, 1),
    runs: num('runs', smoke ? PREDITOR_SMOKE.runs : DEFAULT_PREDITOR.runsPerPlayer, 1),
    runsPerSession: num('runs-per-session', smoke ? PREDITOR_SMOKE.runsPerSession : DEFAULT_PREDITOR.runsPerSession, 1),
    capMs: num('cap-ms', DEFAULT_PREDITOR.runCapMs, 1),
    seed,
    out: values.get('out') ?? null,
    smoke,
    force,
  };
  if (values.has('out') && values.get('out') === '') errors.push('--out must not be empty');

  if (PREDITOR_FORBIDDEN_SEEDS.includes(seed)) {
    errors.push(`seed ${seed} belongs to the V0/V0.1/V0.2 experiments and is never reused by the predictor evaluation`);
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, options };
}

/** The --out guard (the CLI checks the folder on disk): a folder with content needs --force. */
export function outDirError(options: PreditorOptions, hasContent: boolean): string | null {
  return hasContent && !options.force ? 'output folder is not empty; use --force to overwrite or choose another --out' : null;
}

/** Default output folder name from LOCAL date and time: yyyy-mm-dd-HHMM-preditor-seed<seed>[-smoke]. */
export function defaultPreditorOutName(seed: number, smoke: boolean, now: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
  return `${stamp}-preditor-seed${seed}${smoke ? '-smoke' : ''}`;
}
