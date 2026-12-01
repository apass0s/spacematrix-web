// Design tool (PROMPT §8): generate one building per lot of an island from GSI_max, L_max, FSI_max.
// Runs in the worker (uses JSTS buffers). Deterministic for a given seed (lot id = sub-seed).
import type { Pt } from '../dxf/types';
import { bufferLines, difference, insetMitre, mpArea, unionAll, type MPoly } from '../geom/jsts';
import { distToSegment } from '../geom/ring';
import { hashString, mulberry32 } from '../util/prng';
import type { DesignParams } from './params';

export { DEFAULT_DESIGN, type DesignParams } from './params';

export interface LotPlan {
  /** Drawn GSI before adjustment. */
  g0: number;
  /** Levels. */
  L: number;
  /** Final GSI (FSI_max / L when it can be reached, else g0). */
  g: number;
  fsi: number;
  limitedByLmax: boolean;
}

/** Steps 1–3 of §8 for one lot. */
export function planLot(lotId: string, p: DesignParams): LotPlan {
  const lo = p.gsiMinReachFsi ? Math.min(p.gsiMax, Math.max(p.gsiMin, p.fsiMax / Math.max(1, p.lMax))) : p.gsiMin;
  let g0 = p.gsiMax;
  if (p.randomize) {
    const r = mulberry32(hashString(`${p.seed}:${lotId}`))();
    g0 = lo + (p.gsiMax - lo) * r;
  }
  if (!(g0 > 0) || !(p.fsiMax > 0) || p.lMax < 1) return { g0, L: 0, g: 0, fsi: 0, limitedByLmax: false };
  const L = Math.max(1, Math.min(p.lMax, Math.ceil(p.fsiMax / g0 - 1e-9)));
  if (g0 * L >= p.fsiMax - 1e-12) {
    const g = p.fsiMax / L;
    return { g0, L, g, fsi: p.fsiMax, limitedByLmax: false };
  }
  return { g0, L, g: g0, fsi: g0 * L, limitedByLmax: true };
}

const inset = insetMitre;

const largest = (mp: MPoly): MPoly => {
  if (mp.length <= 1) return mp;
  let best = mp[0]!;
  let ba = mpArea([best]);
  for (const q of mp.slice(1)) {
    const a = mpArea([q]);
    if (a > ba) {
      ba = a;
      best = q;
    }
  }
  return [best];
};

/**
 * Bisection on a monotone function of the offset distance until the area matches `target`
 * within `tol` (relative). `areaAt(d)` must be monotone in d.
 */
function bisect(f: (d: number) => { geom: MPoly; area: number }, target: number, lo: number, hi: number, decreasing: boolean, tol = 0.005) {
  let best = f(decreasing ? lo : hi);
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const r = f(mid);
    if (Math.abs(r.area - target) < Math.abs(best.area - target)) best = r;
    if (Math.abs(r.area / target - 1) <= tol) return { ...r, ok: true };
    if (r.area > target === decreasing) lo = mid;
    else hi = mid;
  }
  return { ...best, ok: Math.abs(best.area / target - 1) <= tol };
}

/**
 * Street front of a lot: its edges lying on the OUTER outline of the island's lots (the block as seen
 * from the street). Edges shared with neighbouring lots are inside that outline, and edges facing an
 * interior courtyard or tare area lie on a hole of it, so neither counts. (The island boundary itself
 * cannot be used: islands run to the street centreline, lots stop at the street edge.)
 */
export function frontSegments(lot: MPoly, outlines: Pt[][], tol = 0.05): Pt[][] {
  const out: Pt[][] = [];
  const onOutline = (q: Pt) => {
    for (const ring of outlines) for (let i = 0; i < ring.length; i++) if (distToSegment(q[0], q[1], ring[i]!, ring[(i + 1) % ring.length]!) <= tol) return true;
    return false;
  };
  for (const poly of lot)
    for (const r of poly)
      for (let i = 0; i < r.length; i++) {
        const a = r[i]!;
        const b = r[(i + 1) % r.length]!;
        const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (onOutline(a) && onOutline(b) && onOutline(m)) out.push([a, b]);
      }
  return out;
}

/** Outer outline(s) of a block = exterior rings of the union of its lots. */
export function blockOutlines(lots: MPoly[]): Pt[][] {
  return unionAll(lots).map((poly) => poly[0]!);
}

export interface Footprint {
  geom: MPoly;
  area: number;
  /** Target reached within 0.5 %. */
  ok: boolean;
  /** A front setback was applied (the lot has a street front). */
  front: boolean;
}

/** Step 4: footprint of area g × A_lot by inward offset (or courtyard ring), after the front setback. */
export function footprint(lot: MPoly, g: number, p: Pick<DesignParams, 'typology' | 'frontSetback'>, outlines?: Pt[][]): Footprint {
  const A = mpArea(lot);
  const target = g * A;
  if (!(target > 0)) return { geom: [], area: 0, ok: g === 0, front: false };
  let base = lot;
  let front = false;
  if (p.frontSetback > 0 && outlines) {
    const fronts = frontSegments(lot, outlines);
    if (fronts.length) {
      base = difference(lot, bufferLines(fronts, p.frontSetback));
      front = true;
    }
  }
  const baseArea = mpArea(base);
  if (baseArea <= target * 1.005) return { geom: base, area: baseArea, ok: Math.abs(baseArea / target - 1) <= 0.005, front };
  const size = Math.sqrt(baseArea) + 1;
  if (p.typology === 'courtyard') {
    // outer ring = base; courtyard = base offset inward by d (area grows with d)
    const r = bisect(
      (d) => {
        const geom = difference(base, inset(base, d));
        return { geom, area: mpArea(geom) };
      },
      target,
      0,
      size,
      false,
    );
    return { geom: r.geom, area: r.area, ok: r.ok, front };
  }
  // compact block: largest part of the inward offset (area shrinks with d)
  const r = bisect(
    (d) => {
      const geom = largest(inset(base, d));
      return { geom, area: mpArea(geom) };
    },
    target,
    0,
    size,
    true,
  );
  return { geom: r.geom, area: r.area, ok: r.ok, front };
}

export interface DesignLot {
  id: string;
  geom: MPoly;
}

export interface ProposalBuilding {
  id: string;
  lotId: string;
  geom: MPoly;
  footprint: number;
  levels: number;
  plan: LotPlan;
  ok: boolean;
  /** The front setback was applied to this lot. */
  front: boolean;
}

/** Generate the proposal buildings for the lots of one island. */
export function generate(lots: DesignLot[], p: DesignParams): ProposalBuilding[] {
  const out: ProposalBuilding[] = [];
  const outlines = p.frontSetback > 0 ? blockOutlines(lots.map((l) => l.geom)) : undefined;
  for (const lot of lots) {
    const plan = planLot(lot.id, p);
    if (plan.L === 0 || plan.g === 0) continue;
    const fp = footprint(lot.geom, plan.g, p, outlines);
    if (!fp.geom.length) continue;
    out.push({ id: `P-${lot.id}`, lotId: lot.id, geom: fp.geom, footprint: fp.area, levels: plan.L, plan, ok: fp.ok, front: fp.front });
  }
  return out;
}

