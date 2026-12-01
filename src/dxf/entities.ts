// Entity → geometry conversion, with INSERT expansion and OCS handling.
import { arcPoints, ellipsePoints, expandBulges, splinePoints } from './curves';
import { num, readDxf, str, DxfError, type Pair, type RawDxf, type RawEntity } from './reader';
import {
  DEFAULT_PARSE_OPTIONS,
  type DxfLine,
  type DxfParseResult,
  type DxfPolygon,
  type Msg,
  type ParseOptions,
  type Pt,
} from './types';
import { bboxOf, pointInRing, signedArea } from '../geom/ring';

const DEG = Math.PI / 180;

/** 2D affine transform [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Affine = [number, number, number, number, number, number];
const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

function apply(t: Affine, p: Pt): Pt {
  return [t[0] * p[0] + t[2] * p[1] + t[4], t[1] * p[0] + t[3] * p[1] + t[5]];
}
function compose(m: Affine, n: Affine): Affine {
  // m ∘ n
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/**
 * Object coordinate system. Only extrusion (0,0,±1) is handled exactly: for (0,0,−1) the arbitrary-axis
 * algorithm gives world X = −OCS X. Other extrusions are projected as if (0,0,1) and reported.
 */
function ocs(e: RawEntity, warn: (m: Msg) => void): Affine {
  const nz = num(e, 230, 1);
  const nx = num(e, 210, 0);
  const ny = num(e, 220, 0);
  if (Math.abs(nx) > 1e-9 || Math.abs(ny) > 1e-9) warn({ code: 'warn.nonPlanarExtrusion' });
  return nz < 0 ? [-1, 0, 0, 1, 0, 0] : IDENTITY;
}

interface Ctx {
  dxf: RawDxf;
  opt: ParseOptions;
  polygons: DxfPolygon[];
  lines: DxfLine[];
  warnings: Map<string, Msg & { count: number }>;
}

function warn(ctx: Ctx, m: Msg) {
  const key = m.code + JSON.stringify(m.params ?? {});
  const w = ctx.warnings.get(key);
  if (w) w.count++;
  else ctx.warnings.set(key, { ...m, count: 1 });
}

// ---------------------------------------------------------------- HATCH

interface HatchPathResult {
  rings: Pt[][];
}

/** Cursor over an entity's pairs. */
class Cursor {
  i = 0;
  constructor(private ps: Pair[]) {}
  peek(): Pair | undefined {
    return this.ps[this.i];
  }
  /** Advance to the next pair with code `c` (not crossing any `stop` code) and return its value. */
  seek(c: number, stop: number[] = []): string | null {
    while (this.i < this.ps.length) {
      const p = this.ps[this.i]!;
      if (p.c === c) {
        this.i++;
        return p.v;
      }
      if (stop.includes(p.c)) return null;
      this.i++;
    }
    return null;
  }
  /** Read the current pair if it has code `c`. */
  take(c: number): string | null {
    const p = this.ps[this.i];
    if (p && p.c === c) {
      this.i++;
      return p.v;
    }
    return null;
  }
  num(c: number, dflt = 0): number {
    const v = this.seek(c);
    return v === null ? dflt : parseFloat(v);
  }
}

