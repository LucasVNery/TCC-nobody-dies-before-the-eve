// src/scenes/hud/gameplayHud.ts
// The player's HUD in gameplay mode (spec rework-visual-epico §5.3): drawn health and stamina bars with a ghost band,
// gilded weapon and item sockets, discreet encounter markers, the wide boss bar with its name, the boss-room band,
// the help panel (H), the hint line and the notice plate. Every number comes from HUD_LAYOUT and the pure models in
// src/visual/hud; this file only draws them. Type-only Phaser import (a structural scene slice), so the text helpers
// below stay testable without Phaser. All objects exist from construction (they are handed to CameraRig.attach as
// UI objects) and are redrawn when what they show changes.
import type Phaser from 'phaser';
import type { ItemKind } from '../../game/items';
import { BLOCK_HIT_COST, STAMINA_MAX } from '../../combat/stamina';
import type { HotkeyGates } from '../input/debugKeys';
import { wisdomTier } from '../../enemy/wisdom';
import { GhostBar } from '../../visual/hud/ghostBar';
import { HUD_LAYOUT, dotsWidth, progressDots, staminaMarks } from '../../visual/hud/hudLayout';
import { drawItemIcon, drawWeaponIcon } from './hudIcons';
import { drawGildedFrame, fillDiamond } from '../view/gildedFrame';

const NO_DEV_KEYS: HotkeyGates = { toolKeys: false, debugKeys: false };

export const WEAPON_LABELS: Record<string, string> = {
  sword_shield: 'Espada + Escudo',
  bow: 'Arco',
  heavy_weapon: 'Arma Pesada',
};

export const ITEM_LABELS: Record<ItemKind, string> = {
  heal: 'Cura',
  power: 'Poder',
  bomb: 'Bomba',
};

/** The boss's name over the bottom bar (builder's choice, spec §5.3). */
export const BOSS_NAME = 'GUARDIÃO DA ARENA';

export interface GameplayHudData {
  hp: number;
  maxHp: number;
  enemyHp: number;
  enemyMaxHp: number;
  stamina: number;
  weaponLabel: string;
  /** Equipped weapon id: picks the icon; a change turns it once. */
  weaponId: string;
  heldItem: ItemKind | null;
  powerActive: boolean;
  run: number;
  room: number;
  enc: number;
  encTotal: number;
  /** True in the boss room: the markers give way to the boss bar and its name, and the banner plays once. */
  bossRoom?: boolean;
  /** Wisdom W of the current encounter (shown as "Inimigo: <degrau>"); null/absent hides the line. */
  enemyWisdom?: number | null;
  /** performance.now() of this frame: the ghost bars, the spin and the pulses follow it. */
  nowMs: number;
  /** Comfort option: off means no red pulse and no pulsing contour (the shake and a steady contour stay). */
  flashes: boolean;
}

const STAMINA_FLASH_MS = 300;
const STAMINA_SHAKE_PX = 3;
const WEAPON_SPIN_MS = 180;
export const BANNER_HOLD_MS = 1400;
export const BANNER_FADE_MS = 600;
export const BOSS_BAR_WIDTH = HUD_LAYOUT.bossBar.w;

export const HELP_LINES = [
  'Controles:',
  '  WASD         - mover',
  '  Mouse        - mira',
  '  Clique esq   - ataque primário da arma equipada',
  '  Clique dir   - ataque secundário (sem efeito no arco)',
  '  Q (segure)   - carregado (sem efeito no arco)',
  '  1 / 2 / 3    - espada+escudo / arco / arma pesada',
  '  Shift (segure) - correr (gasta estamina)',
  '  Espaço       - esquiva (use durante o telegraph do chefe pra i-frames)',
  '  E (segure)   - guarda: aperte bem em cima do golpe = parry, segure de longe = bloqueio',
  '  F            - usar item (cura / poder / bomba)',
  '  Esc          - pausa (continuar, ou voltar ao menu)',
];

/** Help lines for the development keys F2/F3/F8/F9; shown only when they are enabled (see toolKeysEnabled). */
export const TOOL_KEYS_HELP_LINES = [
  '  F2 / F8 / F9 - resetar perfil / exportar / importar histórico',
  '  F3           - mostrar/ocultar hitboxes (depuração)',
];

