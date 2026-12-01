// Curve approximation: bulges, arcs, ellipses, B-splines → polylines.
import type { Pt } from './types';

const TAU = Math.PI * 2;

function steps(sweep: number, stepDeg: number): number {
  return Math.max(1, Math.ceil(Math.abs(sweep) / ((stepDeg * Math.PI) / 180)));
}

/**
 * Points strictly after `p` up to and including `q` for a segment p→q with the given bulge
 * (bulge = tan(θ/4), positive = counter-clockwise).
 */
export function bulgePoints(p: Pt, q: Pt, bulge: number, stepDeg: number): Pt[] {
  if (Math.abs(bulge) < 1e-12) return [q];
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const chord = Math.hypot(dx, dy);
  if (chord === 0) return [q];
  const theta = 4 * Math.atan(bulge);
  // centre = midpoint + k · perp(chord), with k = (1 − b²) / (4b)
  const k = (1 - bulge * bulge) / (4 * bulge);
  const cx = (p[0] + q[0]) / 2 - k * dy;
  const cy = (p[1] + q[1]) / 2 + k * dx;
  const r = Math.hypot(p[0] - cx, p[1] - cy);
  const a0 = Math.atan2(p[1] - cy, p[0] - cx);
  const n = steps(theta, stepDeg);
  const out: Pt[] = [];
  for (let i = 1; i < n; i++) {
    const a = a0 + (theta * i) / n;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  out.push(q);
  return out;
}

/** Expand a vertex list with per-vertex bulges. Bulge i applies to segment i → i+1 (wrapping if closed). */
export function expandBulges(
  v: { x: number; y: number; b: number }[],
  closed: boolean,
  stepDeg: number,
): Pt[] {
  if (!v.length) return [];
  const out: Pt[] = [[v[0]!.x, v[0]!.y]];
  const n = v.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = v[i]!;
    const b = v[(i + 1) % n]!;
    out.push(...bulgePoints([a.x, a.y], [b.x, b.y], a.b, stepDeg));
  }
  if (closed) out.pop(); // last point repeats the first; rings are stored open
  return out;
}

/** Arc from start to end angle (radians). ccw=true sweeps counter-clockwise. Includes both ends. */
export function arcPoints(
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  ccw: boolean,
  stepDeg: number,
): Pt[] {
  let sweep = ccw ? a1 - a0 : -(a0 - a1);
  if (ccw) {
    while (sweep <= 0) sweep += TAU;
    while (sweep > TAU + 1e-12) sweep -= TAU;
  } else {
    while (sweep >= 0) sweep -= TAU;
    while (sweep < -TAU - 1e-12) sweep += TAU;
  }
  const n = steps(sweep, stepDeg);
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

/**
 * Ellipse arc. (mx, my) = major-axis endpoint relative to the centre, ratio = minor/major,
 * t0..t1 = parameters (radians).
 */
export function ellipsePoints(
  cx: number,
  cy: number,
  mx: number,
  my: number,
  ratio: number,
  t0: number,
  t1: number,
  ccw: boolean,
  stepDeg: number,
): Pt[] {
  let sweep = t1 - t0;
  if (ccw) while (sweep <= 0) sweep += TAU;
  else while (sweep >= 0) sweep -= TAU;
  const nx = -my * ratio;
  const ny = mx * ratio;
  const n = steps(sweep, stepDeg);
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + (sweep * i) / n;
    const c = Math.cos(t);
    const s = Math.sin(t);
    out.push([cx + mx * c + nx * s, cy + my * c + ny * s]);
  }
  return out;
}

/** Sample a (possibly rational) B-spline with de Boor's algorithm. */
export function splinePoints(
  degree: number,
  knots: number[],
  ctrl: Pt[],
  weights: number[] | null,
  segmentsPerSpan: number,
): Pt[] {
  const n = ctrl.length;
  if (n < 2) return ctrl.slice();
  const p = Math.min(degree, n - 1);
  if (knots.length !== n + p + 1) {
    // invalid knot vector → clamped uniform
    knots = [];
    for (let i = 0; i <= n + p; i++) knots.push(i <= p ? 0 : i >= n ? n - p : i - p);
  }
  const w = weights && weights.length === n ? weights : ctrl.map(() => 1);
  const t0 = knots[p]!;
  const t1 = knots[n]!;
  const total = Math.max(segmentsPerSpan * (n - p), 2);
  const out: Pt[] = [];
  for (let s = 0; s <= total; s++) {
    const t = s === total ? t1 : t0 + ((t1 - t0) * s) / total;
    let k = p;
    while (k < n - 1 && t >= knots[k + 1]!) k++;
    // homogeneous coordinates
    const d: [number, number, number][] = [];
    for (let j = 0; j <= p; j++) {
      const i = k - p + j;
      const wi = w[i]!;
      d.push([ctrl[i]![0] * wi, ctrl[i]![1] * wi, wi]);
    }
    for (let r = 1; r <= p; r++) {
      for (let j = p; j >= r; j--) {
        const i = k - p + j;
        const den = knots[i + p - r + 1]! - knots[i]!;
        const a = den === 0 ? 0 : (t - knots[i]!) / den;
        const dj = d[j]!;
        const dj1 = d[j - 1]!;
        d[j] = [(1 - a) * dj1[0] + a * dj[0], (1 - a) * dj1[1] + a * dj[1], (1 - a) * dj1[2] + a * dj[2]];
      }
    }
    const r = d[p]!;
    out.push([r[0] / r[2], r[1] / r[2]]);
  }
  return out;
}
