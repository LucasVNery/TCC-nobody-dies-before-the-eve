import type Phaser from 'phaser';
import { EnemyBarVisibility, enemyBarShown } from '../../visual/hud/enemyBarVisibility';
import { GhostBar } from '../../visual/hud/ghostBar';

const BAR_W = 48;
const BAR_H = 5;
/** Gap between the top of the enemy sprite and the bar, px. */
const HEAD_GAP = 14;
const FILL = 0xd23b3b;
const GHOST = 0xffb4a0;
const FRAME = 0x1b1020;

export interface EnemyBarState {
  /** Encounter identity, `run/room/enc`. */
  key: string;
  hp: number;
  maxHp: number;
  dead: boolean;
  bossRoom: boolean;
  /** Container position of the enemy sprite (screen space, world camera). */
  x: number;
  /** Screen y of the top of the enemy sprite. */
  topY: number;
  /** Depth of the enemy sprite. */
  depth: number;
}

/**
 * Small health bar over a common enemy's head, shown after the first hit and for a few seconds after the last.
 * A world-space Graphics (it must exist before CameraRig.attach, and is not in the UI list).
 */
export class EnemyHealthView {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly visibility = new EnemyBarVisibility();
  private ghost = new GhostBar(0);
  private key = '';

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setVisible(false);
  }

  /** An `enemy.hurt` landed on the current (non-boss) enemy. */
  hit(nowMs: number, key: string): void {
    this.visibility.hit(nowMs, key);
  }

  update(nowMs: number, s: EnemyBarState): void {
    const shown = enemyBarShown({ recentlyHit: this.visibility.visible(nowMs, s.key), dead: s.dead, bossRoom: s.bossRoom });
    if (s.key !== this.key) {
      this.key = s.key;
      this.ghost = new GhostBar(s.hp);
    }
    this.ghost.set(s.hp, nowMs);
    const g = this.g;
    g.clear();
    g.setVisible(shown);
    if (!shown) return;
    g.setDepth(s.depth + 1);
    const max = Math.max(1, s.maxHp);
    const x = Math.round(s.x - BAR_W / 2);
    const y = Math.round(s.topY - HEAD_GAP - BAR_H);
    const frac = (v: number): number => Math.min(1, Math.max(0, v / max));
    g.fillStyle(FRAME, 0.85);
    g.fillRect(x - 1, y - 1, BAR_W + 2, BAR_H + 2);
    g.fillStyle(GHOST, 1);
    g.fillRect(x, y, BAR_W * frac(this.ghost.ghost(nowMs)), BAR_H);
    g.fillStyle(FILL, 1);
    g.fillRect(x, y, BAR_W * frac(s.hp), BAR_H);
  }
}