/** Help line for the playtest shortcuts; shown only when they are enabled (see devToolsEnabled). */
export const DEBUG_KEYS_HELP_LINE = '  F4 / F6      - pular para a sala do chefe / forçar barragem (teste)';

/** The in-game help list: HELP_LINES, plus the lines of the development keys that are on. */
export function helpLines(gates: HotkeyGates): readonly string[] {
  return [...HELP_LINES, ...(gates.toolKeys ? TOOL_KEYS_HELP_LINES : []), ...(gates.debugKeys ? [DEBUG_KEYS_HELP_LINE] : [])];
}

/** Footer hint; Tab and F3 are listed only when the development keys are on. */
export function hintLine(gates: Pick<HotkeyGates, 'toolKeys'>): string {
  return gates.toolKeys ? 'Esc: pausa · Tab: painel · H: controles · F3: hitboxes' : 'Esc: pausa · H: controles';
}

/** Plain-text enemy wisdom line ("Inimigo: <degrau>"); '' when wisdom is off or in the boss room (null). */
export function enemyWisdomLine(w: number | null | undefined): string {
  return w === null || w === undefined ? '' : `Inimigo: ${wisdomTier(w).label}`;
}

/** Small run tag. */
export function runTag(run: number): string {
  return `run ${run}`;
}

/** Banner opacity `elapsedMs` after it was triggered: full during the hold, then a linear fade to 0. */
export function bannerAlpha(elapsedMs: number): number {
  if (elapsedMs < 0) return 0;
  if (elapsedMs <= BANNER_HOLD_MS) return 1;
  return Math.max(0, 1 - (elapsedMs - BANNER_HOLD_MS) / BANNER_FADE_MS);
}

/** Filled pixel width of a bar (the boss bar by default); any hp above 0 shows at least 1px, clamped to [0, width]. */
export function bossBarFill(hp: number, maxHp: number, width: number = BOSS_BAR_WIDTH): number {
  if (!(hp > 0) || !(maxHp > 0)) return 0;
  return Math.max(1, Math.min(width, Math.round((hp / maxHp) * width)));
}

/** The small hp/max at the right end of the boss bar. */
export function bossBarLabel(hp: number, maxHp: number): string {
  return `${Math.max(0, Math.ceil(hp))}/${Math.ceil(maxHp)}`;
}

/** The player's numbers beside the health bar. */
export function hpLabel(hp: number, maxHp: number): string {
  return `HP ${Math.max(0, Math.ceil(hp))}/${Math.ceil(maxHp)}`;
}

// --- look -------------------------------------------------------------------

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'Verdana, Arial, sans-serif';
const GOLD = 0xf2c46d;
const LIGHT_GOLD = 0xffe7a8;
const DUSK = 0x1d2350;
const DUSK_LIGHT = 0x232a5e;
const CREAM = '#f6ead0';
/** Dark outline under small texts, so they read over the light stone of the arena. */
const INK = '#141a3c';
const HP_RED = 0xd23b3b;
const HP_GHOST = 0xffb4a0;
const HP_TRACK = 0x3a1420;
const STAMINA_AMBER = 0xe8b04a;
const STAMINA_TRACK = 0x3a2c12;
const EXHAUSTED_TRACK = 0x3d404c;
const EXHAUSTED_STRIPE = 0x7a7e90;
const EXHAUSTED_FRAME = 0x9a9cab;
const DENIED_RED = 0xff4a3a;
const BOSS_RED = 0xb3261e;
const BOSS_GHOST = 0xf0a088;
const BOSS_TRACK = 0x2e0c10;

const WEAPON_SOCKET = 44;
const ITEM_SOCKET = 36;
const SOCKET_GAP = 14;
const WEAPON_ICON = 34;
const ITEM_ICON = 27;
/** Pitch of the encounter markers, from the layout model (dot width + gap). */
const DOT_STEP = dotsWidth(2) - dotsWidth(1);
const DOT_SIZE = dotsWidth(1);

/**
 * UI depths: over the light-and-air layer (-30..-20) and ScreenFxView (-10), under the pause overlay (5000). The
 * boss-room band passes over the help panel, as the old banner did.
 */
const HUD_DEPTH = 0;
const HELP_DEPTH = 5;
const BANNER_DEPTH = 10;

