import { describe, expect, it } from 'vitest';
import { lRayEnd, niceMax, osrCurve } from '../../src/views/Spacemate';

describe('Spacemate isolines', () => {
  it('L rays end on the right edge or the top edge', () => {
    expect(lRayEnd(2, 4)).toEqual([1, 2]); // FSI = 2 at GSI = 1
    expect(lRayEnd(8, 4)).toEqual([0.5, 4]); // hits the top at GSI = 0.5
  });
  it('OSR curves satisfy OSR = (1 − GSI)/FSI and stay inside the box', () => {
    const c = osrCurve(0.5, 3);
    expect(c.length).toBeGreaterThan(2);
    for (const [g, f] of c) {
      expect(f).toBeLessThanOrEqual(3 + 1e-9);
      if (f > 0) expect((1 - g) / f).toBeCloseTo(0.5, 9);
    }
    expect(c[c.length - 1]).toEqual([1, 0]);
  });
  it('nice axis maxima', () => {
    expect(niceMax(0.83)).toBe(1);
    expect(niceMax(2.2)).toBe(2.5);
    expect(niceMax(13)).toBe(15);
  });
});
