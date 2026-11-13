// src/visual/flow/deathScreen.ts
// The death screen as data: the timeline, the run summary lines and the two-item choice. Pure: time is passed in.

import type { RunSummary } from './flowModel';

/** Choices are ignored before this, so a button mashed at the moment of death never skips the screen. */
export const DEATH_ACCEPT_MS = 900;

export type DeathChoice = 'again' | 'menu';

export const DEATH_ITEMS: readonly { id: DeathChoice; label: string }[] = [
  { id: 'again', label: 'Jogar de novo' },
  { id: 'menu', label: 'Voltar ao menu' },
];

export interface DeathScreenState {
  veilAlpha: number;
  desaturate: number;
  zoomK: number;
  bannerAlpha: number;
  summaryAlpha: number;
  actionsAlpha: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const clean = (ms: number): number => (Number.isFinite(ms) && ms > 0 ? ms : 0);
const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);
/** Linear ramp: 0 at or before `from`, 1 at or after `to`. */
const ramp = (t: number, from: number, to: number): number => clamp01((t - from) / (to - from));

export function deathScreenState(elapsedMs: number): DeathScreenState {
  const t = clean(elapsedMs);
  return {
    veilAlpha: 0.55 * easeOut(ramp(t, 0, 900)),
    desaturate: easeOut(ramp(t, 0, 1200)),
    zoomK: 1 + 0.12 * easeOut(ramp(t, 0, 1500)),
    bannerAlpha: ramp(t, 400, 800),
    summaryAlpha: ramp(t, 700, 1100),
    actionsAlpha: ramp(t, 900, 1200),
  };
}

/** 'm:ss'. */
export function formatRunTime(ms: number): string {
  const total = Math.floor(clean(ms) / 1000);
  const s = total % 60;
  return `${Math.floor(total / 60)}:${s < 10 ? '0' : ''}${s}`;
}

export function summaryLines(s: RunSummary): string[] {
  return [
    `Encontros vencidos: ${s.encountersCleared}`,
    `Sala alcançada: ${s.roomsCleared + 1}`,
    `Tempo: ${formatRunTime(s.durationMs)}`,
  ];
}

export class DeathChoiceModel {
  private index = 0;

  get selected(): number {
    return this.index;
  }

  move(delta: 1 | -1): void {
    const n = DEATH_ITEMS.length;
    this.index = (this.index + delta + n) % n;
  }

  select(i: number): void {
    if (Number.isInteger(i) && i >= 0 && i < DEATH_ITEMS.length) this.index = i;
  }

  /** Enter or a click: the selected choice, or null while the accept delay has not passed. */
  choose(elapsedMs: number): DeathChoice | null {
    return elapsedMs >= DEATH_ACCEPT_MS ? DEATH_ITEMS[this.index].id : null;
  }

  reset(): void {
    this.index = 0;
  }
}