const HELP_ROWS = HELP_LINES.length - 1 + TOOL_KEYS_HELP_LINES.length + 1;
const HELP_PAD_X = 24;
const HELP_PAD_Y = 22;
const HELP_KEY_COL = 112;
const HELP_FONT_PX = 14;
const HELP_MIN_FONT_PX = 10;

type Text = Phaser.GameObjects.Text;
type Graphics = Phaser.GameObjects.Graphics;

/** Splits "  KEY   - description" into its two columns; a line without " - " is a heading. */
function splitHelpLine(line: string): { key: string; desc: string } | null {
  const at = line.indexOf(' - ');
  return at < 0 ? null : { key: line.slice(0, at).trim(), desc: line.slice(at + 3).trim() };
}

function smallText(scene: Phaser.Scene, x: number, y: number, style: Phaser.Types.GameObjects.Text.TextStyle): Text {
  return scene.add.text(x, y, '', { color: CREAM, stroke: INK, strokeThickness: 3, ...style });
}

/** The epic player HUD; the help panel is hidden until toggled. */
export class GameplayHud {
  readonly objects: Phaser.GameObjects.GameObject[];
  private readonly health: Graphics;
  private readonly healthText: Text;
  private readonly stamina: Graphics;
  private readonly exhaustedText: Text;
  private readonly sockets: Graphics;
  private readonly weaponIcon: Graphics;
  private readonly weaponName: Text;
  private readonly itemIcon: Graphics;
  private readonly itemKey: Text;
  private readonly powerRing: Graphics;
  private readonly progress: Graphics;
  private readonly roomText: Text;
  private readonly wisdomText: Text;
  private readonly runText: Text;
  private readonly boss: Graphics;
  private readonly bossName: Text;
  private readonly bossHp: Text;
  private readonly bannerLight: Graphics;
  private readonly bannerText: Text;
  private readonly helpFrame: Graphics;
  private readonly helpTitle: Text;
  private readonly helpKeys: Text[] = [];
  private readonly helpDescs: Text[] = [];
  private readonly hintText: Text;
  private readonly noticeText: Text;

  private readonly marks = staminaMarks(STAMINA_MAX, Object.values(BLOCK_HIT_COST));
  private readonly drawn = new Map<string, string>();
  private hpGhost: GhostBar | null = null;
  private bossGhost: GhostBar | null = null;
  private staminaFlashStart = -Infinity;
  private bannerStart = -1;
  private wasBossRoom = false;
  private weaponId: string | null = null;
  private previousWeaponId: string | null = null;
  private spinStart = -Infinity;
  private itemShown: ItemKind | null | undefined = undefined;
  private helpOpen = false;
  private helpRowsUsed = 0;

