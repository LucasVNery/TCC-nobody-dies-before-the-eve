// src/experiments/preditor/report.ts
// Markdown report (in Portuguese) of the offline predictor evaluation. PURE: no clock, no I/O.
// Never prints NaN/Infinity: an undefined value is written as '—'. Decimals use a point, like the hypothesis
// details produced by evaluate.ts.
import { meanOf, type StepScore } from '../../predictor/prequential';
import { expectedCalibrationError, reliabilityBins } from '../../predictor/scoring';
import { STYLE_IDS, type StyleId } from '../v0/styles';
import type { HypothesisReport, ModelSet, PlayerResult } from './evaluate';
import { P3_STYLE, PREDITOR_HYPOTHESES } from './hypotheses';

export interface PreditorReportMeta {
  seed: number;
  gameVersion: string;
  smoke: boolean;
  /** Runs per player of the configuration (columns of the run curve); derived from the data when absent. */
  runsPerPlayer?: number;
}

const DASH = '—';

function num(x: number | null | undefined, digits = 3): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return DASH;
  const s = x.toFixed(digits);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
}

const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

/** Mean over steps, or null (shown as a dash) when there is no step. */
function meanOrNull(steps: readonly StepScore[], pick: (s: StepScore) => number): number | null {
  return steps.length === 0 ? null : meanOf(steps, pick);
}

const hit1 = (s: StepScore): number => (s.top1Hit ? 1 : 0);

function pooled(results: readonly PlayerResult[], model: keyof ModelSet): StepScore[] {
  const out: StepScore[] = [];
  for (const r of results) out.push(...r.scores[model]);
  return out;
}

function ece(steps: readonly StepScore[]): number | null {
  if (steps.length === 0) return null;
  return expectedCalibrationError(steps.map((s) => ({ confidence: s.confidence, correct: s.top1Hit })));
}

/** Styles present in the results, in STYLE_IDS order. */
function stylesOf(results: readonly PlayerResult[]): StyleId[] {
  const present = new Set(results.map((r) => r.styleId));
  return STYLE_IDS.filter((s) => present.has(s));
}

function styleRow(style: StyleId, rs: readonly PlayerResult[]): string {
  const a = pooled(rs, 'baselineA');
  const b = pooled(rs, 'baselineB');
  const n = pooled(rs, 'ngram');
  const d = pooled(rs, 'ngramDecay');
  const decisions = rs.reduce((acc, r) => acc + r.decisions, 0);
  const name = style === P3_STYLE ? `**${style}** (controle negativo)` : style;
  return (
    `| ${name} | ${rs.length} | ${decisions} | ${num(meanOrNull(a, hit1))} | ${num(meanOrNull(b, hit1))} | ` +
    `${num(meanOrNull(n, hit1))} | ${num(meanOrNull(d, hit1))} | ${num(meanOrNull(n, (s) => s.logLoss))} | ` +
    `${num(meanOrNull(n, (s) => s.brier))} | ${num(ece(n))} |`
  );
}

