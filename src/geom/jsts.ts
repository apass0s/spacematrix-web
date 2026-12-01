/* eslint-disable @typescript-eslint/no-explicit-any */
// Typed wrapper around JSTS (noding, polygonize, buffer, simplify, validity, distance) and
// polygon-clipping (booleans). Geometry crosses this boundary as plain arrays:
//   Ring = Pt[] (open: last ≠ first), Poly = Ring[] (outer CCW, holes CW), MPoly = Poly[].
// All coordinates are on a fixed 1 mm grid (PrecisionModel scale 1000) to keep overlays robust.
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import PrecisionModel from 'jsts/org/locationtech/jts/geom/PrecisionModel.js';
import Coordinate from 'jsts/org/locationtech/jts/geom/Coordinate.js';
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js';
import Polygonizer from 'jsts/org/locationtech/jts/operation/polygonize/Polygonizer.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js';
import BufferParameters from 'jsts/org/locationtech/jts/operation/buffer/BufferParameters.js';
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js';
import InteriorPointArea from 'jsts/org/locationtech/jts/algorithm/InteriorPointArea.js';
import DouglasPeuckerSimplifier from 'jsts/org/locationtech/jts/simplify/DouglasPeuckerSimplifier.js';
import pc, { type MultiPolygon as PcMulti } from 'polygon-clipping';
import type { Pt } from '../dxf/types';
import { pointInRing, signedArea } from './ring';

export type Ring = Pt[];
export type Poly = Ring[];
export type MPoly = Poly[];

export const GRID = 1000; // 1 mm
export const snap = (v: number) => Math.round(v * GRID) / GRID;
export const snapPt = (p: Pt): Pt => [snap(p[0]), snap(p[1])];

const gf = new GeometryFactory(new PrecisionModel(GRID));

// ------------------------------------------------------------------ conversion

const coord = (p: Pt) => new Coordinate(p[0], p[1]);

function jRing(r: Ring): any {
  const cs = r.map(coord);
  cs.push(coord(r[0]!));
  return gf.createLinearRing(cs);
}

export function toPolygon(p: Poly): any {
  return gf.createPolygon(
    jRing(p[0]!),
    p.slice(1).map((h) => jRing(h)),
  );
}

export function toGeom(mp: MPoly): any {
  const ps = mp.filter((p) => p.length && p[0]!.length >= 3).map(toPolygon);
  return ps.length === 1 ? ps[0] : gf.createMultiPolygon(ps);
}

export function toLine(pts: Pt[]): any {
  return gf.createLineString(pts.map(coord));
}

export function toLines(lines: Pt[][]): any {
  return gf.createMultiLineString(lines.filter((l) => l.length >= 2).map(toLine));
}

function ringPts(r: any): Ring {
  const cs = r.getCoordinates();
  const out: Ring = [];
  for (let i = 0; i < cs.length - 1; i++) out.push([cs[i].x, cs[i].y]);
  return out;
}

/** Orient: outer CCW, holes CW. */
export function orient(p: Poly): Poly {
  return p.map((r, i) => {
    const a = signedArea(r);
    return (i === 0 ? a < 0 : a > 0) ? r.slice().reverse() : r;
  });
}

/** Extract polygonal parts of any geometry. */
export function fromGeom(g: any): MPoly {
  const out: MPoly = [];
  const visit = (x: any) => {
    const t = x.getGeometryType();
    if (t === 'Polygon') {
      if (x.isEmpty()) return;
      const rings: Poly = [ringPts(x.getExteriorRing())];
      for (let i = 0; i < x.getNumInteriorRing(); i++) rings.push(ringPts(x.getInteriorRingN(i)));
      out.push(orient(rings));
    } else if (t === 'MultiPolygon' || t === 'GeometryCollection') {
      for (let i = 0; i < x.getNumGeometries(); i++) visit(x.getGeometryN(i));
    }
  };
  if (g) visit(g);
  return out;
}

export function linesFromGeom(g: any): Pt[][] {
  const out: Pt[][] = [];
  const visit = (x: any) => {
    const t = x.getGeometryType();
    if (t === 'LineString' || t === 'LinearRing') {
      const cs = x.getCoordinates();
      if (cs.length >= 2) out.push(cs.map((c: any) => [c.x, c.y] as Pt));
    } else if (t === 'MultiLineString' || t === 'GeometryCollection') {
      for (let i = 0; i < x.getNumGeometries(); i++) visit(x.getGeometryN(i));
    }
  };
  if (g) visit(g);
  return out;
}