  constructor(scene: Phaser.Scene, gates: HotkeyGates = NO_DEV_KEYS) {
    const L = HUD_LAYOUT;
    this.health = scene.add.graphics();
    this.healthText = smallText(scene, L.health.x + L.health.w + 12, L.health.y + L.health.h / 2, { fontFamily: SANS, fontSize: '13px', fontStyle: 'bold' }).setOrigin(0, 0.5);
    this.stamina = scene.add.graphics();
    this.exhaustedText = smallText(scene, L.stamina.x + L.stamina.w + 12, L.stamina.y + L.stamina.h / 2, { fontFamily: SERIF, fontSize: '13px', fontStyle: 'bold', color: '#d6d8e2' })
      .setOrigin(0, 0.5)
      .setLetterSpacing(2)
      .setText('EXAUSTO')
      .setVisible(false);

    // Loadout: the weapon socket with its name below, the item socket with the F key chip.
    const { x: lx, y: ly } = L.loadout;
    const itemX = lx + WEAPON_SOCKET + SOCKET_GAP;
    const itemY = ly + (WEAPON_SOCKET - ITEM_SOCKET) / 2;
    // The power contour first, so the sockets and the F chip sit over it.
    this.powerRing = scene.add.graphics().setPosition(itemX, itemY);
    this.sockets = scene.add.graphics();
    this.drawSocket(lx, ly, WEAPON_SOCKET);
    this.drawSocket(itemX, itemY, ITEM_SOCKET);
    const chipX = itemX + ITEM_SOCKET - 1;
    const chipY = itemY + ITEM_SOCKET - 1;
    this.sockets.fillStyle(GOLD, 1).fillRoundedRect(chipX - 8, chipY - 8, 16, 16, 3);
    this.sockets.lineStyle(1, LIGHT_GOLD, 1).strokeRoundedRect(chipX - 8, chipY - 8, 16, 16, 3);
    // Icons are drawn around their own origin, placed at the socket centre, so the spin scales about the centre.
    this.weaponIcon = scene.add.graphics().setPosition(lx + WEAPON_SOCKET / 2, ly + WEAPON_SOCKET / 2);
    this.itemIcon = scene.add.graphics().setPosition(itemX + ITEM_SOCKET / 2, itemY + ITEM_SOCKET / 2);
    this.itemKey = scene.add.text(chipX, chipY + 0.5, 'F', { fontFamily: SERIF, fontSize: '12px', fontStyle: 'bold', color: '#1d2350' }).setOrigin(0.5);
    this.weaponName = smallText(scene, lx, ly + WEAPON_SOCKET + 3, { fontFamily: SERIF, fontSize: '12px' });

    // Progress at the top centre, wisdom under it, the run tag at the top right.
    this.progress = scene.add.graphics();
    this.roomText = smallText(scene, 640, L.progress.y, { fontFamily: SERIF, fontSize: '14px', color: '#ffe7a8' }).setOrigin(0, 0.5).setLetterSpacing(2);
    this.wisdomText = smallText(scene, 640, L.wisdom.y, { fontFamily: SERIF, fontSize: '14px' }).setOrigin(0.5);
    this.runText = smallText(scene, 1256, L.progress.y, { fontFamily: SANS, fontSize: '11px' }).setOrigin(1, 0.5).setAlpha(0.75);

    // Boss bar at the bottom centre with its name above.
    this.boss = scene.add.graphics().setVisible(false);
    this.bossName = scene.add
      .text(640, L.bossName.y, BOSS_NAME, { fontFamily: SERIF, fontSize: '21px', color: '#ffe7a8', stroke: INK, strokeThickness: 4 })
      .setOrigin(0.5)
      .setLetterSpacing(6)
      .setShadow(0, 0, '#f2c46d', 10, false, true)
      .setVisible(false);
    this.bossHp = smallText(scene, 640 + BOSS_BAR_WIDTH / 2 + 14, L.bossBar.y + L.bossBar.h / 2, { fontFamily: SANS, fontSize: '12px', fontStyle: 'bold' })
      .setOrigin(0, 0.5)
      .setVisible(false);

    // The boss-room moment band: a soft line of light behind serif gold capitals.
    this.bannerLight = scene.add.graphics().setAlpha(0).setVisible(false);
    this.drawBannerLight(640, 300);
    this.bannerText = scene.add
      .text(640, 300, 'SALA DO CHEFE', { fontFamily: SERIF, fontSize: '60px', color: '#ffe7a8', stroke: '#3a2a10', strokeThickness: 3 })
      .setOrigin(0.5)
      .setLetterSpacing(16)
      .setShadow(0, 0, '#f2c46d', 22, false, true)
      .setAlpha(0)
      .setVisible(false);

    // Help panel (H): rows created up front for the longest list; setGates re-lays them out.
    this.helpFrame = scene.add.graphics().setVisible(false);
    this.helpTitle = scene.add.text(0, 0, '', { fontFamily: SERIF, fontSize: '18px', color: '#ffe7a8', fontStyle: 'bold' }).setLetterSpacing(2).setVisible(false);
    for (let i = 0; i < HELP_ROWS; i++) {
      this.helpKeys.push(scene.add.text(0, 0, '', { fontFamily: SANS, fontSize: '12px', fontStyle: 'bold', color: '#f2c46d' }).setVisible(false));
      this.helpDescs.push(scene.add.text(0, 0, '', { fontFamily: SERIF, fontSize: `${HELP_FONT_PX}px`, color: CREAM }).setVisible(false));
    }

    this.hintText = smallText(scene, lx, ly - 22, { fontFamily: SERIF, fontSize: '13px' }).setAlpha(0.85);
    this.noticeText = scene.add
      // A dusk plate behind the line (as in the menu), so it reads over the arena; hidden while empty.
      .text(640, L.notice.y, '', { fontFamily: SERIF, fontSize: '15px', color: '#ff9a8a', align: 'center', backgroundColor: 'rgba(20, 26, 60, 0.85)', padding: { x: 14, y: 6 } })
      .setOrigin(0.5)
      .setVisible(false);

    const hud: Array<Graphics | Text> = [
      this.health, this.healthText, this.stamina, this.exhaustedText,
      this.sockets, this.weaponIcon, this.itemIcon, this.powerRing, this.itemKey, this.weaponName,
      this.progress, this.roomText, this.wisdomText, this.runText,
      this.boss, this.bossName, this.bossHp, this.hintText, this.noticeText,
    ];
    const banner = [this.bannerLight, this.bannerText];
    const help = [this.helpFrame, this.helpTitle, ...this.helpKeys, ...this.helpDescs];
    for (const o of hud) o.setScrollFactor(0).setDepth(HUD_DEPTH);
    for (const o of banner) o.setScrollFactor(0).setDepth(BANNER_DEPTH);
    for (const o of help) o.setScrollFactor(0).setDepth(HELP_DEPTH);
    this.objects = [...hud, ...banner, ...help];
    this.setGates(gates);
  }

