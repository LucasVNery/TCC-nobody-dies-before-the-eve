import { describe, expect, it } from 'vitest';
import { defaultOptions, type VisualOptions } from '../../visual/fx/options';
import { MENU_ITEMS } from './menuModel';
import { OPTION_ROWS, adjust, rowLabel } from './optionsScreen';

const base = (): VisualOptions => defaultOptions(false);

describe('options screen', () => {
  it('is reachable from the menu, right after "Como jogar"', () => {
    const ids = MENU_ITEMS.map((i) => i.id);
    expect(ids.indexOf('options')).toBe(ids.indexOf('howto') + 1);
    expect(MENU_ITEMS.find((i) => i.id === 'options')).toEqual({ id: 'options', label: 'Opções', enabled: true });
  });

  it('lists shake, flashes and the three volumes', () => {
    expect(OPTION_ROWS).toEqual(['shake', 'flashes', 'master', 'sfx', 'music']);
  });

  it('cycles the shake both ways', () => {
    let o = { ...base(), shake: 'off' as const } as VisualOptions;
    const forward: string[] = [];
    for (let i = 0; i < 3; i++) {
      o = adjust(o, 'shake', 1);
      forward.push(o.shake);
    }
    expect(forward).toEqual(['reduced', 'full', 'off']);
    expect(adjust({ ...base(), shake: 'off' }, 'shake', -1).shake).toBe('full');
    expect(adjust({ ...base(), shake: 'full' }, 'shake', -1).shake).toBe('reduced');
  });

  it('toggles the flashes in either direction', () => {
    expect(adjust(base(), 'flashes', 1).flashes).toBe(false);
    expect(adjust(base(), 'flashes', -1).flashes).toBe(false);
    expect(adjust({ ...base(), flashes: false }, 'flashes', 1).flashes).toBe(true);
  });

  it('steps the volumes by 0.1 inside 0..1 without floating-point dust', () => {
    expect(adjust(base(), 'master', 1).volume.master).toBe(0.9);
    expect(adjust(base(), 'master', -1).volume.master).toBe(0.7);
    expect(adjust(base(), 'sfx', 1).volume.sfx).toBe(1);
    let o = base();
    for (let i = 0; i < 20; i++) o = adjust(o, 'music', -1);
    expect(o.volume.music).toBe(0);
    for (let i = 0; i < 3; i++) o = adjust(o, 'music', 1);
    expect(o.volume.music).toBe(0.3);
  });

  it('never mutates its input', () => {
    const o = base();
    adjust(o, 'master', 1);
    adjust(o, 'shake', 1);
    adjust(o, 'flashes', 1);
    expect(o).toEqual(base());
  });

  it('labels every row in Portuguese', () => {
    const o = base();
    expect(rowLabel(o, 'shake')).toBe('Tremor de tela: completo');
    expect(rowLabel({ ...o, shake: 'reduced' }, 'shake')).toBe('Tremor de tela: reduzido');
    expect(rowLabel({ ...o, shake: 'off' }, 'shake')).toBe('Tremor de tela: desligado');
    expect(rowLabel(o, 'flashes')).toBe('Flashes de tela: ligado');
    expect(rowLabel({ ...o, flashes: false }, 'flashes')).toBe('Flashes de tela: desligado');
    expect(rowLabel(o, 'master')).toBe('Volume geral: 80%');
    expect(rowLabel(o, 'sfx')).toBe('Volume dos efeitos: 100%');
    expect(rowLabel(o, 'music')).toBe('Volume da música: 60%');
  });
});