// ------------------------------------------------------------------ measures

export function mpArea(mp: MPoly): number {
  let a = 0;
  for (const p of mp) {
    a += Math.abs(signedArea(p[0]!));
    for (let i = 1; i < p.length; i++) a -= Math.abs(signedArea(p[i]!));
  }
  return a;
}

export function mpPerimeter(mp: MPoly): number {
  let l = 0;
  for (const p of mp)
    for (const r of p)
      for (let i = 0; i < r.length; i++) {
        const a = r[i]!;
        const b = r[(i + 1) % r.length]!;
        l += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
  return l;
}

export function isValid(mp: MPoly): boolean {
  return IsValidOp.isValid(toGeom(mp));
}

/** A point guaranteed inside the (largest part of the) geometry. */
export function interiorPoint(mp: MPoly): Pt {
  if (!mp.length) return [NaN, NaN];
  const c = InteriorPointArea.getInteriorPoint(toGeom(mp));
  return [c.x, c.y];
}

export { centroid } from './ring';

export function distance(a: MPoly, b: MPoly): number {
  return DistanceOp.distance(toGeom(a), toGeom(b));
}

// ------------------------------------------------------------------ polygon booleans (robust)
// The JSTS 2.12 overlay (pre-OverlayNG) throws TopologyExceptions on real data even with snapping,
// so polygon booleans use polygon-clipping (Martinez–Rueda–Feito, robust). Outputs are snapped back
// to the 1 mm grid. See DECISOES.md D18.

function toPC(mp: MPoly): PcMulti {
  return mp
    .filter((p) => p[0] && p[0].length >= 3)
    .map((p) =>
      p.map((r) => [
        ...r.map((q) => [q[0], q[1]] as [number, number]),
        [r[0]![0], r[0]![1]] as [number, number],
      ]),
    );
}

function fromPC(m: PcMulti): MPoly {
  const out: MPoly = [];
  for (const poly of m) {
    const rings: Poly = [];
    for (const r of poly) {
      const ring: Ring = [];
      for (let i = 0; i < r.length - 1; i++) {
        const q = snapPt(r[i] as Pt);
        const l = ring[ring.length - 1];
        if (!l || l[0] !== q[0] || l[1] !== q[1]) ring.push(q);
      }
      while (
        ring.length > 1 &&
        ring[0]![0] === ring[ring.length - 1]![0] &&
        ring[0]![1] === ring[ring.length - 1]![1]
      )
        ring.pop();
      if (ring.length >= 3 && Math.abs(signedArea(ring)) > 1e-9) rings.push(ring);
      else if (!rings.length) break; // degenerate outer ring: drop the polygon
    }
    if (rings.length) out.push(orient(rings));
  }
  return out;
}

/** Snap every coordinate to the 1 mm grid (dropping repeated vertices). */
const snapMp = (mp: MPoly): MPoly => fromPC(toPC(mp));

/**
 * polygon-clipping can fail ("Unable to complete output ring") when one operand has arbitrary float
 * coordinates and the other lies on the grid; retry once with both operands snapped to 1 mm.
 */
function robust(op: (...g: PcMulti[]) => PcMulti, ...gs: MPoly[]): MPoly {
  try {
    return fromPC(op(...gs.map(toPC)));
  } catch {
    return fromPC(op(...gs.map((g) => toPC(snapMp(g)))));
  }
}

export const intersection = (a: MPoly, b: MPoly): MPoly =>
  a.length && b.length ? robust((x, y) => pc.intersection(x!, y!), a, b) : [];
export const difference = (a: MPoly, b: MPoly): MPoly =>
  !a.length ? [] : !b.length ? a : robust((x, y) => pc.difference(x!, y!), a, b);
export const union2 = (a: MPoly, b: MPoly): MPoly => robust((x, y) => pc.union(x!, y!), a, b);

export function unionAll(parts: MPoly[]): MPoly {
  const ps = parts.filter((p) => p.length);
  if (!ps.length) return [];
  if (ps.length === 1) return ps[0]!;
  return robust((x, ...rest) => pc.union(x!, ...rest), ...ps);
}

/** Length of boundary shared by two polygons: overlap of collinear boundary segments (tolerance 1 mm). */
export function sharedBoundaryLength(a: MPoly, b: MPoly, tol = 1e-3): number {
  const segs = (mp: MPoly) => {
    const s: [Pt, Pt][] = [];
    for (const p of mp)
      for (const r of p) for (let i = 0; i < r.length; i++) s.push([r[i]!, r[(i + 1) % r.length]!]);
    return s;
  };
  const sb = segs(b);
  let total = 0;
  for (const [p, q] of segs(a)) {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < tol) continue;
    const ux = (q[0] - p[0]) / len;
    const uy = (q[1] - p[1]) / len;
    const minX = Math.min(p[0], q[0]) - tol;
    const maxX = Math.max(p[0], q[0]) + tol;
    const minY = Math.min(p[1], q[1]) - tol;
    const maxY = Math.max(p[1], q[1]) + tol;
    for (const [r, s] of sb) {
      if (
        Math.max(r[0], s[0]) < minX ||
        Math.min(r[0], s[0]) > maxX ||
        Math.max(r[1], s[1]) < minY ||
        Math.min(r[1], s[1]) > maxY
      )
        continue;
      // both endpoints of r–s on the line through p–q?
      const dr = Math.abs((r[0] - p[0]) * uy - (r[1] - p[1]) * ux);
      const ds = Math.abs((s[0] - p[0]) * uy - (s[1] - p[1]) * ux);
      if (dr > tol || ds > tol) continue;
      const tr = (r[0] - p[0]) * ux + (r[1] - p[1]) * uy;
      const ts = (s[0] - p[0]) * ux + (s[1] - p[1]) * uy;
      const lo = Math.max(0, Math.min(tr, ts));
      const hi = Math.min(len, Math.max(tr, ts));
      if (hi > lo) total += hi - lo;
    }
  }
  return total;
}