  update(m: GameplayHudData): void {
    const now = m.nowMs;
    this.updateHealth(m, now);
    this.updateStamina(m, now);
    this.updateLoadout(m, now);
    this.updateProgress(m);
    this.updateBoss(m, now);
    this.runText.setText(runTag(m.run));
  }

  /** An action was denied for lack of stamina: the bar shakes (and pulses red with flashes on). */
  flashStamina(): void {
    this.staminaFlashStart = performance.now();
  }

  toggleHelp(): void {
    this.helpOpen = !this.helpOpen;
    this.showHelp();
  }

  /** A warning line for the whole run (e.g. the run is not being saved) on a dusk plate; '' hides it. */
  setNotice(text: string): void {
    this.noticeText.setText(text).setVisible(text !== '');
  }

  /** The development keys changed (the account changed mid-run): the hint and the help list follow. */
  setGates(gates: HotkeyGates): void {
    this.hintText.setText(hintLine(gates));
    this.layoutHelp(helpLines(gates));
  }

  // --- parts ------------------------------------------------------------------

  /** Redraws `g` only when its signature changed since the last draw. */
  private redraw(g: Graphics, name: string, key: string, draw: (g: Graphics) => void): void {
    if (this.drawn.get(name) === key) return;
    this.drawn.set(name, key);
    g.clear();
    draw(g);
  }

  private updateHealth(m: GameplayHudData, now: number): void {
    if (!this.hpGhost) this.hpGhost = new GhostBar(m.hp);
    this.hpGhost.set(m.hp, now);
    const { x, y, w, h } = HUD_LAYOUT.health;
    const fill = bossBarFill(m.hp, m.maxHp, w);
    const ghost = bossBarFill(this.hpGhost.ghost(now), m.maxHp, w);
    this.redraw(this.health, 'health', `${fill}|${ghost}`, (g) => {
      g.fillStyle(DUSK, 0.85).fillRect(x - 4, y - 4, w + 8, h + 8);
      g.fillStyle(HP_TRACK, 1).fillRect(x, y, w, h);
      if (ghost > fill) g.fillStyle(HP_GHOST, 0.9).fillRect(x, y, ghost, h);
      g.fillStyle(HP_RED, 1).fillRect(x, y, fill, h);
      g.fillStyle(0xff8a78, 0.45).fillRect(x, y + 2, fill, 3); // a sheen along the top of the fill
      g.lineStyle(1.5, GOLD, 0.95).strokeRect(x - 2, y - 2, w + 4, h + 4);
      fillDiamond(g, x - 2, y + h / 2, 7);
      fillDiamond(g, x + w + 2, y + h / 2, 5);
    });
    this.healthText.setText(hpLabel(m.hp, m.maxHp));
  }

