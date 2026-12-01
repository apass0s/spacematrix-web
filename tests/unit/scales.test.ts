import { describe, expect, it } from 'vitest';
import { colorScale, greyFor, NO_DATA, observedRange } from '../../src/views/scales';

describe('scales', () => {
  it('observed range ignores null/NaN and widens a degenerate range', () => {
    expect(observedRange([0.2, null, 1.5, NaN, 0.7])).toEqual([0.2, 1.5]);
    expect(observedRange([2, 2])).toEqual([2, 3]);
    expect(observedRange([null])).toEqual([0, 1]);
  });
  it('viridis ends, clamping, and no-data colour', () => {
    const s = colorScale([0, 2]);
    expect(s(0)).toBe(s(-5)); // clamped
    expect(s(2)).toBe(s(9));
    expect(s(0)).not.toBe(s(2));
    expect(s(null)).toBe(NO_DATA);
  });
  it('buildings: light = low, dark = high', () => {
    const l = (c: string) => parseInt(/(\d+)%\)$/.exec(c)![1]!, 10);
    expect(l(greyFor(0, 10))).toBeGreaterThan(l(greyFor(10, 10)));
  });
});
