import { describe, expect, it } from 'vitest';
import { arrivalState } from './enemyArrival';

describe('arrivalState', () => {
  it('alpha rises 0 to 1 over 400 ms', () => {
    expect(arrivalState(0).alpha).toBe(0);
    expect(arrivalState(200).alpha).toBeGreaterThan(0);
    expect(arrivalState(200).alpha).toBeLessThan(1);
    expect(arrivalState(400).alpha).toBe(1);
    expect(arrivalState(5000).alpha).toBe(1);
  });
  it('ring grows then ends as null', () => {
    expect(arrivalState(0).ring).toBe(0);
    expect(arrivalState(250).ring).toBeCloseTo(0.5);
    expect(arrivalState(499).ring).not.toBeNull();
    expect(arrivalState(500).ring).toBeNull();
    expect(arrivalState(9999).ring).toBeNull();
  });
  it('handles bad input', () => {
    expect(arrivalState(-10).alpha).toBe(0);
    expect(arrivalState(NaN).ring).toBe(0);
  });
});