  private updateStamina(m: GameplayHudData, now: number): void {
    const { x, y, w, h } = HUD_LAYOUT.stamina;
    const exhausted = m.stamina <= 0;
    const t = now - this.staminaFlashStart;
    const denied = t >= 0 && t < STAMINA_FLASH_MS;
    const dx = denied ? Math.round(Math.sin((t / STAMINA_FLASH_MS) * Math.PI * 6) * STAMINA_SHAKE_PX) : 0;
    const pulse = denied && m.flashes ? Math.round(Math.abs(Math.sin((t / STAMINA_FLASH_MS) * Math.PI * 2)) * 10) / 10 : 0;
    const fill = exhausted ? 0 : bossBarFill(m.stamina, STAMINA_MAX, w);
    this.stamina.setX(dx);
    this.exhaustedText.setX(x + w + 12 + dx).setVisible(exhausted);
    this.redraw(this.stamina, 'stamina', `${fill}|${exhausted}|${pulse}`, (g) => {
      g.fillStyle(DUSK, 0.85).fillRect(x - 4, y - 4, w + 8, h + 8);
      if (exhausted) {
        // Empty: grey and striped, so exhaustion reads by shape and not only by colour.
        g.fillStyle(EXHAUSTED_TRACK, 1).fillRect(x, y, w, h);
        g.lineStyle(2, EXHAUSTED_STRIPE, 1);
        for (let i = 2; i <= w - h; i += 7) g.lineBetween(x + i, y + h, x + i + h, y);
      } else {
        g.fillStyle(STAMINA_TRACK, 1).fillRect(x, y, w, h);
        g.fillStyle(STAMINA_AMBER, 1).fillRect(x, y, fill, h);
        g.fillStyle(0xffe0a0, 0.45).fillRect(x, y + 1, fill, 2);
      }
      if (pulse > 0) g.fillStyle(DENIED_RED, 0.7 * pulse).fillRect(x, y, w, h);
      // Fixed marks at the block costs: a dark notch through the bar and a small gold tooth above it.
      for (const f of this.marks) {
        const mx = Math.round(x + f * w);
        g.lineStyle(2, DUSK, 0.9).lineBetween(mx, y, mx, y + h);
        g.fillStyle(exhausted ? EXHAUSTED_FRAME : LIGHT_GOLD, 1).fillTriangle(mx - 3, y - 5, mx + 3, y - 5, mx, y - 1);
      }
      g.lineStyle(1, exhausted ? EXHAUSTED_FRAME : GOLD, 0.9).strokeRect(x - 2, y - 2, w + 4, h + 4);
    });
  }

  private updateLoadout(m: GameplayHudData, now: number): void {
    if (this.weaponId !== m.weaponId) {
      // The first frame only draws; a later change turns the icon once (old face to the edge, new face back).
      if (this.weaponId !== null) {
        this.previousWeaponId = this.weaponId;
        this.spinStart = now;
      }
      this.weaponId = m.weaponId;
      this.weaponName.setText(m.weaponLabel);
    }
    const t = now - this.spinStart;
    const spinning = t >= 0 && t < WEAPON_SPIN_MS;
    const shown = spinning && t < WEAPON_SPIN_MS / 2 && this.previousWeaponId !== null ? this.previousWeaponId : m.weaponId;
    this.redraw(this.weaponIcon, 'weapon', shown, (g) => drawWeaponIcon(g, shown, 0, 0, WEAPON_ICON));
    this.weaponIcon.setScale(spinning ? Math.max(0.02, Math.abs(Math.cos((t / WEAPON_SPIN_MS) * Math.PI))) : 1, 1);

    if (this.itemShown !== m.heldItem) {
      this.itemShown = m.heldItem;
      this.itemIcon.clear();
      drawItemIcon(this.itemIcon, m.heldItem, 0, 0, ITEM_ICON);
    }

    // Power active: a pulsing gold contour around the item socket; with flashes off, a steady thicker one.
    const pulse = m.powerActive && m.flashes ? Math.round((0.5 + 0.5 * Math.sin(now / 140)) * 10) / 10 : -1;
    this.redraw(this.powerRing, 'power', m.powerActive ? `${m.flashes}|${pulse}` : 'off', (g) => {
      if (!m.powerActive) return;
      // Rounded, a little away from the square socket, so it reads as a glow and not as the socket's own border.
      const s = ITEM_SOCKET;
      if (m.flashes) {
        g.lineStyle(8, GOLD, 0.2 + 0.35 * pulse).strokeRoundedRect(-8, -8, s + 16, s + 16, 9);
        g.lineStyle(2.5, LIGHT_GOLD, 0.55 + 0.45 * pulse).strokeRoundedRect(-7, -7, s + 14, s + 14, 8);
      } else {
        g.lineStyle(3.5, LIGHT_GOLD, 1).strokeRoundedRect(-7, -7, s + 14, s + 14, 8);
      }
    });
  }

