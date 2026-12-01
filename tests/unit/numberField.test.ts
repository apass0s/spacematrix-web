import { describe, expect, it } from 'vitest';
import { clampNumber, parseNumber } from '../../src/ui/NumberField';

describe('number field parsing and clamping', () => {
  it('parses dot or comma decimals; empty → null; garbage → NaN', () => {
    expect(parseNumber('600')).toBe(600);
    expect(parseNumber('2,5')).toBe(2.5);
    expect(parseNumber(' 0.06 ')).toBe(0.06);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNaN();
  });
  it('clamps only when asked (on commit), and rounds integers', () => {
    expect(clampNumber(6, 10)).toBe(10);
    expect(clampNumber(600, 10)).toBe(600);
    expect(clampNumber(60, 1, 50, true)).toBe(50);
    expect(clampNumber(3.6, 1, undefined, true)).toBe(4);
  });
});
