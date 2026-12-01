// Containment by largest share of overlapping area (PROMPT §4 step 8).
import Flatbush from 'flatbush';
import { distance, interiorPoint, intersection, mpArea, type MPoly } from '../geom/jsts';
import { bboxOf } from '../geom/ring';
import type { CleanParams } from './params';
import type { PFeat } from './polygons';
import type { Report } from './report';

const EPS = 0.01;

export function bboxIndex(geoms: MPoly[]): Flatbush {
  const ix = new Flatbush(Math.max(1, geoms.length));
  if (!geoms.length) ix.add(0, 0, 0, 0);
  for (const g of geoms) {
    const b = bboxOf(g.flatMap((q) => q[0]!));
    ix.add(b.minX, b.minY, b.maxX, b.maxY);
  }
  ix.finish();
  return ix;
}

/** Overlap areas of `g` with the candidates of `targets` (sorted by area desc, then index). */
export function overlaps(g: MPoly, targets: MPoly[], ix: Flatbush, pad = 0): { i: number; a: number }[] {
  const b = bboxOf(g.flatMap((q) => q[0]!));
  return ix
    .search(b.minX - pad, b.minY - pad, b.maxX + pad, b.maxY + pad)
    .map((i) => ({ i, a: mpArea(intersection(g, targets[i]!)) }))
    .filter((x) => x.a > EPS)
    .sort((x, y) => y.a - x.a || x.i - y.i);
}

export interface LotPlacement {
  f: PFeat;
  island: number;
  /** Part index when the lot was split along the network. */
  part: number;
}

/** Fraction of `g` inside the fabric. */
function fabricShare(g: MPoly, fabric: MPoly): number {
  const a = mpArea(g);
  return a ? mpArea(intersection(g, fabric)) / a : 0;
}

export function placeLots(
  lots: PFeat[],
  islands: MPoly[],
  fabric: MPoly,
  p: CleanParams,
  rep: Report,
): LotPlacement[] {
  const ix = bboxIndex(islands);
  const out: LotPlacement[] = [];
  for (const f of lots) {
    const area = mpArea(f.geom);
    const fs = fabricShare(f.geom, fabric);
    if (fs <= p.containTol) {
      rep.add({
        type: 'lotOutsideFabric',
        target: 'lot',
        src: f.src,
        before: area,
        after: 0,
        delta: -area,
        unit: 'm2',
        at: interiorPoint(f.geom),
      });
      continue;
    }
    if (fs < 1 - p.containTol) f.flags.push('partlyOutsideFabric');
    const ov = overlaps(f.geom, islands, ix);
    if (!ov.length) {
      rep.add({
        type: 'lotOutsideFabric',
        target: 'lot',
        src: f.src,
        before: area,
        after: 0,
        delta: -area,
        unit: 'm2',
        at: interiorPoint(f.geom),
      });
      continue;
    }
    const share = ov[0]!.a / area;
    if (share >= 1 - p.containTol || ov.length === 1) {
      out.push({ f, island: ov[0]!.i, part: 0 });
      continue;
    }
    if (p.lotSplitRule === 'split') {
      let part = 0;
      for (const o of ov) {
        const geom = intersection(f.geom, islands[o.i]!).filter((q) => mpArea([q]) >= p.minArea);
        if (!geom.length) continue;
        out.push({ f: { src: f.src, geom, flags: [...f.flags, 'splitPart'] }, island: o.i, part: part++ });
      }
      rep.add({
        type: 'lotSplit',
        target: 'lot',
        src: f.src,
        before: 1,
        after: part,
        delta: part - 1,
        unit: 'n',
        at: interiorPoint(f.geom),
        detail: { share: Math.round(share * 1000) / 10 },
      });
    } else {
      f.flags.push('splitAcrossIslands');
      out.push({ f, island: ov[0]!.i, part: 0 });
      rep.add({
        type: 'lotSplitAcrossIslands',
        target: 'lot',
        src: f.src,
        before: area,
        after: ov[0]!.a,
        delta: ov[0]!.a - area,
        unit: 'm2',
        at: interiorPoint(f.geom),
        detail: { share: Math.round(share * 1000) / 10 },
      });
    }
  }
  return out;
}

export interface BuildingPlacement {
  f: PFeat;
  /** Index into the placed lots, or -1. */
  lot: number;
  /** Island index, or -1. */
  island: number;
}

export function placeBuildings(
  buildings: PFeat[],
  lots: MPoly[],
  lotIsland: number[],
  islands: MPoly[],
  fabric: MPoly,
  p: CleanParams,
  rep: Report,
): BuildingPlacement[] {
  const lix = bboxIndex(lots);
  const iix = bboxIndex(islands);
  const out: BuildingPlacement[] = [];
  for (const f of buildings) {
    const area = mpArea(f.geom);
    if (fabricShare(f.geom, fabric) <= p.containTol) {
      rep.add({
        type: 'buildingOutsideFabric',
        target: 'building',
        src: f.src,
        before: area,
        after: 0,
        delta: -area,
        unit: 'm2',
        at: interiorPoint(f.geom),
      });
      continue;
    }
    const ov = overlaps(f.geom, lots, lix);
    if (ov.length) {
      const share = ov[0]!.a / area;
      if (share < 1 - p.containTol) {
        f.flags.push('straddlesLots');
        rep.add({
          type: 'buildingStraddlesLots',
          target: 'building',
          src: f.src,
          before: area,
          after: ov[0]!.a,
          delta: ov[0]!.a - area,
          unit: 'm2',
          at: interiorPoint(f.geom),
          detail: { share: Math.round(share * 1000) / 10, lots: ov.length },
        });
      }
      out.push({ f, lot: ov[0]!.i, island: lotIsland[ov[0]!.i]! });
      continue;
    }
    // no overlapping lot: nearest lot within nearestLotDist
    const b = bboxOf(f.geom.flatMap((q) => q[0]!));
    const d = p.nearestLotDist;
    let best = -1;
    let bd = Infinity;
    for (const i of lix.search(b.minX - d, b.minY - d, b.maxX + d, b.maxY + d).sort((x, y) => x - y)) {
      const di = distance(f.geom, lots[i]!);
      if (di <= d && di < bd) {
        bd = di;
        best = i;
      }
    }
    if (best >= 0) {
      f.flags.push('nearestLot');
      rep.add({
        type: 'buildingNearestLot',
        target: 'building',
        src: f.src,
        before: bd,
        after: 0,
        delta: bd,
        unit: 'm',
        at: interiorPoint(f.geom),
        detail: { lotIdx: best },
      });
      out.push({ f, lot: best, island: lotIsland[best]! });
      continue;
    }
    const io = overlaps(f.geom, islands, iix);
    f.flags.push('noLot');
    rep.add({
      type: 'buildingNoLot',
      target: 'building',
      src: f.src,
      before: area,
      after: area,
      delta: 0,
      unit: 'm2',
      at: interiorPoint(f.geom),
    });
    out.push({ f, lot: -1, island: io.length ? io[0]!.i : -1 });
  }
  return out;
}
