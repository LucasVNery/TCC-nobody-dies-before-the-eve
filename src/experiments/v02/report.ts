// src/experiments/v02/report.ts
// The V0.2 report as Markdown + CSV. PURE: no clock, no I/O; the date and the elapsed time come from the caller.
// Markdown uses the pt-BR decimal comma; CSVs use a decimal point and an empty cell for undefined values.
import { MIN_EFFECTIVE_EVIDENCE } from '../../profile/profileReading';
import type { V02Config } from './config';
import { checkRecords, type V02Tables } from './evaluate';
import {
  ACC_MACRO,
  MAX_ABS_RHO,
  MIN_PLAYERS,
  MIN_VALUES,
  PARTIAL_RHO,
  V02_HYPOTHESES,
  type V02Result,
} from './hypotheses';
import type { PlayerRecord } from './playerRecord';

export interface V02ReportInput {
  cfg: V02Config;
  gameVersion: string;
  generatedAtIso: string;
  elapsedMs: number;
  records: readonly PlayerRecord[];
  results: V02Result[];
  tables: V02Tables;
  /** From the CLI flag: did the author review V1-V9 BEFORE the full run? null: not informed. */
  reviewedBefore: boolean | null;
}

// ---------------------------------------------------------------- numbers

type Num = number | null | undefined;

/** `n` with `digits` decimals and a point; null for null/undefined/non-finite (never NaN/Infinity in a file). */
function fixed(n: Num, digits = 3): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  const s = n.toFixed(digits);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
}

/** Markdown number: decimal comma, '—' for undefined. */
function md(n: Num, digits = 3): string {
  const s = fixed(n, digits);
  return s === null ? '—' : s.replace('.', ',');
}

const short = (n: number): string => String(n).replace('.', ',');

