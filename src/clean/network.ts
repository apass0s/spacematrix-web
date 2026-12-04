// Network cleaning (PROMPT §4 step 6) and fabric outline.
import type { DxfLine, Pt } from '../dxf/types';
import {
  lineLen,
  makeValid,
  mpArea,
  nodeLines,
  orient,
  polygonize,
  simplifyLine,
  snapPt,
  unionAll,
  type MPoly,
  type Poly,
} from '../geom/jsts';
import { distToSegment, pointInRing } from '../geom/ring';
import type { NetEdge } from '../model/types';
import type { CleanParams } from './params';
import { Report } from './report';

/** Length of the stub appended past a target so that noding always produces a crossing. */
const OVERSHOOT = 0.01;
const ON_EPS = 1e-3;

type Seg = [Pt, Pt];
const key = (p: Pt) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function cleanLine(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const q = snapPt(p);
    const l = out[out.length - 1];
    if (!l || l[0] !== q[0] || l[1] !== q[1]) out.push(q);
  }
  return out;
}

function segsOf(pts: Pt[]): Seg[] {
  const s: Seg[] = [];
  for (let i = 1; i < pts.length; i++) s.push([pts[i - 1]!, pts[i]!]);
  return s;
}

function closestOnSeg(p: Pt, [a, b]: Seg): Pt {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
}

/** Ray p + t·u (t > 0) against segment; returns t or null. */
function raySeg(p: Pt, u: Pt, [a, b]: Seg): number | null {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const den = u[0] * ey - u[1] * ex;
  if (Math.abs(den) < 1e-12) return null;
  const wx = a[0] - p[0];
  const wy = a[1] - p[1];
  const t = (wx * ey - wy * ex) / den;
  const s = (wx * u[1] - wy * u[0]) / den;
  return t > 1e-9 && s >= -1e-9 && s <= 1 + 1e-9 ? t : null;
}

/** Proper intersection point parameter along segment p→q (0..1) with segment s, or null. */
function segSeg(p: Pt, q: Pt, s: Seg): number | null {
  const len = dist(p, q);
  if (!len) return null;
  const u: Pt = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
  const t = raySeg(p, u, s);
  return t !== null && t <= len ? t / len : null;
}

export interface NetworkResult {
  fabric: MPoly;
  fabricRing: Pt[];
  /** Kept, noded edges (external ring pieces, internal edges, long dangles). */
  edges: NetEdge[];
  lInternal: number;
  lExternal: number;
}

/** Build the fabric polygon from the external file. */
function buildFabric(ext: DxfLine[], p: CleanParams, rep: Report): MPoly {
  const polys: MPoly = [];
  const open: Pt[][] = [];
  for (const l of ext) {
    let pts = cleanLine(l.pts);
    const repeats =
      pts.length > 3 && pts[0]![0] === pts[pts.length - 1]![0] && pts[0]![1] === pts[pts.length - 1]![1];
    if (repeats) pts = pts.slice(0, -1);
    const gap = repeats ? 0 : pts.length > 2 ? dist(pts[0]!, pts[pts.length - 1]!) : Infinity;
    if (l.closed || gap <= p.snapTol) {
      if (l.closedImplicitly || (!l.closed && gap === 0))
        rep.add({
          type: 'ringClosed',
          target: 'fabric',
          src: null,
          before: 0,
          after: 0,
          delta: 0,
          unit: 'm',
          at: pts[0]!,
          detail: { implicit: 1 },
        });
      else if (!l.closed)
        rep.add({
          type: 'ringClosed',
          target: 'fabric',
          src: null,
          before: gap,
          after: 0,
          delta: -gap,
          unit: 'm',
          at: pts[0]!,
        });
      polys.push(...makeValid(orient([pts]) as Poly));
    } else open.push(pts);
  }
  if (open.length) {
    // several open pieces: close gaps between them like the internal network, then polygonize
    const viaNetwork = new Report();
    const extended = extendUndershoots(open, [], p, viaNetwork, 'fabric').lines;
    const faces = polygonize(nodeLines(extended));
    // pieces drawn one after the other with gaps above the snap tolerance: chain them into one ring
    const viaChain = new Report();
    const chained = chainRing(open, p, viaChain);
    const area = (q: Poly[]) => Math.max(0, ...q.map((x) => mpArea([x])));
    const useChain = chained.length > 0 && area(chained) > 1.1 * area(faces);
    polys.push(...(useChain ? chained : faces));
    for (const f of (useChain ? viaChain : viaNetwork).fixes) rep.add(f);
  }
  let fabric = unionAll(polys.map((q) => [q]));
  if (fabric.length > 1) {
    fabric.sort((a, b) => mpArea([b]) - mpArea([a]));
    rep.add({
      type: 'externalMultipart',
      target: 'fabric',
      src: null,
      before: fabric.length,
      after: 1,
      delta: 1 - fabric.length,
      unit: 'n',
      at: fabric[1]![0]![0]!,
    });
    fabric = [fabric[0]!];
  }
  // holes in the outline are not meaningful for a fabric: keep the exterior ring only
  return fabric.length ? [[fabric[0]![0]!]] : [];
}

