// src/experiments/preditor/report.ts
// Markdown report (in Portuguese) of the offline predictor evaluation, one section per target: primary = player
// response class given the known context (amendment of 2026-11-09), secondary = full symbol (5b-1).
// PURE: no clock, no I/O. Never prints NaN/Infinity: an undefined value is written as '—'. Decimals use a point,
// like the hypothesis details produced by evaluate.ts.
import { meanOf, type StepScore } from '../../predictor/prequential';
import { brierDecomposition, expectedCalibrationError, reliabilityBins } from '../../predictor/scoring';
import { STYLE_IDS, type StyleId } from '../v0/styles';
import type { EvalTarget, HypothesisReport, PlayerResult } from './evaluate';
import { P3_STYLE, PREDITOR_HYPOTHESES, PREDITOR_HYPOTHESES_SIMBOLO } from './hypotheses';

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

function pooled(results: readonly PlayerResult[], model: string): StepScore[] {
  const out: StepScore[] = [];
  for (const r of results) out.push(...(r.scores[model] ?? []));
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

/** Per-target layout: which score list is which column. `main` is the n-gram used for log-loss/Brier/ECE/curve. */
interface TargetLayout {
  target: EvalTarget;
  title: string;
  note: string;
  main: string;
  columns: ReadonlyArray<{ label: string; key: string }>;
}

const LAYOUTS: readonly TargetLayout[] = [
  {
    target: 'resposta',
    title: 'Alvo primário: classe de resposta dado o contexto',
    note:
      'Emenda ao pré-registro de 2026-11-09 (spec, seção 12): o alvo é a classe de resposta do jogador (9 classes); a faixa de distância ' +
      'e a fase do inimigo são contexto conhecido, não parte do que se prevê. Comparadores: A_ctx = classe mais frequente dado o contexto; ' +
      'A global = classe mais frequente sem contexto; B = repete a última classe. Cancelamentos por move/dash ficam fora do alvo; ' +
      'esquiva conta como tentativa (player.dodge), bloqueio/aparo/recuo como desfecho (player.defense), com o contexto do enemy.attack_start do mesmo ataque; recuo de janela que já tem esquiva é descartado.',
    main: 'ngramCtx',
    columns: [
      { label: 'A_ctx', key: 'baselineACtx' },
      { label: 'A global', key: 'baselineAGlobal' },
      { label: 'B', key: 'baselineB' },
      { label: 'N-grama de contexto', key: 'ngramCtx' },
      { label: 'N-grama de contexto c/ decaimento', key: 'ngramCtxDecay' },
    ],
  },
  {
    target: 'simbolo',
    title: 'Alvo secundário: símbolo completo (5b-1)',
    note: 'Alvo original do 5b-1 (símbolo completo, sem contexto separado), mantido como secundário. Comparadores: A = símbolo mais frequente; B = repete o último.',
    main: 'ngram',
    columns: [
      { label: 'A', key: 'baselineA' },
      { label: 'B', key: 'baselineB' },
      { label: 'N-grama', key: 'ngram' },
      { label: 'N-grama c/ decaimento', key: 'ngramDecay' },
    ],
  },
];

function tableHeader(lay: TargetLayout): [string, string] {
  const all = ['Estilo', 'Jogadores', 'Decisões', ...lay.columns.map((c) => `top-1 ${c.label}`), 'log-loss', 'Brier', 'ECE'];
  return [`| ${all.join(' | ')} |`, `|${all.map(() => '---').join('|')}|`];
}

function styleRow(lay: TargetLayout, style: StyleId, rs: readonly PlayerResult[]): string {
  const main = pooled(rs, lay.main);
  const decisions = rs.reduce((acc, r) => acc + r.decisions, 0);
  const name = style === P3_STYLE ? `**${style}** (controle negativo)` : style;
  const hits = lay.columns.map((c) => num(meanOrNull(pooled(rs, c.key), hit1)));
  return (
    `| ${name} | ${rs.length} | ${decisions} | ${hits.join(' | ')} | ${num(meanOrNull(main, (s) => s.logLoss))} | ` +
    `${num(meanOrNull(main, (s) => s.brier))} | ${num(ece(main))} |`
  );
}

function targetSection(
  lay: TargetLayout,
  all: readonly PlayerResult[],
  reports: readonly HypothesisReport[],
  meta: PreditorReportMeta,
): string[] {
  const L: string[] = [];
  const results = all.filter((r) => r.target === lay.target);
  const styles = stylesOf(results);
  const byStyle = (s: StyleId): PlayerResult[] => results.filter((r) => r.styleId === s);
  const totalDecisions = results.reduce((acc, r) => acc + r.decisions, 0);

  L.push(`## ${lay.title}`);
  L.push('');
  L.push(`> ${lay.note}`);
  L.push('');
  L.push(`Jogadores: ${results.length}; decisões neste alvo: ${totalDecisions}.`);
  L.push('');

  L.push('### Desempenho por estilo');
  L.push('');
  L.push('Médias sobre todos os passos dos jogadores do estilo; log-loss, Brier e ECE (10 faixas) são do N-grama sem decaimento.');
  L.push('');
  const [h1, h2] = tableHeader(lay);
  L.push(h1, h2);
  const regular = styles.filter((s) => s !== P3_STYLE);
  for (const s of regular) L.push(styleRow(lay, s, byStyle(s)));
  if (regular.length === 0) {
    L.push(`| ${DASH} | 0 | 0 | ${lay.columns.map(() => DASH).join(' | ')} | ${DASH} | ${DASH} | ${DASH} |`);
  }
  L.push('');

  L.push(`### Controle negativo: \`${P3_STYLE}\``);
  L.push('');
  L.push(
    `> No estilo **${P3_STYLE}** o N-grama **não** deve superar o comparador de controle por margem relevante (P3). ` +
      'Se superar, suspeitar de vazamento (o preditor vê o futuro) ou erro de medida.',
  );
  L.push('');
  L.push(h1, h2);
  L.push(styleRow(lay, P3_STYLE, byStyle(P3_STYLE)));
  L.push('');

  // Column k = the k-th distinct run_idx that has steps, per player (empty runs take no ordinal).
  const ordinalSteps = (rs: readonly PlayerResult[]): Array<{ ord: number; step: StepScore }> => {
    const out: Array<{ ord: number; step: StepScore }> = [];
    for (const r of rs) {
      const mainSteps = r.scores[lay.main] ?? [];
      const order = [...new Set(mainSteps.map((st) => st.runIdx))].sort((x, y) => x - y);
      for (const st of mainSteps) out.push({ ord: order.indexOf(st.runIdx) + 1, step: st });
    }
    return out;
  };
  let maxRun = 0;
  for (const { ord } of ordinalSteps(results)) maxRun = Math.max(maxRun, ord);
  if (meta.runsPerPlayer !== undefined) maxRun = meta.runsPerPlayer;
  L.push('### Curva top-1 do N-grama × índice de run');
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

  L.push('### Métricas descritivas (não entram em P1–P6)');
  L.push('');
  L.push(
    'Decomposição de Murphy do Brier binário do top-1 do N-grama (Brier ≈ confiabilidade − resolução + incerteza; ' +
      'confiabilidade menor é melhor, resolução maior é melhor), pooled por estilo.' +
      (lay.target === 'resposta'
        ? ' Entropias empíricas (bits) das decisões de cada jogador, mediana por estilo: H(R) da classe de resposta, ' +
          'H(R|C) dada o contexto; H(R) − H(R|C) é o quanto o contexto sozinho já explica.'
        : ''),
  );
  L.push('');
  const withEntropy = lay.target === 'resposta';
  L.push(`| Estilo | Brier | Confiabilidade | Resolução | Incerteza |${withEntropy ? ' H(R) | H(R dado C) | H(R) − H(R dado C) |' : ''}`);
  L.push(`|---|---|---|---|---|${withEntropy ? '---|---|---|' : ''}`);
  for (const s of styles) {
    const rs = byStyle(s);
    const d = brierDecomposition(pooled(rs, lay.main).map((st) => ({ confidence: st.confidence, correct: st.top1Hit })));
    let ent = '';
    if (withEntropy) {
      const med = (xs: number[]): number | null => {
        if (xs.length === 0) return null;
        const a = [...xs].sort((x, y) => x - y);
        const m = Math.floor(a.length / 2);
        return a.length % 2 === 1 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
      };
      const es = rs.flatMap((r) => (r.entropy ? [r.entropy] : []));
      const h = med(es.map((e) => e.h));
      const hc = med(es.map((e) => e.hCond));
      ent = ` ${num(h)} | ${num(hc)} | ${h === null || hc === null ? DASH : num(h - hc)} |`;
    }
    L.push(`| ${s === P3_STYLE ? `**${s}**` : s} | ${num(d.brier)} | ${num(d.reliability)} | ${num(d.resolution)} | ${num(d.uncertainty)} |${ent}`);
  }
  L.push('');

  const allMain = pooled(results, lay.main);
  L.push('### Confiabilidade do N-grama (todos os jogadores agregados)');
  L.push('');
  L.push(`ECE agregado (10 faixas): ${num(ece(allMain))}; passos: ${allMain.length}.`);
  L.push('');
  L.push('| Faixa de confiança | Passos | Confiança média | Acurácia top-1 |');
  L.push('|---|---|---|---|');
  for (const b of reliabilityBins(allMain.map((s) => ({ confidence: s.confidence, correct: s.top1Hit })))) {
    const conf = b.n > 0 ? num(b.meanConfidence) : DASH;
    const acc = b.n > 0 ? num(b.accuracy) : DASH;
    L.push(`| [${num(b.lo, 1)}, ${num(b.hi, 1)}) | ${b.n} | ${conf} | ${acc} |`);
  }
  L.push('');

  L.push('### Hipóteses P1–P6');
  L.push('');
  if (meta.smoke) {
    L.push('> Execução `--smoke`: os vereditos abaixo só mostram que o avaliador roda; **não são resultado**.');
    L.push('');
  }
  L.push('| Id | Pergunta | Critério | Veredito | Detalhe |');
  L.push('|---|---|---|---|---|');
  for (const h of lay.target === 'resposta' ? PREDITOR_HYPOTHESES : PREDITOR_HYPOTHESES_SIMBOLO) {
    const r = reports.find((x) => x.id === h.id);
    const verdict = r ? `**${r.verdict}**` : 'ausente';
    const detail = r ? r.detail : DASH;
    L.push(`| ${h.id} | ${cell(h.question)} | ${cell(h.criterion)} | ${verdict} | ${cell(detail).replace(/NaN/g, DASH)} |`);
  }
  L.push('');
  return L;
}

export function buildReport(
  results: readonly PlayerResult[],
  reportsByTarget: Readonly<Record<EvalTarget, readonly HypothesisReport[]>>,
  meta: PreditorReportMeta,
): string {
  const L: string[] = [];
  const styles = stylesOf(results);

  L.push('# Avaliação offline do preditor (5b-1b)');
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
  L.push(`- Jogadores: ${new Set(results.map((r) => `${r.styleId}#${r.replicate}`)).size}; resultados (jogador × alvo): ${results.length}`);
  L.push(`- Estilos: ${styles.length > 0 ? styles.join(', ') : DASH}`);
  if (meta.runsPerPlayer !== undefined) L.push(`- Runs por jogador: ${meta.runsPerPlayer}`);
  L.push('- Ruído do humanizador: normal; sem sala do chefe; avaliação prequencial (prever, pontuar, depois observar).');
  L.push('');

  L.push('## Limitações conhecidas');
  L.push('');
  L.push('- Agentes sintéticos **estacionários e sem aprendizado**: validade entre agentes não é validade em humanos.');
  L.push('- Limiares de P1–P6 e `P4_MIN_EVAL_STEPS` são **provisórios**; `P4_MIN_EVAL_STEPS` foi escolha do controlador na revisão do 5b-1b (nem da spec nem do autor), em aberto para o autor.');
  L.push('- Esquiva é registrada como tentativa; bloqueio, aparo e recuo só existem como desfecho (`player.defense`); o contexto deles vem do `enemy.attack_start` do mesmo ataque.');
  L.push('');

  for (const lay of LAYOUTS) L.push(...targetSection(lay, results, reportsByTarget[lay.target], meta));
  return L.join('\n');
}
