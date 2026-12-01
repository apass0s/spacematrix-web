// Colour scales shared by the 2D map, the 3D map and the legends (PROMPT §7.1).
import { interpolateViridis } from 'd3-scale-chromatic';

export const NO_DATA = '#cfcfcf';

export type Domain = [number, number];

/** [min, max] of the finite values; a degenerate range is widened so the scale stays defined. */
export function observedRange(values: (number | null | undefined)[]): Domain {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (lo === Infinity) return [0, 1];
  if (hi - lo < 1e-9) return [lo, lo + 1];
  return [lo, hi];
}

/** Sequential, colourblind-safe scale (viridis). Values are clamped to the domain; null → NO_DATA. */
export function colorScale(domain: Domain) {
  const [a, b] = domain;
  const span = b - a || 1;
  const t = (v: number) => Math.max(0, Math.min(1, (v - a) / span));
  return (v: number | null | undefined) =>
    v === null || v === undefined || !Number.isFinite(v) ? NO_DATA : interpolateViridis(t(v));
}

/** CSS gradient for a colour bar. */
export function gradientCss(steps = 10): string {
  const stops = Array.from(
    { length: steps + 1 },
    (_, i) => `${interpolateViridis(i / steps)} ${(i / steps) * 100}%`,
  );
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

/** Viridis colour stops (for drawing the legend into exported images). */
export function viridisStops(n = 11): string[] {
  return Array.from({ length: n }, (_, i) => interpolateViridis(i / (n - 1)));
}

/** Buildings: light = low, dark = high (82 % → 18 % lightness), drawn with a thin white outline. */
export function greyFor(v: number, max: number): string {
  const t = max > 0 ? Math.max(0, Math.min(1, v / max)) : 0;
  return `hsl(220 8% ${Math.round(82 - t * 64)}%)`;
}

export function greyGradientCss(): string {
  return `linear-gradient(to right, ${greyFor(0, 1)}, ${greyFor(1, 1)})`;
}

/** "Nice" ticks for a legend: min, middle, max. */
export function legendTicks([a, b]: Domain): number[] {
  return [a, (a + b) / 2, b];
}
