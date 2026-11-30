// Basic ring/polyline utilities on plain coordinate arrays. Rings are stored OPEN (last ≠ first).
import type { BBox, Pt } from '../dxf/types';

/** Signed area (shoelace). Positive = counter-clockwise. */
export function signedArea(ring: Pt[]): number {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % n]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function polygonArea(rings: Pt[][]): number {
  if (!rings.length) return 0;
  return Math.abs(signedArea(rings[0]!)) - rings.slice(1).reduce((s, r) => s + Math.abs(signedArea(r)), 0);
}

export function lineLength(pts: Pt[], closed = false): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  if (closed && pts.length > 1) {
    const a = pts[pts.length - 1]!;
    const b = pts[0]!;
    l += Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
  return l;
}

/** Even–odd point-in-ring test. */
export function pointInRing(x: number, y: number, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0];
    const yi = ring[i]![1];
    const xj = ring[j]![0];
    const yj = ring[j]![1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(x: number, y: number, rings: Pt[][]): boolean {
  if (!rings.length || !pointInRing(x, y, rings[0]!)) return false;
  for (let i = 1; i < rings.length; i++) if (pointInRing(x, y, rings[i]!)) return false;
  return true;
}

/** Drop a closing vertex that repeats the first one (within tol). Returns whether it was closed that way. */
export function openRing(pts: Pt[], tol = 0): { pts: Pt[]; wasClosed: boolean } {
  if (pts.length > 2) {
    const a = pts[0]!;
    const b = pts[pts.length - 1]!;
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol) return { pts: pts.slice(0, -1), wasClosed: true };
  }
  return { pts, wasClosed: false };
}

export function bboxOf(pts: Iterable<Pt>, into?: BBox): BBox {
  const b = into ?? { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of pts) {
    if (p[0] < b.minX) b.minX = p[0];
    if (p[1] < b.minY) b.minY = p[1];
    if (p[0] > b.maxX) b.maxX = p[0];
    if (p[1] > b.maxY) b.maxY = p[1];
  }
  return b;
}

export function distToSegment(x: number, y: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
}

export function distToLine(x: number, y: number, pts: Pt[], closed: boolean): number {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) d = Math.min(d, distToSegment(x, y, pts[i - 1]!, pts[i]!));
  if (closed && pts.length > 2) d = Math.min(d, distToSegment(x, y, pts[pts.length - 1]!, pts[0]!));
  return d;
}

/** Area-weighted centroid of a multi-polygon (rings as Pt[][][]; holes subtract). */
export function centroid(mp: Pt[][][]): Pt {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (const p of mp)
    for (let k = 0; k < p.length; k++) {
      const r = p[k]!;
      for (let i = 0; i < r.length; i++) {
        const u = r[i]!;
        const v = r[(i + 1) % r.length]!;
        const f = u[0] * v[1] - v[0] * u[1];
        a += f;
        cx += (u[0] + v[0]) * f;
        cy += (u[1] + v[1]) * f;
      }
    }
  if (Math.abs(a) < 1e-12) return mp[0]?.[0]?.[0] ?? [NaN, NaN];
  return [cx / (3 * a), cy / (3 * a)];
}
