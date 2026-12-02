// Polygon cleaning for lots and buildings (PROMPT §4 steps 1–5).
import Flatbush from 'flatbush';
import type { DxfPolygon, Pt } from '../dxf/types';
import {
  difference,
  interiorPoint,
  intersection,
  isValid,
  makeValid,
  mpArea,
  mpPerimeter,
  orient,
  sharedBoundaryLength,
  simplifyPoly,
  snapPt,
  union2,
  distance,
  type MPoly,
  type Poly,
} from '../geom/jsts';
import { bboxOf } from '../geom/ring';
import type { CleanParams } from './params';
import type { Report, Target } from './report';

export interface PFeat {
  src: number;
  geom: MPoly;
  flags: string[];
}

const OVERLAP_EPS = 0.01; // m² — smaller intersections are numerical noise
const TOUCH_EPS = 0.001; // m

const vertexCount = (mp: MPoly) => mp.reduce((s, p) => s + p.reduce((t, r) => t + r.length, 0), 0);

/** Snap a ring to the 1 mm grid and drop consecutive duplicates (and a closing duplicate). */
export function cleanRing(r: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of r) {
    const q = snapPt(p);
    const last = out[out.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
  }
  while (out.length > 1 && out[0]![0] === out[out.length - 1]![0] && out[0]![1] === out[out.length - 1]![1])
    out.pop();
  return out;
}

/** Keep parts with area ≥ minArea; report the dropped area. */
function dropSmallParts(f: PFeat, target: Target, p: CleanParams, rep: Report) {
  const keep = f.geom.filter((q) => mpArea([q]) >= p.minArea);
  if (keep.length < f.geom.length && keep.length > 0) {
    const before = mpArea(f.geom);
    const dropped = f.geom.filter((q) => !keep.includes(q));
    const after = mpArea(keep);
    rep.add({
      type: 'partDropped',
      target,
      src: f.src,
      before,
      after,
      delta: after - before,
      unit: 'm2',
      at: interiorPoint(dropped),
      detail: { parts: dropped.length },
    });
    f.geom = keep;
  }
}

/** Steps 1–3a: normalise, fix validity, remove tiny and sliver polygons. */
export function normalizePolygons(raw: DxfPolygon[], target: Target, p: CleanParams, rep: Report): PFeat[] {
  const out: PFeat[] = [];
  raw.forEach((rp, src) => {
    const rings = rp.rings.map(cleanRing).filter((r) => r.length >= 3);
    if (!rings.length) {
      rep.add({
        type: 'tinyRemoved',
        target,
        src,
        before: 0,
        after: 0,
        delta: 0,
        unit: 'm2',
        at: rp.rings[0]?.[0] ?? null,
      });
      return;
    }
    const v0 = rp.rings.reduce((s, r) => s + r.length, 0);
    let geom: MPoly = [orient(rings as Poly)];
    if (!isValid(geom)) {
      const before = Math.abs(mpArea(geom));
      geom = makeValid(rings as Poly);
      rep.add({
        type: 'invalidFixed',
        target,
        src,
        before,
        after: mpArea(geom),
        delta: mpArea(geom) - before,
        unit: 'm2',
        at: geom.length ? interiorPoint(geom) : rings[0]![0]!,
      });
    }
    if (geom.length) {
      const simplified = simplifyPoly(geom, p.simplifyTol);
      if (simplified.length) geom = simplified;
    }
    const v1 = vertexCount(geom);
    if (v1 < v0)
      rep.add({
        type: 'verticesRemoved',
        target,
        src,
        before: v0,
        after: v1,
        delta: v1 - v0,
        unit: 'n',
        at: null,
      });
    const f: PFeat = { src, geom, flags: [] };
    dropSmallParts(f, target, p, rep);
    const area = mpArea(f.geom);
    if (area < p.minArea) {
      rep.add({
        type: 'tinyRemoved',
        target,
        src,
        before: area,
        after: 0,
        delta: -area,
        unit: 'm2',
        at: f.geom.length ? interiorPoint(f.geom) : rings[0]![0]!,
      });
      return;
    }
    if (area / mpPerimeter(f.geom) < p.sliverRatio) {
      rep.add({
        type: 'sliverRemoved',
        target,
        src,
        before: area,
        after: 0,
        delta: -area,
        unit: 'm2',
        at: interiorPoint(f.geom),
      });
      return;
    }
    out.push(f);
  });
  return out;
}

