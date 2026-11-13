import { describe, expect, it } from 'vitest';
import { MENU_LAYOUT, labelFontSize, menuButtonYs } from './menuLayout';

describe('menu layout', () => {
  it('fits every item count the menu can show', () => {
    const { buttonH, noticeY, statusY } = MENU_LAYOUT;
    for (let n = 1; n <= 6; n++) {
      const ys = menuButtonYs(n);
      expect(ys).toHaveLength(n);
      expect(ys[n - 1] + buttonH / 2).toBeLessThan(noticeY - 12);
      expect(ys[0] - buttonH / 2).toBeGreaterThan(statusY + 16);
    }
  });

  it('spaces the buttons evenly', () => {
    expect(menuButtonYs(3)).toEqual([284, 344, 404]);
  });

  it('labelFontSize shrinks long labels', () => {
    expect(labelFontSize('Jogar')).toBe(24);
    expect(labelFontSize('Sair (jogador@simulado.invalid)')).toBeLessThan(24);
    for (let len = 0; len <= 60; len++) expect(labelFontSize('x'.repeat(len))).toBeGreaterThanOrEqual(16);
  });
});
