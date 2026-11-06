// src/experiments/v02/hypotheses.ts
// Pre-registered V0.2 hypotheses V1-V9 (spec 2026-11-05-perfil-v1-design §5, plan rulings R2-R6).
// Thresholds are pinned by a test: changing one requires the author's decision and a note in the report.
import type { StyleId } from '../v0/styles';

/** V1: macro accuracy (7 classes; chance 1/7) of the profile after runsPerPlayer runs. */
export const ACC_MACRO = 0.7;
/** V5: macro accuracy with the profile after EARLY_K runs. */
export const ACC_EARLY = 0.6;
/** V9: accuracy in EACH of the three pairs (paciente, bloqueador, evasivo). */
export const ACC_PAIR = 0.8;
/** V3: no pair of dimensions with |rho| >= this. */
export const MAX_ABS_RHO = 0.85;
/** V3: pairs with |rho| >= this are listed as partial redundancy (descriptive). */
export const PARTIAL_RHO = 0.6;
/** V4: median convergence run per dimension <= this. */
export const MEDIAN_RUNS = 20;
/** V6: V1 accuracy minus the accuracy on double-noise players <= this. */
export const MAX_NOISE_DROP = 0.15;
/** V8: fraction of offline-defined run windows that are also defined live >= this. */
export const LIVE_OFFLINE = 0.9;
/** V7: Cliff's delta of the exposure >= this (and its interval above 0). */
export const MIN_DELTA = 0.33;

/** Minimum players per style (V1, V2, V5, V6, V9) and minimum values/pairs (V3, V4, V7, V8). */
export const MIN_PLAYERS = 10;
export const MIN_VALUES = 10;

/** V5 curve and its criterion point. */
export const EARLY_KS: readonly number[] = [1, 3, 5, 10];
export const EARLY_K = 10;

/** V9: the author's condition (2026-11-05), the three pairs in this order. */
export const V9_PAIRS: readonly (readonly [StyleId, StyleId])[] = [
  ['paciente', 'bloqueador'],
  ['paciente', 'evasivo'],
  ['bloqueador', 'evasivo'],
];

/** V7: exposure of `punish`, higher style first (V0.1 LEITURA.md: +0.85 in raw windows). */
export const V7_HIGHER: StyleId = 'bloqueador';
export const V7_LOWER: StyleId = 'evasivo';

export interface V02Hypothesis {
  id: string;
  question: string;
  criterion: string;
}

export const V02_HYPOTHESES: readonly V02Hypothesis[] = [
  {
    id: 'V1',
    question: 'O estilo é recuperável a partir do perfil (após todas as runs)?',
    criterion: 'acurácia macro ≥ 0,70 (centróide mais próximo, validação cruzada por paridade da réplica)',
  },
  {
    id: 'V2',
    question: 'O status (absent/insufficient) carrega informação de estilo?',
    criterion: 'diferença com status − sem status: IC 95% com limite superior ≥ 0 (status não piora)',
  },
  {
    id: 'V3',
    question: 'As dimensões medem coisas diferentes?',
    criterion: 'nenhum par de dimensões com |ρ| ≥ 0,85 (Spearman, janelas por run); pares ≥ 0,60 listados',
  },
  {
    id: 'V4',
    question: 'Com quantas runs o perfil se estabiliza?',
    criterion: 'mediana da run de convergência ≤ 20 em cada dimensão avaliada (nunca convergiu = runs + 1)',
  },
  {
    id: 'V5',
    question: 'O estilo é recuperável cedo?',
    criterion: 'acurácia macro com o perfil após 10 runs ≥ 0,60 (curva em 1, 3, 5, 10)',
  },
  {
    id: 'V6',
    question: 'O perfil é robusto a ruído 2×?',
    criterion: 'queda de acurácia (V1 − jogadores com ruído dobrado) ≤ 0,15',
  },
  {
    id: 'V7',
    question: 'A exposição separa bloqueador e evasivo em punish?',
    criterion: 'delta de Cliff da exposição por run (bloqueador vs evasivo) ≥ 0,33 com IC acima de 0',
  },
  {
    id: 'V8',
    question: 'A regra ao vivo se comporta como a offline (dims 1, 2, 4)?',
    criterion: 'fração das janelas definidas offline que também são definidas ao vivo ≥ 0,90',
  },
  {
    id: 'V9',
    question: 'A análise distingue paciente, bloqueador e evasivo (condição do autor)?',
    criterion: 'acurácia ≥ 0,80 em cada um dos três pares; falha impede declarar o fechamento',
  },
];

export type V02Verdict = 'confirmada' | 'refutada' | 'indefinida';

export interface V02Result {
  id: string;
  verdict: V02Verdict;
  value: number | null;
  lo?: number | null;
  hi?: number | null;
  detail: string;
}
