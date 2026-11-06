import { describe, it, expect } from 'vitest';
import { createPrng } from '../../core/prng';
import type { ProfileReading } from '../../profile/profileReading';
import { PROFILE_SKILLS } from '../../profile/profileView';
import { STYLE_IDS, type StyleId } from '../v0/styles';
import type { WindowValue } from '../v0/windowValues';
import { DEFAULT_V02, type V02Config } from './config';
import { evaluateV02 } from './evaluate';
import { V02_HYPOTHESES, type V02Result } from './hypotheses';
import type { PlayerRecord } from './playerRecord';
import { buildV02Report } from './report';

// 7 styles x 10 players, separable on dimension 1; a few run windows; no double-noise players (V6 indefinida).
const cfg: V02Config = { ...DEFAULT_V02, seed: 4242, playersPerStyle: 10, runsPerPlayer: 12 };

function profile(d1: number): ProfileReading[] {
  return PROFILE_SKILLS.map((skill, i) => ({
    skill,
    clock: 'trait',
    domain: i === 0 ? d1 : 0.5,
    confidence: 0.9,
    exposure: 20,
    status: 'defined',
  }));
}

function records(): PlayerRecord[] {
  const out: PlayerRecord[] = [];
  STYLE_IDS.forEach((styleId, si) => {
    for (let replicate = 0; replicate < cfg.playersPerStyle; replicate++) {
      const runWindows: WindowValue[] = Array.from({ length: 3 }, (_, runIdx) => ({
        runIdx,
        roomIdx: null,
        skill: 'punish',
        domain: 0.5 + 0.01 * runIdx,
        confidence: 0.8,
        sampleSize: si + runIdx,
      }));
      out.push({
        styleId,
        replicate,
        noise: 'normal',
        runsOfEvidence: cfg.runsPerPlayer,
        readings: Array.from({ length: cfg.runsPerPlayer }, () => profile(si * 0.15)),
        runWindows,
      });
    }
  });
  return out;
}

function build(results?: (r: V02Result[]) => V02Result[], reviewedBefore: boolean | null = null, at = '2026-11-05T10:00:00.000Z') {
  const recs = records();
  const p = createPrng(4242);
  const ev = evaluateV02(recs, cfg, () => p.next());
  return buildV02Report({
    cfg,
    gameVersion: '0.0.7',
    generatedAtIso: at,
    elapsedMs: 1234,
    records: recs,
    results: results ? results(ev.results) : ev.results,
    tables: ev.tables,
    reviewedBefore,
  });
}

describe('buildV02Report', () => {
  const files = build();
  const md = files['relatorio.md'];

  it('writes exactly the six files', () => {
    expect(Object.keys(files).sort()).toEqual(
      ['confusao.csv', 'convergencia.csv', 'correlacoes.csv', 'curva_precoce.csv', 'hipoteses.csv', 'relatorio.md'].sort(),
    );
  });

  it('starts by saying it is a validation by simulation, not in humans', () => {
    const head = md.split('\n').slice(0, 4).join('\n');
    expect(head).toContain('validação por simulação, não em humanos');
  });

  it('has the nine V1-V9 rows with verdict and criterion', () => {
    for (const h of V02_HYPOTHESES) {
      const row = md.split('\n').find((l) => l.startsWith(`| ${h.id} |`));
      expect(row, h.id).toBeDefined();
      expect(row).toContain(h.criterion.replace(/\|/g, '\\|')); // pipes escaped in the table
      expect(row).toMatch(/confirmada|refutada|indefinida/);
    }
    expect(md.split('\n').find((l) => l.startsWith('| V6 |'))).toContain('indefinida');
  });

  it('prints the 7x7 confusion matrix', () => {
    const section = md.slice(md.indexOf('## Matriz de confusão'));
    const rows = section.split('\n').filter((l) => STYLE_IDS.some((s) => l.startsWith(`| ${s} |`)));
    expect(rows.slice(0, 7)).toHaveLength(7);
    for (const r of rows.slice(0, 7)) expect(r.split('|').length - 2).toBe(8);
    const lines = files['confusao.csv'].trim().split('\n');
    expect(lines).toHaveLength(8);
    expect(lines[0]).toBe(`verdadeiro,${STYLE_IDS.join(',')}`);
    expect(lines[1]).toBe('agressivo,10,0,0,0,0,0,0');
  });

  it('carries the limitations of spec section 9 and the pipeline-check note', () => {
    expect(md).toContain('política estacionária');
    expect(md).toContain('não é validade em humanos');
    expect(md).toContain('deliberadamente simples');
    expect(md).toContain('dimensão 7');
    expect(md).toContain('verificações de pipeline da V0.1 não se aplicam');
  });

  it('says when the author review was not informed', () => {
    expect(md).toContain('revisão do autor não informada');
    expect(build(undefined, true)['relatorio.md']).not.toContain('revisão do autor não informada');
  });

  it('V9 failure blocks the closure declaration', () => {
    expect(md).toContain('condição do autor (V9) satisfeita');
    const blocked = build((rs) => rs.map((r) => (r.id === 'V9' ? { ...r, verdict: 'refutada' as const } : r)))['relatorio.md'];
    expect(blocked).toContain('o fechamento não é declarado');
    const undef = build((rs) => rs.map((r) => (r.id === 'V9' ? { ...r, verdict: 'indefinida' as const } : r)))['relatorio.md'];
    expect(undef).toContain('o fechamento não pode ser declarado');
  });

  it('CSVs use a decimal point and an empty cell for undefined values', () => {
    const lines = files['hipoteses.csv'].trim().split('\n');
    expect(lines[0]).toBe('id,verdict,value,lo,hi,criterion,detail');
    expect(lines.find((l) => l.startsWith('V1,'))).toMatch(/^V1,confirmada,1\.000,,,/);
    expect(lines.find((l) => l.startsWith('V6,'))).toMatch(/^V6,indefinida,,,,/);
    expect(files['curva_precoce.csv']).toContain('10,70,1.000');
    expect(files['correlacoes.csv'].split('\n')[0]).toBe('a,b,n,rho,within_style_mean,styles_used');
    expect(files['convergencia.csv'].split('\n')[0]).toBe('skill,style,players,median,never');
    for (const text of Object.values(files)) {
      expect(text).not.toMatch(/NaN|Infinity|undefined/);
    }
    expect(md).toContain('1,000');
  });

  it('is deterministic except for the "Gerado em" line', () => {
    const other = build(undefined, null, '2027-01-01T00:00:00.000Z');
    const strip = (s: string): string =>
      s
        .split('\n')
        .filter((l) => !l.includes('Gerado em'))
        .join('\n');
    for (const name of Object.keys(files)) expect(strip(other[name]), name).toBe(strip(files[name]));
    expect(other['relatorio.md']).not.toBe(md);
  });
});