function hatchPaths(e: RawEntity, ctx: Ctx): HatchPathResult {
  const cur = new Cursor(e.pairs);
  const nPathsV = cur.seek(91);
  const rings: Pt[][] = [];
  if (nPathsV === null) return { rings };
  const nPaths = parseInt(nPathsV, 10);
  const step = ctx.opt.arcStepDeg;
  for (let p = 0; p < nPaths; p++) {
    const flagsV = cur.seek(92, [75, 76, 98]);
    if (flagsV === null) {
      warn(ctx, { code: 'warn.hatchTruncated' });
      break;
    }
    const flags = parseInt(flagsV, 10);
    if (flags & 2) {
      // Polyline path
      const hasBulge = cur.num(72) !== 0;
      cur.num(73); // is-closed flag: polyline boundary paths are always closed
      const n = cur.num(93);
      const v: { x: number; y: number; b: number }[] = [];
      for (let k = 0; k < n; k++) {
        const x = cur.num(10);
        const y = cur.num(20);
        let b = 0;
        if (hasBulge) {
          const bv = cur.take(42);
          if (bv !== null) b = parseFloat(bv);
        }
        v.push({ x, y, b });
      }
      // drop a repeated closing vertex before expanding (its bulge would create a zero-length arc)
      const f = v[0];
      const l = v[v.length - 1];
      if (v.length > 2 && f && l && f.x === l.x && f.y === l.y) v.pop();
      rings.push(expandBulges(v, true, step));
    } else {
      // Edge path
      const nEdges = cur.num(93);
      const pts: Pt[] = [];
      const push = (seg: Pt[]) => {
        for (const q of seg) {
          const last = pts[pts.length - 1];
          if (!last || Math.hypot(last[0] - q[0], last[1] - q[1]) > 1e-9) pts.push(q);
        }
      };
      for (let k = 0; k < nEdges; k++) {
        const type = cur.num(72);
        if (type === 1) {
          const x1 = cur.num(10);
          const y1 = cur.num(20);
          const x2 = cur.num(11);
          const y2 = cur.num(21);
          push([
            [x1, y1],
            [x2, y2],
          ]);
        } else if (type === 2) {
          const cx = cur.num(10);
          const cy = cur.num(20);
          const r = cur.num(40);
          let a0 = cur.num(50);
          let a1 = cur.num(51);
          const ccw = cur.num(73) !== 0;
          // Clockwise hatch arcs store mirrored angles.
          if (!ccw) {
            a0 = 360 - a0;
            a1 = 360 - a1;
          }
          push(arcPoints(cx, cy, r, a0 * DEG, a1 * DEG, ccw, step));
        } else if (type === 3) {
          const cx = cur.num(10);
          const cy = cur.num(20);
          const mx = cur.num(11);
          const my = cur.num(21);
          const ratio = cur.num(40);
          let t0 = cur.num(50);
          let t1 = cur.num(51);
          const ccw = cur.num(73) !== 0;
          if (!ccw) {
            t0 = 360 - t0;
            t1 = 360 - t1;
          }
          push(ellipsePoints(cx, cy, mx, my, ratio, t0 * DEG, t1 * DEG, ccw, step));
        } else if (type === 4) {
          const degree = cur.num(94);
          const rational = cur.num(73) !== 0;
          cur.num(74); // periodic
          const nk = cur.num(95);
          const nc = cur.num(96);
          const knots: number[] = [];
          for (let j = 0; j < nk; j++) knots.push(cur.num(40));
          const ctrl: Pt[] = [];
          const w: number[] = [];
          for (let j = 0; j < nc; j++) {
            ctrl.push([cur.num(10), cur.num(20)]);
            if (rational) {
              const wv = cur.take(42);
              w.push(wv === null ? 1 : parseFloat(wv));
            }
          }
          // optional fit data (97 + 11/21) and tangents (12/22, 13/23): skipped by the next seek
          push(splinePoints(degree, knots, ctrl, rational ? w : null, ctx.opt.splineSegmentsPerSpan));
        } else {
          warn(ctx, { code: 'warn.unknownHatchEdge', params: { type } });
        }
      }
      if (pts.length > 2) {
        const a = pts[0]!;
        const b = pts[pts.length - 1]!;
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) pts.pop();
      }
      rings.push(pts);
    }
    // source boundary objects: 97 count + 330 handles — skipped by the next seek(92)
  }
  return { rings: rings.filter((r) => r.length >= 3) };
}

/**
 * Sort rings into polygons by containment depth (even depth = outer, odd = hole of the
 * smallest containing outer). Does not trust the "external"/"outermost" flags.
 */
export function ringsToPolygons(rings: Pt[][]): Pt[][][] {
  const info = rings.map((r) => ({ r, a: Math.abs(signedArea(r)) })).filter((x) => x.a > 0);
  info.sort((p, q) => q.a - p.a);
  const parent: number[] = info.map(() => -1);
  const depth: number[] = info.map(() => 0);
  for (let i = 0; i < info.length; i++) {
    // test a point that is not on another ring: midpoint of first edge, nudged inward is overkill here
    const r = info[i]!.r;
    const px = (r[0]![0] + r[1]![0]) / 2;
    const py = (r[0]![1] + r[1]![1]) / 2;
    for (let j = i - 1; j >= 0; j--) {
      if (pointInRing(px, py, info[j]!.r)) {
        parent[i] = j; // smallest container: the latest (smaller) j that contains it
        depth[i] = depth[j]! + 1;
        break;
      }
    }
  }
  const polys = new Map<number, Pt[][]>();
  info.forEach((x, i) => {
    if (depth[i]! % 2 === 0) polys.set(i, [x.r]);
  });
  info.forEach((x, i) => {
    if (depth[i]! % 2 === 1) polys.get(parent[i]!)?.push(x.r);
  });
  return [...polys.values()];
}

