import { HELP_LINES, TOOL_KEYS_HELP_LINES } from '../hud/gameplayHud';

const HOW_IT_WORKS_LINES: readonly string[] = [
  '',
  'Como funciona:',
  '  Cada sala tem alguns inimigos, um de cada vez (INIMIGO b/n no HUD);',
  '  ENCONTRO no HUD é o número da sala.',
  '  Depois do terceiro inimigo da run vem a SALA DO CHEFE, com o chefe.',
  '  Parry: E bem no instante do golpe. Bloqueio: E segurado, parado e azul;',
  '  cada golpe bloqueado custa 15 de estamina (espada e escudo) ou 35 (arco, martelo).',
  '  Esquiva: Espaço; no telegraph do chefe ela dá i-frames.',
  '  O chefe aprende com o seu jeito de jogar desde a primeira luta,',
  '  e se adapta mais a cada run em que você repete um hábito.',
];

/** The menu's Como jogar text; the F2/F3/F8/F9 lines only when those keys are on (see toolKeysEnabled). */
export function howToPlayLines(toolKeys: boolean): readonly string[] {
  return [...HELP_LINES, ...(toolKeys ? TOOL_KEYS_HELP_LINES : []), ...HOW_IT_WORKS_LINES];
}
