// src/experiments/preditor/hypotheses.ts
// Pre-registered predictor hypotheses P1-P6 (spec 2026-11-08-preditivo-boss-design §5, thresholds proposed in §9).
// The criterion texts below are written for the PRIMARY target (player response given the known context).
// For the secondary symbol target the same hypotheses hold with the symbol models: n-gram vs baseline A (P1, P3,
// P5 on A alone), the 200-decision minimum without a step cutoff (P4) and chance 3/90 (P6).
// PROVISIONAL: the thresholds are the spec's proposals, pinned by a test; changing one requires the author's
// decision and a note in the report.
import type { StyleId } from '../v0/styles';

/** P1: n-gram top-1 minus baseline A top-1 (median over replicates) >= this, per style. */
export const P1_MARGIN = 0.05;
/** P1: at least this many of P1_STYLES must pass. */
export const P1_MIN_STYLES = 3;
/** P1/P2: styles with a non-uniform repertoire. */
export const P1_STYLES: readonly StyleId[] = ['repetitivo', 'bloqueador', 'evasivo', 'paciente'];

/** P2: top-1 accuracy of the last third of each player's decisions minus the first third, median over players, >= this. */
export const P2_GAIN = 0.03;
/** P2: at least this many of P1_STYLES must pass. */
export const P2_MIN_STYLES = 3;

/** P3 (negative control): the style where the n-gram must NOT beat baseline A by a relevant margin. */
export const P3_STYLE: StyleId = 'aleatorio';
/** P3: n-gram top-1 minus baseline A top-1 (median over replicates) <= this. */
export const P3_MAX_DIFF = 0.03;

/** P4: expected calibration error of the n-gram <= this. */
export const P4_MAX_ECE = 0.1;
/** P4: only players with at least this many decisions. */
export const P4_MIN_DECISIONS = 200;

/** P5: run-1 n-gram accuracy >= run-1 baseline A accuracy - this. */
export const P5_RUN1_ACC_SLACK = 0.02;

/** P4 (response target): only players with at least P4_MIN_DECISIONS + this many decisions are evaluated (ECE needs >= this many steps after P4_FROM_STEP_RESPONSE). PROVISIONAL: a choice made by the controller during the 5b-1b review (neither from the spec nor from the author), open to the author (spec section 12). */
export const P4_MIN_EVAL_STEPS = 50;
/** P4 (response target): ECE only over steps with step >= this. */
export const P4_FROM_STEP_RESPONSE = 200;

// P6 has no threshold (descriptive): top-3 accuracy in run 1 next to chance (3 / alphabet size).

export interface PreditorHypothesis {
  id: 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6';
  question: string;
  criterion: string;
}

export const PREDITOR_HYPOTHESES: readonly PreditorHypothesis[] = [
  {
    id: 'P1',
    question: 'O N-grama prevê melhor que a linha de base A nos estilos com repertório não uniforme?',
    criterion: 'top-1 do N-grama de contexto − A_ctx e − B (mediana das réplicas, ambas as diferenças) ≥ 0,05 em pelo menos 3 de repetitivo, bloqueador, evasivo, paciente',
  },
  {
    id: 'P2',
    question: 'A acurácia sobe com o histórico acumulado?',
    criterion: 'top-1 do último terço − primeiro terço das decisões (mediana dos jogadores) ≥ 0,03 em pelo menos 3 dos 4 estilos de P1',
  },
  {
    id: 'P3',
    question: 'Controle negativo: no estilo aleatório o N-grama não supera a linha A?',
    criterion: 'controle: A_ctx; top-1 do N-grama de contexto − A_ctx (mediana das réplicas) ≤ 0,03 no aleatório; se maior, suspeitar de vazamento ou erro de medida',
  },
  {
    id: 'P4',
    question: 'O N-grama é calibrado com histórico suficiente?',
    criterion: 'ECE (10 faixas) ≤ 0,10 a partir do passo 200, mediana dos jogadores com ≥ 250 decisões',
  },
  {
    id: 'P5',
    question: 'Na run 1 o modelo sabe que não sabe?',
    criterion: 'confiança média na run 1 < confiança média depois, e acurácia na run 1 ≥ A_ctx na run 1 − 0,02',
  },
  {
    id: 'P6',
    question: 'Com uma run, o top-3 fica acima do acaso?',
    criterion: 'descritivo: top-3 na run 1 (mediana dos jogadores) ao lado do acaso 3/9',
  },
];

/** Original 5b-1 criterion texts of the SECONDARY (full symbol) target; the PREDITOR_HYPOTHESES above are the primary's. */
export const PREDITOR_HYPOTHESES_SIMBOLO: readonly PreditorHypothesis[] = [
  {
    id: 'P1',
    question: 'O N-grama prevê melhor que a linha de base A nos estilos com repertório não uniforme?',
    criterion: 'top-1 N-grama − linha A (mediana das réplicas) ≥ 0,05 em pelo menos 3 de repetitivo, bloqueador, evasivo, paciente',
  },
  {
    id: 'P2',
    question: 'A acurácia sobe com o histórico acumulado?',
    criterion: 'top-1 do último terço − primeiro terço das decisões (mediana dos jogadores) ≥ 0,03 em pelo menos 3 dos 4 estilos de P1',
  },
  {
    id: 'P3',
    question: 'Controle negativo: no estilo aleatório o N-grama não supera a linha A?',
    criterion: 'top-1 N-grama − linha A (mediana das réplicas) ≤ 0,03 no aleatório; se maior, suspeitar de vazamento ou erro de medida',
  },
  {
    id: 'P4',
    question: 'O N-grama é calibrado com histórico suficiente?',
    criterion: 'ECE (10 faixas) ≤ 0,10, mediana dos jogadores com ≥ 200 decisões',
  },
  {
    id: 'P5',
    question: 'Na run 1 o modelo sabe que não sabe?',
    criterion: 'confiança média na run 1 < confiança média depois, e acurácia na run 1 ≥ linha A na run 1 − 0,02',
  },
  {
    id: 'P6',
    question: 'Com uma run, o top-3 fica acima do acaso?',
    criterion: 'descritivo: top-3 na run 1 (mediana dos jogadores) ao lado do acaso 3/90',
  },
];
