// src/scenes/menu/optionsScreen.ts
// The Options screen as data: its rows, how a left/right press changes each, and the text of each. Pure.
import type { ShakeMode, VisualOptions } from '../../visual/fx/options';

export type OptionRow = 'shake' | 'flashes' | 'master' | 'sfx' | 'music';

export const OPTION_ROWS: readonly OptionRow[] = ['shake', 'flashes', 'master', 'sfx', 'music'];

const SHAKE_ORDER: readonly ShakeMode[] = ['off', 'reduced', 'full'];
const SHAKE_LABEL: Record<ShakeMode, string> = { off: 'desligado', reduced: 'reduzido', full: 'completo' };
const VOLUME_LABEL = { master: 'Volume geral', sfx: 'Volume dos efeitos', music: 'Volume da música' } as const;

/** The options after one press to the right (+1) or to the left (-1) on a row. Returns a new object. */
export function adjust(o: VisualOptions, row: OptionRow, delta: 1 | -1): VisualOptions {
  const next: VisualOptions = { ...o, volume: { ...o.volume } };
  if (row === 'shake') {
    const n = SHAKE_ORDER.length;
    next.shake = SHAKE_ORDER[(SHAKE_ORDER.indexOf(o.shake) + delta + n) % n];
  } else if (row === 'flashes') {
    next.flashes = !o.flashes;
  } else {
    // Worked in tenths so 0.8 + 0.1 is 0.9, not 0.9000000000000001.
    const tenths = Math.round(o.volume[row] * 10) + delta;
    next.volume[row] = Math.min(10, Math.max(0, tenths)) / 10;
  }
  return next;
}

export function rowLabel(o: VisualOptions, row: OptionRow): string {
  if (row === 'shake') return `Tremor de tela: ${SHAKE_LABEL[o.shake]}`;
  if (row === 'flashes') return `Flashes de tela: ${o.flashes ? 'ligado' : 'desligado'}`;
  return `${VOLUME_LABEL[row]}: ${Math.round(o.volume[row] * 100)}%`;
}