/**
 * Join open pieces of the outline end to end (nearest free end first), bridging gaps up to
 * outlineGapMax with straight segments. Each gap is reported: up to snapTol as a closed ring, above it
 * as a warning, so that the user can check the outline. Pieces that could not be joined are reported.
 */
function chainRing(pieces: Pt[][], p: CleanParams, rep: Report): Poly[] {
  const left = pieces.filter((x) => x.length >= 2).sort((a, b) => lineLen(b) - lineLen(a));
  if (!left.length) return [];
  const ring = left.shift()!.slice();
  const gaps: [Pt, Pt][] = [];
  for (;;) {
    const tail = ring[ring.length - 1]!;
    let best = -1;
    let flip = false;
    let bd = Infinity;
    left.forEach((x, i) => {
      for (const [end, f] of [
        [x[0]!, false],
        [x[x.length - 1]!, true],
      ] as const) {
        const d = dist(tail, end);
        if (d < bd) [bd, best, flip] = [d, i, f];
      }
    });
    if (best < 0 || bd > p.outlineGapMax) break;
    const next = left.splice(best, 1)[0]!;
    const pts = flip ? next.slice().reverse() : next;
    if (bd > 1e-9) gaps.push([tail, pts[0]!]);
    ring.push(...(bd > 1e-9 ? pts : pts.slice(1)));
  }
  const closing = dist(ring[ring.length - 1]!, ring[0]!);
  if (closing > p.outlineGapMax || ring.length < 3) return [];
  if (closing > 1e-9) gaps.push([ring[ring.length - 1]!, ring[0]!]);
  for (const [a, b] of gaps) {
    const d = dist(a, b);
    const at: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    rep.add({
      type: d <= p.snapTol ? 'ringClosed' : 'outlineGapBridged',
      target: 'fabric',
      src: null,
      before: d,
      after: 0,
      delta: -d,
      unit: 'm',
      at,
    });
  }
  for (const x of left)
    rep.add({
      type: 'outlinePieceIgnored',
      target: 'fabric',
      src: null,
      before: lineLen(x),
      after: 0,
      delta: -lineLen(x),
      unit: 'm',
      at: x[Math.floor(x.length / 2)]!,
    });
  return makeValid(orient([ring]) as Poly);
}

/**
 * Close gaps: an endpoint within snapTol of the network (other lines, the fabric ring, or a
 * non-adjacent part of its own line) is connected — to a vertex if one is within tolerance, otherwise
 * by extending along its own direction (≤ 2·snapTol), otherwise to the nearest point. A 1 cm stub is
 * added past the target so noding always creates the node; stubs are pruned later as dangles.
 * Endpoints that already cross the network within maxDangle are overshoots and are left to the pruning.
 */