  private updateProgress(m: GameplayHudData): void {
    const boss = !!m.bossRoom;
    const wisdom = enemyWisdomLine(boss ? null : m.enemyWisdom);
    this.wisdomText.setText(wisdom).setVisible(wisdom !== '');
    this.roomText.setVisible(!boss);
    this.progress.setVisible(!boss);
    if (boss) return;
    const key = `${m.room}|${m.enc}|${m.encTotal}`;
    if (this.drawn.get('progress') === key) return;
    this.roomText.setText(`SALA ${m.room}`);
    const y = HUD_LAYOUT.progress.y;
    const total = this.roomText.width + 14 + dotsWidth(m.encTotal);
    const left = Math.round(640 - total / 2);
    this.roomText.setX(left);
    const first = left + this.roomText.width + 14 + DOT_SIZE / 2;
    this.redraw(this.progress, 'progress', key, (g) => {
      g.fillStyle(DUSK, 0.55).fillRoundedRect(left - 14, y - 12, total + 28, 24, 12);
      progressDots(m.enc, m.encTotal).forEach((d, i) => {
        const cx = first + i * DOT_STEP;
        if (d.current) {
          fillDiamond(g, cx, y, 6, LIGHT_GOLD);
          g.lineStyle(1.5, GOLD, 0.95).strokeCircle(cx, y, 9);
        } else if (d.filled) {
          fillDiamond(g, cx, y, 6, GOLD);
        } else {
          fillDiamond(g, cx, y, 6, DUSK_LIGHT, 0.9);
          g.lineStyle(1.5, GOLD, 0.75).strokePoints([{ x: cx, y: y - 6 }, { x: cx + 4.2, y }, { x: cx, y: y + 6 }, { x: cx - 4.2, y }], true, true);
        }
      });
    });
  }

  /** Boss-room banner (fades on its own; never pauses anything) and the wide boss bar at the bottom. */
  private updateBoss(m: GameplayHudData, now: number): void {
    const boss = !!m.bossRoom;
    if (boss && !this.wasBossRoom) {
      this.bannerStart = now;
      this.bossGhost = new GhostBar(m.enemyHp);
    }
    this.wasBossRoom = boss;
    const alpha = boss && this.bannerStart >= 0 ? bannerAlpha(now - this.bannerStart) : 0;
    this.bannerText.setAlpha(alpha).setVisible(alpha > 0);
    this.bannerLight.setAlpha(alpha).setVisible(alpha > 0);
    for (const o of [this.boss, this.bossName, this.bossHp]) o.setVisible(boss);
    if (!boss || !this.bossGhost) return;
    this.bossGhost.set(m.enemyHp, now);
    const { w, h, y } = HUD_LAYOUT.bossBar;
    const x = 640 - w / 2;
    const fill = bossBarFill(m.enemyHp, m.enemyMaxHp, w);
    const ghost = bossBarFill(this.bossGhost.ghost(now), m.enemyMaxHp, w);
    this.redraw(this.boss, 'boss', `${fill}|${ghost}`, (g) => {
      g.fillStyle(DUSK, 0.85).fillRect(x - 5, y - 5, w + 10, h + 10);
      g.fillStyle(BOSS_TRACK, 1).fillRect(x, y, w, h);
      if (ghost > fill) g.fillStyle(BOSS_GHOST, 0.85).fillRect(x, y, ghost, h);
      g.fillStyle(BOSS_RED, 1).fillRect(x, y, fill, h);
      g.fillStyle(0xff7060, 0.4).fillRect(x, y + 2, fill, 3);
      g.lineStyle(1.5, GOLD, 0.95).strokeRect(x - 2, y - 2, w + 4, h + 4);
      fillDiamond(g, x - 3, y + h / 2, 9);
      fillDiamond(g, x + w + 3, y + h / 2, 9);
      // Two thin gold rules reaching out from the name.
      const half = this.bossName.width / 2 + 18;
      const ny = HUD_LAYOUT.bossName.y;
      g.lineStyle(1, GOLD, 0.7).lineBetween(640 - half - 130, ny, 640 - half, ny).lineBetween(640 + half, ny, 640 + half + 130, ny);
      fillDiamond(g, 640 - half, ny, 4);
      fillDiamond(g, 640 + half, ny, 4);
    });
    this.bossHp.setText(bossBarLabel(m.enemyHp, m.enemyMaxHp));
  }