function cell(s: string): string {
  return s.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]): string => `| ${cells.map(cell).join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

// -------------------------------------------------------------------- csv

/** Real numbers go in as numbers (3 decimals, point); counts as strings via `int`. */
type CsvCell = string | number | null;

const int = (n: number): string => String(n);

function csvCell(c: CsvCell): string {
  if (c === null) return '';
  const s = typeof c === 'number' ? (fixed(c) ?? '') : c;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csv(header: string[], rows: CsvCell[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

// ------------------------------------------------------------------ closure

/** V9 is the author's condition: its failure (or an undefined V9) blocks the closure declaration. */
function closureText(results: readonly V02Result[]): string {
  const v9 = results.find((r) => r.id === 'V9');
  if (!v9 || v9.verdict === 'refutada') {
    return (
      '**V9 refutada: o fechamento não é declarado.** Algum par entre paciente, bloqueador e evasivo não foi separado; ' +
      'a próxima versão do perfil precisa de um atributo que separe o par (nova pré-registração), em vez de afrouxar o critério.'
    );
  }
  if (v9.verdict === 'indefinida') {
    return '**V9 indefinida: o fechamento não pode ser declarado** (dados insuficientes para a condição do autor).';
  }
  return (
    '**V9 confirmada: condição do autor (V9) satisfeita.** Ela não bloqueia o fechamento; a declaração depende da leitura ' +
    'das demais hipóteses (V1–V8) pelo autor.'
  );
}

// ------------------------------------------------------------------ build

export function buildV02Report(input: V02ReportInput): Record<string, string> {
  const { tables } = input;
  const hypRows = V02_HYPOTHESES.map((h) => {
    const r = input.results.find((x) => x.id === h.id);
    return { h, r };
  });

  const hipoteses = csv(
    ['id', 'verdict', 'value', 'lo', 'hi', 'criterion', 'detail'],
    hypRows.map(({ h, r }) => [h.id, r?.verdict ?? 'indefinida', r?.value ?? null, r?.lo ?? null, r?.hi ?? null, h.criterion, r?.detail ?? 'sem resultado']),
  );

  const confusao = csv(
    ['verdadeiro', ...tables.classes],
    tables.classes.map((c, i) => [c, ...tables.classes.map((_, j) => (tables.confusion ? int(tables.confusion[i][j]) : null))]),
  );

  const convergencia = csv(
    ['skill', 'style', 'players', 'median', 'never'],
    tables.convergence.map((c) => [c.skill, c.styleId ?? 'todos', int(c.players), c.median, int(c.never)]),
  );

  const correlacoes = csv(
    ['a', 'b', 'n', 'rho', 'within_style_mean', 'styles_used'],
    tables.correlations.map((c) => [c.a, c.b, int(c.n), c.rho, c.withinStyleMean, int(c.stylesUsed)]),
  );

  const curva = csv(
    ['k', 'players', 'accuracy'],
    tables.earlyCurve.map((p) => [int(p.k), int(p.players), p.accuracy]),
  );

  return {
    'relatorio.md': markdown(input, hypRows),
    'hipoteses.csv': hipoteses,
    'confusao.csv': confusao,
    'convergencia.csv': convergencia,
    'correlacoes.csv': correlacoes,
    'curva_precoce.csv': curva,
  };
}

function markdown(input: V02ReportInput, hypRows: { h: (typeof V02_HYPOTHESES)[number]; r: V02Result | undefined }[]): string {
  const { cfg, tables } = input;
  const checks = checkRecords(input.records, cfg);
  const normal = input.records.filter((r) => r.noise === 'normal').length;
  const double = input.records.length - normal;
  const review =
    input.reviewedBefore === null
      ? 'revisão do autor não informada'
      : input.reviewedBefore
        ? 'sim (V1–V9 revisadas pelo autor antes da execução)'
        : 'não (V1–V9 não revisadas pelo autor antes da execução)';

  const out: string[] = [
    '# V0.2 — fechamento do perfil (perfil-v1)',
    '',
    '> **Esta é uma validação por simulação, não em humanos:** agentes sintéticos congelados da V0.1, jogadores replicados com sementes distintas.',
    '',
    '## Execução',
    '',
    `- Gerado em: ${input.generatedAtIso}`,
    `- Versão do jogo: ${input.gameVersion}`,
    `- Semente: ${cfg.seed}`,
    `- Estilos: ${cfg.styles.join(', ')}`,
    `- Jogadores por estilo: ${cfg.playersPerStyle} com ruído normal e ${cfg.playersPerStyle} com ruído 2×`,
    `- Runs por jogador: ${cfg.runsPerPlayer}; runs por sessão: ${cfg.runsPerSession}; teto por run: ${short(cfg.runCapMs / 1000)} s`,
    `- Registros: ${input.records.length} (${normal} normais, ${double} com ruído 2×)`,
    `- Tempo de execução: ${short(input.elapsedMs)} ms`,
    `- Revisão das hipóteses antes da execução: ${review}`,
    '',
    '## Fechamento',
    '',
    closureText(input.results),
    '',
    '## Hipóteses',
    '',
    table(
      ['Id', 'Pergunta', 'Critério', 'Valor', 'IC 95%', 'Veredito', 'Detalhe'],
      hypRows.map(({ h, r }) => [
        h.id,
        h.question,
        h.criterion,
        md(r?.value),
        r && (r.lo !== undefined || r.hi !== undefined) ? `[${md(r.lo)}; ${md(r.hi)}]` : '—',
        r?.verdict ?? 'indefinida',
        r?.detail ?? 'sem resultado',
      ]),
    ),
    '',
    `Sem correção para comparações múltiplas (exploratório, como a V0). Hipótese refutada ou indefinida é resultado e entra com o mecanismo.`,
    '',
    '## Matriz de confusão (V1)',
    '',
    `Linhas: estilo verdadeiro; colunas: estilo previsto (perfil após ${cfg.runsPerPlayer} runs, domínio + status, critério ${md(ACC_MACRO, 2)}).`,
    '',
  ];
  if (tables.confusion === null) out.push('V1 indefinida: sem matriz (dados insuficientes).', '');
  out.push(
    table(
      ['verdadeiro \\ previsto', ...tables.classes],
      tables.classes.map((c, i) => [c, ...tables.classes.map((_, j) => (tables.confusion ? String(tables.confusion[i][j]) : '—'))]),
    ),
    '',
    '## V9 por par',
    '',
    table(
      ['Par', 'Jogadores', 'Acurácia (critério)', `Acurácia com 10 runs`, 'Acurácia com exposição'],
      tables.pairs.map((p) => [`${p.a} × ${p.b}`, String(p.players), md(p.accuracy), md(p.accuracyK10), md(p.accuracyExposure)]),
    ),
    '',
    '## Correlações entre dimensões (V3)',
    '',
    `Spearman sobre as janelas por run de todos os jogadores normais, pares definidos nas duas dimensões (mínimo ${MIN_VALUES}); ` +
      `|ρ| ≥ ${md(MAX_ABS_RHO, 2)} refuta, ≥ ${md(PARTIAL_RHO, 2)} é redundância parcial. A média dentro dos estilos é descritiva.`,
    '',
    table(
      ['Par', 'n', 'ρ', 'Média dentro dos estilos', 'Estilos'],
      tables.correlations.map((c) => [`${c.a} × ${c.b}`, String(c.n), md(c.rho), md(c.withinStyleMean), String(c.stylesUsed)]),
    ),
    '',
    '## Convergência (V4)',
    '',
    `Run de convergência: primeira run a partir da qual o domínio fica a ≤ 0,10 do final por 5 runs seguidas com confiança ≥ 0,60; ` +
      `quem nunca converge conta como ${cfg.runsPerPlayer + 1}. Só jogadores normais com a série completa e domínio final definido.`,
    '',
    table(
      ['Dimensão', 'Estilo', 'Jogadores', 'Mediana', 'Nunca convergiram'],
      tables.convergence.map((c) => [c.skill, c.styleId ?? 'todos', String(c.players), c.median === null ? '—' : short(c.median), String(c.never)]),
    ),
    '',
    '## Curva precoce (V5)',
    '',
    table(
      ['Runs (k)', 'Jogadores', 'Acurácia macro'],
      tables.earlyCurve.map((p) => [String(p.k), String(p.players), md(p.accuracy)]),
    ),
    '',
    '## Regra ao vivo vs offline (V8)',
    '',
    `Janelas por run com domínio definido offline (8 eventos brutos) e, delas, as definidas ao vivo (amostra efetiva ≥ ${MIN_EFFECTIVE_EVIDENCE}).`,
    '',
    table(
      ['Dimensão', 'Definidas offline', 'Também ao vivo'],
      tables.live.map((l) => [l.skill, String(l.offlineDefined), String(l.liveDefined)]),
    ),
    '',
    '## Jogadores e verificações',
    '',
    `Jogadores com menos de ${cfg.runsPerPlayer} runs com evidência (run vazia ou concluída sem evidência) ficam fora das hipóteses ` +
      `que usam o perfil após ${cfg.runsPerPlayer} runs (V1, V2, V4, V6, V9) e são contados aqui; nunca são completados. ` +
      `Um estilo com menos de ${MIN_PLAYERS} jogadores, ou só com réplicas de uma paridade, torna a hipótese indefinida.`,
    '',
    table(
      ['Ruído', 'Estilo', 'Jogadores', 'Com menos runs'],
      tables.excluded.map((e) => [e.noise, e.styleId, String(e.players), String(e.short)]),
    ),
    '',
    'As verificações de pipeline da V0.1 (`checkAgentLog`) precisam do log completo, que não é retido (um jogador por vez vira registro compacto): ' +
      'as verificações de pipeline da V0.1 não se aplicam aqui. No lugar delas: leituras = mín(runs com evidência, runs por jogador), ' +
      'runs com evidência ≤ runs por jogador e nenhum valor não finito.',
    '',
    `- Falhas de integridade: ${checks.failures.length > 0 ? checks.failures.join('; ') : 'nenhuma'}`,
    `- Jogadores com menos runs com evidência: ${checks.short.length > 0 ? checks.short.join('; ') : 'nenhum'}`,
    '',
    '## Limitações (spec, seção 9)',
    '',
    '- Agentes sintéticos de política estacionária, sem aprendizado nem fadiga; validade discriminante entre agentes não é validade em humanos.',
    '- O classificador de V1 é deliberadamente simples: mede se a informação está no perfil, não busca o melhor classificador.',
    '- Paciente, bloqueador e evasivo são parecidos na paciência (dimensão 6); a V9 exige que a análise os distinga por par com o vetor completo, ' +
      'e falhar nela impede declarar o fechamento.',
    '- A dimensão 7 segue fora.',
    '',
  );
  return out.join('\n');
}