function extendUndershoots(
  lines: Pt[][],
  fixed: Pt[][],
  p: CleanParams,
  rep: Report,
  target: 'network' | 'fabric',
) {
  const stubTips = new Set<string>();
  const out = lines.map((l) => l.slice());
  for (let k = 0; k < out.length; k++) {
    for (const end of [0, 1] as const) {
      const pts = out[k]!;
      if (pts.length < 2) continue;
      const P = end ? pts[pts.length - 1]! : pts[0]!;
      const Q = end ? pts[pts.length - 2]! : pts[1]!;
      // targets: fixed lines, other lines, own line minus the terminal segment
      const own = end ? pts.slice(0, -1) : pts.slice(1);
      const tsegs: Seg[] = [];
      for (const f of fixed) tsegs.push(...segsOf(f));
      out.forEach((o, j) => j !== k && tsegs.push(...segsOf(o)));
      tsegs.push(...segsOf(own).slice(end ? 0 : 1, end ? -1 : undefined));
      let d = Infinity;
      for (const s of tsegs) d = Math.min(d, distToSegment(P[0], P[1], s[0], s[1]));
      if (d <= 1e-9 || d > p.snapTol) continue;
      // overshoot? the terminal segment already crosses a target close to its end
      let crosses = false;
      for (const s of tsegs) {
        const t = segSeg(Q, P, s);
        if (t !== null && (1 - t) * dist(Q, P) <= p.maxDangle) crosses = true;
      }
      if (crosses) continue;
      const len = dist(P, Q);
      const u: Pt = [(P[0] - Q[0]) / len, (P[1] - Q[1]) / len];
      let add: Pt[];
      // 1) a vertex within tolerance
      let best: Pt | null = null;
      let bd = p.snapTol;
      for (const s of tsegs)
        for (const v of s) {
          const dv = dist(P, v);
          if (dv > 1e-9 && dv <= bd) {
            bd = dv;
            best = v;
          }
        }
      if (best) add = [best];
      else {
        // 2) extend along own direction
        let tHit = Infinity;
        for (const s of tsegs) {
          const t = raySeg(P, u, s);
          if (t !== null && t < tHit) tHit = t;
        }
        if (tHit <= 2 * p.snapTol) {
          add = [[P[0] + u[0] * (tHit + OVERSHOOT), P[1] + u[1] * (tHit + OVERSHOOT)]];
          bd = tHit;
        } else {
          // 3) nearest point on the network
          let N: Pt = P;
          let nd = Infinity;
          for (const s of tsegs) {
            const c = closestOnSeg(P, s);
            const dc = dist(P, c);
            if (dc < nd) {
              nd = dc;
              N = c;
            }
          }
          const v: Pt = [(N[0] - P[0]) / nd, (N[1] - P[1]) / nd];
          add = [[N[0] + v[0] * OVERSHOOT, N[1] + v[1] * OVERSHOOT]];
          bd = nd;
        }
        stubTips.add(key(snapPt(add[0]!)));
      }
      if (end) pts.push(...add);
      else pts.unshift(...add.reverse());
      rep.add({
        type: 'gapClosed',
        target,
        src: k,
        before: d,
        after: 0,
        delta: bd,
        unit: 'm',
        at: P,
        detail: { end: end ? 'end' : 'start' },
      });
    }
  }
  return { lines: out, stubTips };
}

interface GEdge {
  pts: Pt[];
  a: string;
  b: string;
  len: number;
  external: boolean;
  alive: boolean;
}

/** Remove dead-end branches shorter than maxDangle (iteratively). Returns kept branches as dangles. */
function pruneDangles(edges: GEdge[], p: CleanParams, rep: Report, stubTips: Set<string>) {
  const adj = new Map<string, GEdge[]>();
  for (const e of edges) {
    for (const n of [e.a, e.b]) {
      if (!adj.has(n)) adj.set(n, []);
      adj.get(n)!.push(e);
    }
  }
  const deg = (n: string) => adj.get(n)!.filter((e) => e.alive).length;
  /** Walk from a degree-1 node through degree-2 nodes; returns the branch edges. */
  const branch = (start: string) => {
    const path: GEdge[] = [];
    let node = start;
    let prev: GEdge | null = null;
    for (;;) {
      const next = adj.get(node)!.find((e) => e.alive && e !== prev && !path.includes(e));
      if (!next) break;
      path.push(next);
      node = next.a === node ? next.b : next.a;
      prev = next;
      if (deg(node) !== 2) break;
    }
    return { path, end: node };
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of [...adj.keys()].sort()) {
      if (deg(n) !== 1) continue;
      const { path } = branch(n);
      if (path.some((e) => e.external)) continue;
      const L = path.reduce((s, e) => s + e.len, 0);
      if (L < p.maxDangle) {
        path.forEach((e) => (e.alive = false));
        changed = true;
        if (!stubTips.has(n))
          rep.add({
            type: 'shortDangleRemoved',
            target: 'network',
            src: null,
            before: L,
            after: 0,
            delta: -L,
            unit: 'm',
            at: n.split(',').map(Number) as Pt,
          });
      }
    }
  }
  // remaining dangles: long, kept as real network
  const dangles = new Set<GEdge>();
  for (const n of [...adj.keys()].sort()) {
    if (deg(n) !== 1) continue;
    const { path } = branch(n);
    if (path.some((e) => dangles.has(e))) continue;
    path.forEach((e) => dangles.add(e));
    const L = path.reduce((s, e) => s + e.len, 0);
    rep.add({
      type: 'longDangleKept',
      target: 'network',
      src: null,
      before: L,
      after: L,
      delta: 0,
      unit: 'm',
      at: n.split(',').map(Number) as Pt,
    });
  }
  return dangles;
}

