// src/visual/loader/loaderModel.ts
// The loading curtain's timing and words. Pure: the clock is passed in.
//
// cover() fades the curtain in; the scene switch waits for covered(); release() fades it out, but never before
// it was on screen for MIN_VISIBLE_MS, so a fast load does not flicker.

export type LoaderKind = 'boot' | 'enter' | 'leave';

export const FADE_IN_MS = 260;
export const FADE_OUT_MS = 420;
export const MIN_VISIBLE_MS = 900;
const LINE_EVERY_MS = 1800;

export const LOADER_LINES: Record<LoaderKind, readonly string[]> = {
  boot: ['Despertando o mundo', 'Reunindo as lendas', 'Abrindo os portões'],
  enter: ['Erguendo as muralhas da arena', 'Acendendo os braseiros', 'Despertando os desafiantes', 'Afiando as lâminas'],
  leave: ['Recolhendo os estandartes', 'Retornando ao salão', 'Guardando as crônicas da batalha'],
};

/** The line shown `elapsedMs` after the curtain came up. */
export function loaderLine(kind: LoaderKind, elapsedMs: number): string {
  const lines = LOADER_LINES[kind];
  return lines[Math.floor(Math.max(0, elapsedMs) / LINE_EVERY_MS) % lines.length];
}

export class LoaderModel {
  /** When the current cover started, back-dated so a cover over a fade-out starts from its alpha. */
  private coverAt: number | null = null;
  private shownAt = 0;
  private fadeOutAt: number | null = null;
  kind: LoaderKind = 'enter';

  /** `instant`: opaque at once (the game opening), still held MIN_VISIBLE_MS from now. */
  cover(nowMs: number, kind: LoaderKind, instant = false): void {
    const from = instant ? 1 : this.alpha(nowMs);
    this.kind = kind;
    this.coverAt = nowMs - from * FADE_IN_MS;
    this.shownAt = nowMs;
    this.fadeOutAt = null;
  }

  release(nowMs: number): void {
    if (this.coverAt === null || this.fadeOutAt !== null) return;
    this.fadeOutAt = Math.max(nowMs, this.shownAt + MIN_VISIBLE_MS);
  }

  alpha(nowMs: number): number {
    if (this.coverAt === null) return 0;
    const fadeIn = Math.min(1, Math.max(0, (nowMs - this.coverAt) / FADE_IN_MS));
    if (this.fadeOutAt === null || nowMs < this.fadeOutAt) return fadeIn;
    return Math.max(0, fadeIn * (1 - (nowMs - this.fadeOutAt) / FADE_OUT_MS));
  }

  /**
   * The game underneath must stay frozen: from the cover until the fade-out starts. Whatever runs while the curtain
   * stands would be play the player cannot see (spec rework-visual-epico §4.4).
   */
  holding(nowMs: number): boolean {
    return this.coverAt !== null && (this.fadeOutAt === null || nowMs < this.fadeOutAt);
  }

  /** Fully opaque: the scene underneath can be swapped without being seen. */
  covered(nowMs: number): boolean {
    return this.coverAt !== null && this.fadeOutAt === null && nowMs - this.coverAt >= FADE_IN_MS;
  }

  /** Still on screen (fading in, held or fading out). */
  active(nowMs: number): boolean {
    if (this.coverAt === null) return false;
    if (this.fadeOutAt !== null && nowMs >= this.fadeOutAt + FADE_OUT_MS) {
      this.coverAt = null;
      this.fadeOutAt = null;
      return false;
    }
    return true;
  }

  /** Time since the curtain came up (for the animation and the rotating line). */
  elapsed(nowMs: number): number {
    return this.coverAt === null ? 0 : nowMs - this.shownAt;
  }
}