  private drawSocket(x: number, y: number, s: number): void {
    const g = this.sockets;
    g.fillStyle(0x0e1230, 0.55).fillRect(x - 3, y - 2, s + 6, s + 6); // soft drop shadow
    g.fillGradientStyle(DUSK_LIGHT, DUSK_LIGHT, DUSK, DUSK, 0.95).fillRect(x, y, s, s);
    g.lineStyle(2, GOLD, 0.95).strokeRect(x, y, s, s);
    g.lineStyle(1, GOLD, 0.4).strokeRect(x + 3, y + 3, s - 6, s - 6);
    for (const [cx, cy] of [[x, y], [x + s, y], [x, y + s]]) fillDiamond(g, cx, cy, 4, LIGHT_GOLD);
  }

  /** A horizontal line of light that fades out towards both ends: a bright core and a wide soft halo. */
  private drawBannerLight(cx: number, cy: number): void {
    const g = this.bannerLight;
    const half = 420;
    const n = 42;
    const seg = (2 * half) / n;
    for (let i = 0; i < n; i++) {
      const k = Math.sin((Math.PI * (i + 0.5)) / n); // 0 at the ends, 1 in the middle
      const sx = cx - half + i * seg;
      // A dusk veil under the light so the gold capitals read over the light stone; it fades out with the line.
      g.fillStyle(DUSK, 0.45 * k).fillRect(sx, cy - 46, seg + 0.5, 92);
      g.fillStyle(GOLD, 0.1 * k).fillRect(sx, cy - 30, seg + 0.5, 60);
      g.fillStyle(GOLD, 0.22 * k).fillRect(sx, cy - 10, seg + 0.5, 20);
      g.fillStyle(LIGHT_GOLD, 0.9 * k * k).fillRect(sx, cy + 36, seg + 0.5, 2);
      g.fillStyle(LIGHT_GOLD, 0.6 * k * k).fillRect(sx, cy - 38, seg + 0.5, 1);
    }
  }

  /** Lays the help list out in two columns on its gilded panel, shrinking the type if it would reach the boss bar. */
  private layoutHelp(lines: readonly string[]): void {
    const { x, y, w, maxBottom } = HUD_LAYOUT.help;
    const rows = lines.slice(1).map(splitHelpLine).filter((r): r is { key: string; desc: string } => r !== null).slice(0, HELP_ROWS);
    this.helpTitle.setText(lines[0] ?? '');
    let bottom = 0;
    for (let px = HELP_FONT_PX; px >= HELP_MIN_FONT_PX; px--) {
      let cy = y + HELP_PAD_Y;
      this.helpTitle.setPosition(x + HELP_PAD_X, cy);
      cy += this.helpTitle.height + 8;
      rows.forEach((r, i) => {
        const key = this.helpKeys[i].setText(r.key).setFontSize(px - 2).setPosition(x + HELP_PAD_X, cy + 1);
        const desc = this.helpDescs[i]
          .setText(r.desc)
          .setFontSize(px)
          .setWordWrapWidth(w - 2 * HELP_PAD_X - HELP_KEY_COL)
          .setPosition(x + HELP_PAD_X + HELP_KEY_COL, cy);
        cy += Math.max(key.height, desc.height) + Math.round(px * 0.35);
      });
      bottom = cy + HELP_PAD_Y - 6;
      if (bottom <= maxBottom) break;
    }
    bottom = Math.min(bottom, maxBottom);
    this.helpRowsUsed = rows.length;
    this.helpFrame.clear();
    drawGildedFrame(this.helpFrame, x, y, w, bottom - y);
    this.showHelp();
  }

  private showHelp(): void {
    const on = this.helpOpen;
    this.helpFrame.setVisible(on);
    this.helpTitle.setVisible(on);
    this.helpKeys.forEach((t, i) => t.setVisible(on && i < this.helpRowsUsed));
    this.helpDescs.forEach((t, i) => t.setVisible(on && i < this.helpRowsUsed));
  }
}