// ---------------------------------------------------------------- other entities

function lwpolyline(e: RawEntity, step: number): { pts: Pt[]; closed: boolean } {
  const v: { x: number; y: number; b: number }[] = [];
  let flags = 0;
  for (const p of e.pairs) {
    if (p.c === 70) flags = parseInt(p.v, 10);
    else if (p.c === 10) v.push({ x: parseFloat(p.v), y: NaN, b: 0 });
    else if (p.c === 20 && v.length) v[v.length - 1]!.y = parseFloat(p.v);
    else if (p.c === 42 && v.length) v[v.length - 1]!.b = parseFloat(p.v);
  }
  const closed = (flags & 1) === 1;
  return { pts: expandBulges(v, closed, step), closed };
}

function polyline(e: RawEntity, step: number): { pts: Pt[]; closed: boolean } | null {
  const flags = num(e, 70, 0);
  if (flags & 64) return null; // polyface mesh — not supported
  const v = e.children
    .filter((c) => (num(c, 70, 0) & 128) === 0 || (num(c, 70, 0) & 64) !== 0)
    .map((c) => ({ x: num(c, 10, 0), y: num(c, 20, 0), b: num(c, 42, 0) }));
  const closed = (flags & 1) === 1;
  return { pts: expandBulges(v, closed, step), closed };
}

function emitEntity(e: RawEntity, t: Affine, layerOverride: string | null, ctx: Ctx, depth: number) {
  const layerRaw = str(e, 8, '0');
  const layer = layerOverride && layerRaw === '0' ? layerOverride : layerRaw;
  const handle = str(e, 5, '');
  const step = ctx.opt.arcStepDeg;
  const tt = (o: Affine) => compose(t, o);
  const line = (pts: Pt[], closed: boolean, m: Affine) => {
    if (pts.length >= 2)
      ctx.lines.push({ pts: pts.map((p) => apply(m, p)), closed, layer, handle, entity: e.type });
  };
  switch (e.type) {
    case 'HATCH': {
      const m = tt(ocs(e, (w) => warn(ctx, w)));
      const { rings } = hatchPaths(e, ctx);
      for (const poly of ringsToPolygons(rings.map((r) => r.map((p) => apply(m, p))))) {
        ctx.polygons.push({ rings: poly, layer, handle, entity: 'HATCH' });
      }
      break;
    }
    case 'LWPOLYLINE': {
      const { pts, closed } = lwpolyline(e, step);
      line(pts, closed, tt(ocs(e, (w) => warn(ctx, w))));
      break;
    }
    case 'POLYLINE': {
      const r = polyline(e, step);
      if (!r) warn(ctx, { code: 'warn.unsupportedEntity', params: { type: 'POLYLINE (mesh)' } });
      else line(r.pts, r.closed, tt(ocs(e, (w) => warn(ctx, w))));
      break;
    }
    case 'LINE':
      line(
        [
          [num(e, 10, 0), num(e, 20, 0)],
          [num(e, 11, 0), num(e, 21, 0)],
        ],
        false,
        t,
      );
      break;
    case 'ARC':
      line(
        arcPoints(
          num(e, 10, 0),
          num(e, 20, 0),
          num(e, 40, 0),
          num(e, 50, 0) * DEG,
          num(e, 51, 0) * DEG,
          true,
          step,
        ),
        false,
        tt(ocs(e, (w) => warn(ctx, w))),
      );
      break;
    case 'CIRCLE': {
      const pts = arcPoints(num(e, 10, 0), num(e, 20, 0), num(e, 40, 0), 0, 2 * Math.PI, true, step);
      pts.pop();
      line(pts, true, tt(ocs(e, (w) => warn(ctx, w))));
      break;
    }
    case 'ELLIPSE': {
      const t0 = num(e, 41, 0);
      const t1 = num(e, 42, 2 * Math.PI);
      const full = Math.abs(t1 - t0 - 2 * Math.PI) < 1e-9;
      const pts = ellipsePoints(
        num(e, 10, 0),
        num(e, 20, 0),
        num(e, 11, 1),
        num(e, 21, 0),
        num(e, 40, 1),
        t0,
        t1,
        true,
        step,
      );
      if (full) pts.pop();
      line(pts, full, t);
      break;
    }
    case 'SPLINE': {
      const knots: number[] = [];
      const ctrl: Pt[] = [];
      const fit: Pt[] = [];
      const w: number[] = [];
      for (const p of e.pairs) {
        if (p.c === 40) knots.push(parseFloat(p.v));
        else if (p.c === 10) ctrl.push([parseFloat(p.v), NaN]);
        else if (p.c === 20 && ctrl.length) ctrl[ctrl.length - 1]![1] = parseFloat(p.v);
        else if (p.c === 11) fit.push([parseFloat(p.v), NaN]);
        else if (p.c === 21 && fit.length) fit[fit.length - 1]![1] = parseFloat(p.v);
        else if (p.c === 41) w.push(parseFloat(p.v));
      }
      const flags = num(e, 70, 0);
      const pts =
        ctrl.length >= 2
          ? splinePoints(num(e, 71, 3), knots, ctrl, w.length ? w : null, ctx.opt.splineSegmentsPerSpan)
          : fit;
      line(pts, (flags & 1) === 1, t);
      break;
    }
    case 'INSERT': {
      if (depth > 16) {
        warn(ctx, { code: 'warn.insertTooDeep' });
        break;
      }
      const name = str(e, 2, '');
      const blk = ctx.dxf.blocks.get(name);
      if (!blk) {
        warn(ctx, { code: 'warn.missingBlock', params: { name } });
        break;
      }
      const sx = num(e, 41, 1);
      const sy = num(e, 42, 1);
      const rot = num(e, 50, 0) * DEG;
      const cols = Math.max(1, num(e, 70, 1));
      const rows = Math.max(1, num(e, 71, 1));
      const dc = num(e, 44, 0);
      const dr = num(e, 45, 0);
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const base = ocs(e, (w) => warn(ctx, w));
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          // insertion point + array offset (array spacing is in the rotated frame)
          const ox = j * dc;
          const oy = i * dr;
          const ix = num(e, 10, 0) + ox * cos - oy * sin;
          const iy = num(e, 20, 0) + ox * sin + oy * cos;
          // T(insert) · R(rot) · S(sx, sy) · T(−base)
          const local: Affine = [cos * sx, sin * sx, -sin * sy, cos * sy, ix, iy];
          const withBase = compose(local, [1, 0, 0, 1, -blk.base[0], -blk.base[1]]);
          const m = compose(t, compose(base, withBase));
          for (const child of blk.entities) emitEntity(child, m, layer, ctx, depth + 1);
        }
      }
      break;
    }
    case 'POINT':
    case 'TEXT':
    case 'MTEXT':
    case 'DIMENSION':
    case 'ATTDEF':
    case 'VIEWPORT':
      break; // irrelevant annotation
    default:
      warn(ctx, { code: 'warn.unsupportedEntity', params: { type: e.type } });
  }
}

