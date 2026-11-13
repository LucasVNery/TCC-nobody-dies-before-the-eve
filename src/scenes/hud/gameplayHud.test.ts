import { describe, it, expect } from 'vitest';
import { runTag, HELP_LINES, helpLines, hintLine, DEBUG_KEYS_HELP_LINE, TOOL_KEYS_HELP_LINES, bannerAlpha, bossBarFill, bossBarLabel, hpLabel, BANNER_HOLD_MS, BANNER_FADE_MS, BOSS_BAR_WIDTH, BOSS_NAME } from './gameplayHud';

describe('runTag', () => {
  it('prefixes the run number', () => {
    expect(runTag(3)).toBe('run 3');
  });
});

describe('HELP_LINES', () => {
  it('is exported', () => {
    expect(HELP_LINES[0]).toBe('Controles:');
  });
  it('mentions Esc for the pause, and the way back to the menu from it', () => {
    expect(HELP_LINES.some((l) => l.includes('Esc') && l.includes('pausa') && l.includes('menu'))).toBe(true);
  });
  it('does not advertise any development key; helpLines adds each group only when enabled', () => {
    expect(HELP_LINES.some((l) => /F\d|Tab/.test(l))).toBe(false);
    expect(helpLines({ toolKeys: false, debugKeys: false })).toEqual(HELP_LINES);
    expect(helpLines({ toolKeys: true, debugKeys: false })).toEqual([...HELP_LINES, ...TOOL_KEYS_HELP_LINES]);
    expect(helpLines({ toolKeys: true, debugKeys: true })).toEqual([...HELP_LINES, ...TOOL_KEYS_HELP_LINES, DEBUG_KEYS_HELP_LINE]);
    expect(DEBUG_KEYS_HELP_LINE).toContain('F4 / F6');
    expect(TOOL_KEYS_HELP_LINES.join('\n')).toMatch(/F2 \/ F8 \/ F9[\s\S]*F3/);
  });
  it('local mode shows the same help list as before the cloud (F2/F8/F9 and F3 at the end)', () => {
    const lines = helpLines({ toolKeys: true, debugKeys: false });
    expect(lines.slice(-2)).toEqual([
      '  F2 / F8 / F9 - resetar perfil / exportar / importar histórico',
      '  F3           - mostrar/ocultar hitboxes (depuração)',
    ]);
  });
});

describe('hintLine', () => {
  it('lists Tab and F3 only when the development keys are on', () => {
    expect(hintLine({ toolKeys: true })).toBe('Esc: pausa · Tab: painel · H: controles · F3: hitboxes');
    const plain = hintLine({ toolKeys: false });
    expect(plain).toBe('Esc: pausa · H: controles');
    expect(plain).not.toMatch(/Tab|F3/);
  });
});

describe('bannerAlpha', () => {
  it('is full during the hold, fades linearly, then 0', () => {
    expect(bannerAlpha(0)).toBe(1);
    expect(bannerAlpha(BANNER_HOLD_MS)).toBe(1);
    expect(bannerAlpha(BANNER_HOLD_MS + BANNER_FADE_MS / 2)).toBeCloseTo(0.5);
    expect(bannerAlpha(BANNER_HOLD_MS + BANNER_FADE_MS)).toBe(0);
    expect(bannerAlpha(10000)).toBe(0);
  });
  it('is 0 for negative elapsed', () => {
    expect(bannerAlpha(-1)).toBe(0);
  });
});

describe('bossBarFill', () => {
  it('the boss bar is 640 px wide', () => {
    expect(BOSS_BAR_WIDTH).toBe(640);
  });
  it('scales with hp and clamps', () => {
    expect(bossBarFill(400, 400)).toBe(BOSS_BAR_WIDTH);
    expect(bossBarFill(100, 400)).toBe(160);
    expect(bossBarFill(200, 400)).toBe(BOSS_BAR_WIDTH / 2);
    expect(bossBarFill(0, 400)).toBe(0);
    expect(bossBarFill(-5, 400)).toBe(0);
    expect(bossBarFill(999, 400)).toBe(BOSS_BAR_WIDTH);
    expect(bossBarFill(0.01, 400)).toBe(1);
    expect(bossBarFill(10, 0)).toBe(0);
  });
});

describe('bossBarLabel', () => {
  it('is the small hp/max at the right end of the bar (rounded up, never below 0)', () => {
    expect(bossBarLabel(350.2, 400)).toBe('351/400');
    expect(bossBarLabel(-3, 400)).toBe('0/400');
  });
});

describe('BOSS_NAME', () => {
  it('is GUARDIÃO DA ARENA', () => {
    expect(BOSS_NAME).toBe('GUARDIÃO DA ARENA');
  });
});

describe('hpLabel', () => {
  it('reads HP hp/max, rounded up and never below 0', () => {
    expect(hpLabel(72, 100)).toBe('HP 72/100');
    expect(hpLabel(71.2, 100)).toBe('HP 72/100');
    expect(hpLabel(-4, 100)).toBe('HP 0/100');
  });
});