export function lineLen(pts: Pt[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++)
    l += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  return l;
}

// ------------------------------------------------------------------ buffer

export function buffer(mp: MPoly, d: number, quadSegs = 8, mitre = false): MPoly {
  const params = new BufferParameters();
  params.setQuadrantSegments(quadSegs);
  if (mitre) params.setJoinStyle(BufferParameters.JOIN_MITRE);
  return fromGeom(BufferOp.bufferOp(toGeom(mp), d, params));
}

/** Inward offset with mitred joins (keeps corners square); d > 0 shrinks. */
export function insetMitre(mp: MPoly, d: number): MPoly {
  if (d <= 0 || !mp.length) return mp;
  const params = new BufferParameters();
  params.setJoinStyle(BufferParameters.JOIN_MITRE);
  params.setMitreLimit(4);
  params.setQuadrantSegments(2);
  return fromGeom(BufferOp.bufferOp(toGeom(mp), -d, params));
}

/** Polygon covering everything within d of the given lines. */
export function bufferLines(lines: Pt[][], d: number): MPoly {
  return fromGeom(BufferOp.bufferOp(toLines(lines), d));
}

// ------------------------------------------------------------------ simplify

export function simplifyPoly(mp: MPoly, tol: number): MPoly {
  return fromGeom(DouglasPeuckerSimplifier.simplify(toGeom(mp), tol));
}

export function simplifyLine(pts: Pt[], tol: number): Pt[] {
  const g = DouglasPeuckerSimplifier.simplify(toLine(pts), tol);
  return linesFromGeom(g)[0] ?? pts;
}

// ------------------------------------------------------------------ noding & polygonize

/** Node a set of lines: split all of them (including self-intersections) at every intersection. */
export function nodeLines(lines: Pt[][]): Pt[][] {
  if (!lines.length) return [];
  return linesFromGeom(UnaryUnionOp.union(toLines(lines)));
}

/** Polygonize already-noded lines. Returns faces as polygons. */
export function polygonize(noded: Pt[][]): MPoly {
  const pz = new Polygonizer();
  pz.add(toLines(noded));
  const out: MPoly = [];
  for (const g of pz.getPolygons().toArray()) out.push(...fromGeom(g));
  return out;
}

/**
 * Make a polygon valid while keeping all its area under the even–odd rule (like JTS GeometryFixer):
 * node the ring linework, polygonize, keep the faces whose interior point is inside the original rings
 * by even–odd. A bow-tie becomes two triangles (buffer(0) would drop one).
 */
export function makeValid(p: Poly): MPoly {
  const lines = p.filter((r) => r.length >= 3).map((r) => [...r, r[0]!]);
  if (!lines.length) return [];
  const faces = polygonize(nodeLines(lines));
  const keep = faces.filter((f) => {
    const [x, y] = interiorPoint([f]);
    let inside = false;
    for (const r of p) if (pointInRing(x, y, r)) inside = !inside;
    return inside;
  });
  return keep.length ? unionAll(keep.map((f) => [f])) : [];
}