export function cleanNetwork(
  external: DxfLine[],
  internal: DxfLine[],
  p: CleanParams,
  rep: Report,
): NetworkResult {
  const fabric = buildFabric(external, p, rep);
  if (!fabric.length) return { fabric, fabricRing: [], edges: [], lInternal: 0, lExternal: 0 };
  const ring = fabric[0]![0]!;
  const ringLine = [...ring, ring[0]!];

  const lines = internal.map((l) => {
    let pts = cleanLine(l.pts);
    if (l.closed && pts.length > 2) pts = [...pts, pts[0]!];
    return pts.length >= 2 ? simplifyLine(pts, p.simplifyTol) : pts;
  });
  const { lines: extended, stubTips } = extendUndershoots(
    lines.filter((l) => l.length >= 2),
    [ringLine],
    p,
    rep,
    'network',
  );

  const noded = nodeLines([...extended, ringLine]);
  const onRing = (q: Pt) => {
    for (let i = 0; i < ring.length; i++)
      if (distToSegment(q[0], q[1], ring[i]!, ring[(i + 1) % ring.length]!) < ON_EPS) return true;
    return false;
  };
  const midpoint = (pts: Pt[]): Pt => {
    const half = lineLen(pts) / 2;
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const s = dist(pts[i - 1]!, pts[i]!);
      if (acc + s >= half) {
        const t = s ? (half - acc) / s : 0;
        return [
          pts[i - 1]![0] + t * (pts[i]![0] - pts[i - 1]![0]),
          pts[i - 1]![1] + t * (pts[i]![1] - pts[i - 1]![1]),
        ];
      }
      acc += s;
    }
    return pts[0]!;
  };

  const edges: GEdge[] = [];
  for (const pts of noded) {
    const len = lineLen(pts);
    if (len < 1e-6) continue;
    const m = midpoint(pts);
    const external = onRing(m) && onRing(pts[0]!) && onRing(pts[pts.length - 1]!);
    const inside = external || pointInRing(m[0], m[1], ring);
    if (!inside) {
      // outside the fabric: clipped (short ones are overshoots past the outline)
      const tip = [pts[0]!, pts[pts.length - 1]!].find((q) => stubTips.has(key(q)));
      if (!tip)
        rep.add({
          type: len < p.maxDangle ? 'shortDangleRemoved' : 'networkClipped',
          target: 'network',
          src: null,
          before: len,
          after: 0,
          delta: -len,
          unit: 'm',
          at: m,
        });
      continue;
    }
    edges.push({ pts, a: key(pts[0]!), b: key(pts[pts.length - 1]!), len, external, alive: true });
  }
  const dangles = pruneDangles(edges, p, rep, stubTips);
  const kept = edges.filter((e) => e.alive);
  const out: NetEdge[] = kept.map((e) => ({
    pts: e.pts,
    length: e.len,
    kind: e.external ? 'external' : dangles.has(e) ? 'dangle' : 'internal',
  }));
  const lInternal = out.filter((e) => e.kind !== 'external').reduce((s, e) => s + e.length, 0);
  const lExternal = lineLen(ringLine);
  return { fabric, fabricRing: ring, edges: out, lInternal, lExternal };
}
