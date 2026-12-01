// Islands = faces of the noded network inside the fabric (PROMPT §4 step 7).
import {
  centroid,
  interiorPoint,
  mpArea,
  polygonize,
  sharedBoundaryLength,
  unionAll,
  type MPoly,
} from '../geom/jsts';
import { bboxOf, pointInRing } from '../geom/ring';
import type { Pt } from '../dxf/types';
import type { NetEdge } from '../model/types';
import type { CleanParams } from './params';
import type { Report } from './report';

export interface Face {
  geom: MPoly;
  area: number;
}

/** Deterministic order: north to south, then west to east (centroids rounded to 1 cm). */
export function byCentroid<T>(items: T[], geomOf: (t: T) => MPoly): T[] {
  const keyed = items.map((t) => {
    const c = centroid(geomOf(t));
    return { t, x: Math.round(c[0] * 100), y: Math.round(c[1] * 100) };
  });
  keyed.sort((a, b) => b.y - a.y || a.x - b.x);
  return keyed.map((k) => k.t);
}

export function padId(prefix: string, i: number, n: number, minDigits: number): string {
  return prefix + String(i + 1).padStart(Math.max(minDigits, String(n).length), '0');
}

export function buildIslands(edges: NetEdge[], fabricRing: Pt[], p: CleanParams, rep: Report): Face[] {
  const faces: Face[] = polygonize(edges.map((e) => e.pts))
    .filter((f) => {
      const [x, y] = interiorPoint([f]);
      return pointInRing(x, y, fabricRing);
    })
    .map((f) => ({ geom: [f], area: mpArea([f]) }));

  // merge tiny faces into the neighbour with the longest shared edge
  for (;;) {
    faces.sort((a, b) => a.area - b.area);
    const tiny = faces.find((f) => f.area < p.minArea);
    if (!tiny || faces.length < 2) break;
    const tb = bboxOf(tiny.geom.flatMap((q) => q[0]!));
    let best: Face | null = null;
    let bestLen = 0;
    for (const g of faces) {
      if (g === tiny) continue;
      const gb = bboxOf(g.geom.flatMap((q) => q[0]!));
      if (gb.minX > tb.maxX || gb.maxX < tb.minX || gb.minY > tb.maxY || gb.maxY < tb.minY) continue;
      const l = sharedBoundaryLength(tiny.geom, g.geom);
      if (l > bestLen) {
        bestLen = l;
        best = g;
      }
    }
    faces.splice(faces.indexOf(tiny), 1);
    if (best) {
      best.geom = unionAll([best.geom, tiny.geom]);
      best.area = mpArea(best.geom);
    }
    rep.add({
      type: 'faceMerged',
      target: 'island',
      src: null,
      before: tiny.area,
      after: 0,
      delta: -tiny.area,
      unit: 'm2',
      at: interiorPoint(tiny.geom),
    });
  }
  return byCentroid(faces, (f) => f.geom);
}