/** Parse decoded DXF text into geometry (in file units, untransformed coordinates). */
export function parseDxfText(text: string, opt: ParseOptions = DEFAULT_PARSE_OPTIONS): DxfParseResult {
  const dxf = readDxf(text);
  if (!dxf.hasEntities) throw new DxfError('error.noEntities');
  const ctx: Ctx = { dxf, opt, polygons: [], lines: [], warnings: new Map() };
  const entityCounts: Record<string, number> = {};
  for (const e of dxf.entities) {
    entityCounts[e.type] = (entityCounts[e.type] ?? 0) + 1;
    emitEntity(e, IDENTITY, null, ctx, 0);
  }
  const layers: Record<string, number> = {};
  for (const f of [...ctx.polygons, ...ctx.lines]) layers[f.layer] = (layers[f.layer] ?? 0) + 1;
  let bbox = null;
  for (const p of ctx.polygons) for (const r of p.rings) bbox = bboxOf(r, bbox ?? undefined);
  for (const l of ctx.lines) bbox = bboxOf(l.pts, bbox ?? undefined);
  const iu = dxf.header['$INSUNITS']?.[0];
  return {
    version: dxf.header['$ACADVER']?.[0] ?? null,
    insunits: iu === undefined ? null : parseInt(iu, 10),
    polygons: ctx.polygons,
    lines: ctx.lines,
    layers,
    entityCounts,
    bbox,
    warnings: [...ctx.warnings.values()].map(({ count, ...m }) => ({ ...m, params: { ...m.params, count } })),
  };
}