export function buildReport(
  results: readonly PlayerResult[],
  reports: readonly HypothesisReport[],
  meta: PreditorReportMeta,
): string {
  const L: string[] = [];
  const styles = stylesOf(results);
  const byStyle = (s: StyleId): PlayerResult[] => results.filter((r) => r.styleId === s);
  const totalDecisions = results.reduce((acc, r) => acc + r.decisions, 0);

  L.push('# Avaliação offline do preditor (5b-1)');
  L.push('');
  if (meta.smoke) {
    L.push(
      '> **ATENÇÃO: execução `--smoke`.** Os números abaixo são uma verificação descritiva do encanamento ' +
        '(o harness roda, todo número é finito, P1–P6 são calculadas). **Não são resultado** e não confirmam nem refutam hipótese alguma.',
    );
    L.push('');
  }
  L.push('## Meta');
  L.push('');
  L.push(`- Semente: ${meta.seed}`);
  L.push(`- Versão do jogo: ${meta.gameVersion}`);
  L.push(`- Smoke: ${meta.smoke ? 'sim' : 'não'}`);
  L.push(`- Jogadores: ${results.length}; decisões no total: ${totalDecisions}`);
  L.push(`- Estilos: ${styles.length > 0 ? styles.join(', ') : DASH}`);
  if (meta.runsPerPlayer !== undefined) L.push(`- Runs por jogador: ${meta.runsPerPlayer}`);
  L.push('- Ruído do humanizador: normal; sem sala do chefe; avaliação prequencial (prever, pontuar, depois observar).');
  L.push('');

  L.push('## Limitações conhecidas');
  L.push('');
  L.push('- Agentes sintéticos **estacionários e sem aprendizado**: validade entre agentes não é validade em humanos.');
  L.push('- Limiares de P1–P6 são **provisórios** (propostos na spec, a confirmar pelo autor).');
  L.push('- O veredito de P1 usa **só a linha de base A**; a diferença contra a linha B aparece como informação (`diffB.*`).');
  L.push('');

  // ---------------------------------------------------------------- per-style table
  L.push('## Desempenho por estilo');
  L.push('');
  L.push(
    'Médias sobre todos os passos dos jogadores do estilo. A = mais frequente; B = repete o último; ' +
      'log-loss, Brier e ECE (10 faixas) são do N-grama sem decaimento.',
  );
  L.push('');
  L.push('| Estilo | Jogadores | Decisões | top-1 A | top-1 B | top-1 N-grama | top-1 N-grama c/ decaimento | log-loss | Brier | ECE |');
  L.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const s of styles) if (s !== P3_STYLE) L.push(styleRow(s, byStyle(s)));
  if (styles.length === 0) L.push(`| ${DASH} | 0 | 0 | ${DASH} | ${DASH} | ${DASH} | ${DASH} | ${DASH} | ${DASH} | ${DASH} |`);
  L.push('');

  L.push(`### Controle negativo: \`${P3_STYLE}\``);
  L.push('');
  L.push(
    `> No estilo **${P3_STYLE}** o N-grama **não** deve superar a linha A por margem relevante (P3). ` +
      'Se superar, suspeitar de vazamento (o preditor vê o futuro) ou erro de medida.',
  );
  L.push('');
  L.push('| Estilo | Jogadores | Decisões | top-1 A | top-1 B | top-1 N-grama | top-1 N-grama c/ decaimento | log-loss | Brier | ECE |');
  L.push('|---|---|---|---|---|---|---|---|---|---|');
  L.push(styleRow(P3_STYLE, byStyle(P3_STYLE)));
  L.push('');

  // ---------------------------------------------------------------- run curve
  // Column k = the k-th distinct run_idx that has steps, per player (empty runs take no ordinal).
  const ordinalSteps = (rs: readonly PlayerResult[]): Array<{ ord: number; step: StepScore }> => {
    const out: Array<{ ord: number; step: StepScore }> = [];
    for (const r of rs) {
      const order = [...new Set(r.scores.ngram.map((st) => st.runIdx))].sort((x, y) => x - y);
      for (const st of r.scores.ngram) out.push({ ord: order.indexOf(st.runIdx) + 1, step: st });
    }
    return out;
  };
  let maxRun = 0;
  for (const { ord } of ordinalSteps(results)) maxRun = Math.max(maxRun, ord);
  if (meta.runsPerPlayer !== undefined) maxRun = meta.runsPerPlayer;
  L.push('## Curva top-1 do N-grama × índice de run');
  L.push('');
  L.push(
    'Run k = k-ésima run do jogador que tem decisões (ordinal entre as runs de evidência; runs vazias não contam e não deslocam as colunas). ' +
      'Acurácia sobre todos os passos daquela run nos jogadores do estilo; — onde nenhum jogador tem a k-ésima run.',
  );
  L.push('');
  if (maxRun === 0) {
    L.push(`${DASH} (sem passos)`);
  } else {
    const runs = Array.from({ length: maxRun }, (_, i) => i + 1);
    L.push(`| Estilo | ${runs.map((k) => `run ${k}`).join(' | ')} |`);
    L.push(`|---|${runs.map(() => '---').join('|')}|`);
    for (const s of styles) {
      const steps = ordinalSteps(byStyle(s));
      const cells = runs.map((k) => num(meanOrNull(steps.filter((x) => x.ord === k).map((x) => x.step), hit1)));
      L.push(`| ${s === P3_STYLE ? `**${s}**` : s} | ${cells.join(' | ')} |`);
    }
  }
  L.push('');

  // ---------------------------------------------------------------- reliability
  const allNgram = pooled(results, 'ngram');
  L.push('## Confiabilidade do N-grama (todos os jogadores agregados)');
  L.push('');
  L.push(`ECE agregado (10 faixas): ${num(ece(allNgram))}; passos: ${allNgram.length}.`);
  L.push('');
  L.push('| Faixa de confiança | Passos | Confiança média | Acurácia top-1 |');
  L.push('|---|---|---|---|');
  for (const b of reliabilityBins(allNgram.map((s) => ({ confidence: s.confidence, correct: s.top1Hit })))) {
    const conf = b.n > 0 ? num(b.meanConfidence) : DASH;
    const acc = b.n > 0 ? num(b.accuracy) : DASH;
    L.push(`| [${num(b.lo, 1)}, ${num(b.hi, 1)}) | ${b.n} | ${conf} | ${acc} |`);
  }
  L.push('');

  // ---------------------------------------------------------------- hypotheses
  L.push('## Hipóteses P1–P6');
  L.push('');
  if (meta.smoke) {
    L.push('> Execução `--smoke`: os vereditos abaixo só mostram que o avaliador roda; **não são resultado**.');
    L.push('');
  }
  L.push('| Id | Pergunta | Critério | Veredito | Detalhe |');
  L.push('|---|---|---|---|---|');
  for (const h of PREDITOR_HYPOTHESES) {
    const r = reports.find((x) => x.id === h.id);
    const verdict = r ? `**${r.verdict}**` : 'ausente';
    const detail = r ? r.detail : DASH;
    L.push(`| ${h.id} | ${cell(h.question)} | ${cell(h.criterion)} | ${verdict} | ${cell(detail).replace(/NaN/g, DASH)} |`);
  }
  L.push('');

  return L.join('\n');
}