/** Remove features that became empty or tiny after trimming, reporting each one. */
function pruneTiny(feats: PFeat[], target: Target, p: CleanParams, rep: Report): PFeat[] {
  return feats.filter((f) => {
    const a = mpArea(f.geom);
    if (a >= p.minArea) return true;
    if (f.geom.length)
      rep.add({
        type: 'tinyRemoved',
        target,
        src: f.src,
        before: a,
        after: 0,
        delta: -a,
        unit: 'm2',
        at: interiorPoint(f.geom),
      });
    return false;
  });
}

function indexOf(feats: PFeat[]): Flatbush {
  const ix = new Flatbush(Math.max(1, feats.length));
  if (!feats.length) ix.add(0, 0, 0, 0);
  for (const f of feats) {
    const b = bboxOf(f.geom.flatMap((q) => q[0]!));
    ix.add(b.minX, b.minY, b.maxX, b.maxY);
  }
  ix.finish();
  return ix;
}

/** Candidate pairs (i < j) whose bounding boxes touch, in deterministic order. */
export function candidatePairs(feats: PFeat[], pad = TOUCH_EPS): [number, number][] {
  const ix = indexOf(feats);
  const pairs: [number, number][] = [];
  feats.forEach((f, i) => {
    const b = bboxOf(f.geom.flatMap((q) => q[0]!));
    for (const j of ix.search(b.minX - pad, b.minY - pad, b.maxX + pad, b.maxY + pad))
      if (j > i) pairs.push([i, j]);
  });
  return pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/**
 * Step 3b: duplicates (IoU) and nested same-kind polygons. A nested polygon is cut out of its container
 * and kept as its own feature. A nested building is flagged: it is a courtyard unless it has a height (computeIndicators).
 */
export function removeDuplicatesAndNested(
  feats: PFeat[],
  target: Target,
  p: CleanParams,
  rep: Report,
): PFeat[] {
  const removed = new Set<number>();
  const containers = new Map<number, number[]>(); // nested → containers
  for (const [i, j] of candidatePairs(feats, 0)) {
    if (removed.has(i) || removed.has(j)) continue;
    const a = feats[i]!;
    const b = feats[j]!;
    const inter = mpArea(intersection(a.geom, b.geom));
    if (inter < OVERLAP_EPS) continue;
    const aa = mpArea(a.geom);
    const ab = mpArea(b.geom);
    const iou = inter / (aa + ab - inter);
    if (iou > p.duplicateIoU) {
      removed.add(j);
      rep.add({
        type: 'duplicateRemoved',
        target,
        src: b.src,
        before: ab,
        after: 0,
        delta: -ab,
        unit: 'm2',
        at: interiorPoint(b.geom),
        detail: { otherSrc: a.src, iou: Math.round(iou * 1000) / 1000 },
      });
      continue;
    }
    const [big, small, aSmall] = aa >= ab ? [a, b, ab] : [b, a, aa];
    if (inter >= (1 - p.containTol) * aSmall) {
      const before = mpArea(big.geom);
      big.geom = difference(big.geom, small.geom);
      rep.add({
        type: 'nestedAsHole',
        target,
        src: big.src,
        before,
        after: mpArea(big.geom),
        delta: mpArea(big.geom) - before,
        unit: 'm2',
        at: interiorPoint(small.geom),
        detail: { otherSrc: small.src },
      });
      dropSmallParts(big, target, p, rep);
      const [si, bi] = small === a ? [i, j] : [j, i];
      containers.set(si, [...(containers.get(si) ?? []), bi]);
    }
  }
  if (target === 'building') {
    // a building standing inside a courtyard outline (even depth) is a building again
    const depth = (i: number): number =>
      Math.max(0, ...(containers.get(i) ?? []).filter((c) => !removed.has(c)).map((c) => depth(c) + 1));
    for (const i of containers.keys()) if (depth(i) % 2) feats[i]!.flags.push('insideBuilding');
  }
  return feats.filter((_, i) => !removed.has(i));
}

/** Step 4: lot overlaps → partition. */
export function resolveLotOverlaps(feats: PFeat[], p: CleanParams, rep: Report): PFeat[] {
  for (const [i, j] of candidatePairs(feats, 0)) {
    const a = feats[i]!;
    const b = feats[j]!;
    const piece = intersection(a.geom, b.geom);
    const pa = mpArea(piece);
    if (pa < OVERLAP_EPS) continue;
    let winner: PFeat;
    if (p.lotOverlapRule === 'largerLot') winner = mpArea(a.geom) >= mpArea(b.geom) ? a : b;
    else {
      const sa = sharedBoundaryLength(difference(a.geom, piece), piece);
      const sb = sharedBoundaryLength(difference(b.geom, piece), piece);
      winner = sa > sb + 1e-6 ? a : sb > sa + 1e-6 ? b : mpArea(a.geom) >= mpArea(b.geom) ? a : b;
    }
    const loser = winner === a ? b : a;
    const before = mpArea(loser.geom);
    loser.geom = difference(loser.geom, piece);
    rep.add({
      type: 'lotOverlapResolved',
      target: 'lot',
      src: loser.src,
      before,
      after: mpArea(loser.geom),
      delta: mpArea(loser.geom) - before,
      unit: 'm2',
      at: interiorPoint(piece),
      detail: { otherSrc: winner.src, rule: p.lotOverlapRule },
    });
    dropSmallParts(loser, 'lot', p, rep);
  }
  return pruneTiny(feats, 'lot', p, rep);
}

/** Step 5: building overlaps (trim the smaller one, or merge). Touching pairs are reported. */
export function resolveBuildingOverlaps(feats: PFeat[], p: CleanParams, rep: Report): PFeat[] {
  const alias = new Map<number, number>(); // merged index → absorbing index
  const cur = (i: number) => {
    while (alias.has(i)) i = alias.get(i)!;
    return i;
  };
  for (const [i0, j0] of candidatePairs(feats)) {
    const i = cur(i0);
    const j = cur(j0);
    if (i === j) continue;
    const a = feats[i]!;
    const b = feats[j]!;
    const piece = intersection(a.geom, b.geom);
    const pa = mpArea(piece);
    if (pa < OVERLAP_EPS) {
      if (distance(a.geom, b.geom) <= TOUCH_EPS)
        rep.add({
          type: 'buildingsTouching',
          target: 'building',
          src: a.src,
          unit: '',
          at: null,
          detail: { otherSrc: b.src },
        });
      continue;
    }
    if (p.buildingOverlapRule === 'merge') {
      const before = mpArea(a.geom) + mpArea(b.geom);
      a.geom = union2(a.geom, b.geom);
      b.geom = [];
      alias.set(j, i);
      rep.add({
        type: 'buildingOverlapMerged',
        target: 'building',
        src: a.src,
        before,
        after: mpArea(a.geom),
        delta: mpArea(a.geom) - before,
        unit: 'm2',
        at: interiorPoint(piece),
        detail: { otherSrc: b.src },
      });
    } else {
      const [big, small] = mpArea(a.geom) >= mpArea(b.geom) ? [a, b] : [b, a];
      const before = mpArea(small.geom);
      small.geom = difference(small.geom, piece);
      rep.add({
        type: 'buildingOverlapTrimmed',
        target: 'building',
        src: small.src,
        before,
        after: mpArea(small.geom),
        delta: mpArea(small.geom) - before,
        unit: 'm2',
        at: interiorPoint(piece),
        detail: { otherSrc: big.src },
      });
      dropSmallParts(small, 'building', p, rep);
    }
  }
  // merged-away buildings have empty geometry and were already reported as merged
  return pruneTiny(
    feats.filter((f) => f.geom.length > 0),
    'building',
    p,
    rep,
  );
}
