import { describe, it, expect } from 'vitest';
import { EnemyBarVisibility, ENEMY_BAR_SHOW_MS, enemyBarShown } from './enemyBarVisibility';

describe('EnemyBarVisibility', () => {
  it('hidden until the first hit', () => {
    const v = new EnemyBarVisibility();
    expect(v.visible(0, 'a')).toBe(false);
  });

  it('visible for 3 s after the last hit, then hidden', () => {
    const v = new EnemyBarVisibility();
    v.hit(1000, 'a');
    expect(v.visible(1000, 'a')).toBe(true);
    expect(v.visible(1000 + ENEMY_BAR_SHOW_MS - 1, 'a')).toBe(true);
    expect(v.visible(1000 + ENEMY_BAR_SHOW_MS, 'a')).toBe(false);
    v.hit(3500, 'a');
    expect(v.visible(6000, 'a')).toBe(true);
  });

  it('a new enemy resets the visibility window', () => {
    const v = new EnemyBarVisibility();
    v.hit(1000, 'a');
    expect(v.visible(1100, 'b')).toBe(false);
    v.hit(1200, 'b');
    expect(v.visible(1300, 'b')).toBe(true);
    expect(v.visible(1300, 'a')).toBe(false);
  });
});

describe('enemyBarShown', () => {
  it('shows only for a hit, living, common enemy', () => {
    expect(enemyBarShown({ recentlyHit: true, dead: false, bossRoom: false })).toBe(true);
    expect(enemyBarShown({ recentlyHit: false, dead: false, bossRoom: false })).toBe(false);
    expect(enemyBarShown({ recentlyHit: true, dead: true, bossRoom: false })).toBe(false);
    expect(enemyBarShown({ recentlyHit: true, dead: false, bossRoom: true })).toBe(false);
  });
});
