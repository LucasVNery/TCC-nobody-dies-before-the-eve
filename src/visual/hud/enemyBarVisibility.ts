/** How long an enemy's bar stays visible after the last hit on it (ms). */
export const ENEMY_BAR_SHOW_MS = 3000;

/** Decides when the over-head bar of an enemy is shown: only after it was hit. */
export class EnemyBarVisibility {
  private lastKey: string | null = null;
  private lastHitMs = 0;

  hit(nowMs: number, enemyKey: string): void {
    this.lastKey = enemyKey;
    this.lastHitMs = nowMs;
  }

  visible(nowMs: number, enemyKey: string): boolean {
    return this.lastKey === enemyKey && nowMs - this.lastHitMs < ENEMY_BAR_SHOW_MS;
  }
}
