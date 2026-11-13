import { describe, expect, it } from 'vitest';
import { PAUSE_ITEMS, PauseModel } from './pauseModel';

describe('PauseModel', () => {
  it('offers only Continuar and Voltar ao menu, in that order', () => {
    expect(PAUSE_ITEMS.map((i) => [i.id, i.label])).toEqual([
      ['resume', 'Continuar'],
      ['menu', 'Voltar ao menu'],
    ]);
  });

  it('starts closed; Esc opens it on Continuar, Esc again closes it', () => {
    const p = new PauseModel();
    expect(p.open).toBe(false);
    p.toggle();
    expect(p.open).toBe(true);
    expect(p.selected).toBe(0);
    p.toggle();
    expect(p.open).toBe(false);
  });

  it('always reopens on Continuar, so a stray Enter never leaves the run', () => {
    const p = new PauseModel();
    p.toggle();
    p.move(1);
    expect(p.selected).toBe(1);
    p.toggle();
    p.toggle();
    expect(p.selected).toBe(0);
  });

  it('moves with wrap-around and ignores moves while closed', () => {
    const p = new PauseModel();
    p.move(1);
    expect(p.selected).toBe(0);
    p.toggle();
    p.move(-1);
    expect(p.selected).toBe(1);
    p.move(1);
    expect(p.selected).toBe(0);
  });

  it('choose: Continuar closes and says resume; Voltar ao menu says menu and stays open; closed says nothing', () => {
    const p = new PauseModel();
    expect(p.choose()).toBeNull();
    p.toggle();
    expect(p.choose()).toBe('resume');
    expect(p.open).toBe(false);
    p.toggle();
    p.move(1);
    expect(p.choose()).toBe('menu');
    expect(p.open).toBe(true); // the screen stays frozen under the closing curtain
  });

  it('pointing at an item selects it', () => {
    const p = new PauseModel();
    p.toggle();
    p.select(1);
    expect(p.selected).toBe(1);
    p.select(7);
    expect(p.selected).toBe(1);
  });
});
