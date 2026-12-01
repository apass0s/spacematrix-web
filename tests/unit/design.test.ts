import { describe, expect, it } from 'vitest';
import {
  blockOutlines,
  DEFAULT_DESIGN,
  footprint,
  frontSegments,
  generate,
  longAxis,
  planLot,
  type DesignParams,
  type LotSettings,
} from '../../src/design/generate';
import {
  DEFAULT_SLICING,
  forLots,
  lotDefaults,
  normalizeParams,
  withFsi,
  withGsi,
  withLevels,
} from '../../src/design/params';
import { intersection, mpArea } from '../../src/geom/jsts';
import type { Pt } from '../../src/dxf/types';
import { rect } from '../fixtures/rawBuilder';

const P = (o: Partial<DesignParams>): DesignParams => ({ ...DEFAULT_DESIGN, ...o });

describe('plan per lot (§8 steps 1–3)', () => {
  it('reaches FSI_max exactly with whole levels, shrinking the footprint (g ≤ GSI_max)', () => {
    expect(planLot('L1', P({ gsiMax: 0.5, lMax: 10, fsiMax: 2 }))).toMatchObject({
      L: 4,
      g: 0.5,
      fsi: 2,
      limitedByLmax: false,
    });
    const p = planLot('L1', P({ gsiMax: 0.3, lMax: 10, fsiMax: 2 }));
    expect(p.L).toBe(7);
    expect(p.g).toBeCloseTo(2 / 7, 12);
    expect(p.g).toBeLessThanOrEqual(0.3);
    expect(p.fsi).toBe(2);
  });
  it('is limited by L_max when g0 × L_max < FSI_max, and flags it', () => {
    expect(planLot('L1', P({ gsiMax: 0.2, lMax: 3, fsiMax: 2 }))).toMatchObject({
      L: 3,
      g: 0.2,
      limitedByLmax: true,
    });
    expect(planLot('L1', P({ gsiMax: 0.2, lMax: 3, fsiMax: 2 })).fsi).toBeCloseTo(0.6, 12);
  });
  it('a lot with specific settings uses its own GSI and L (FSI = GSI × L), not the island rule', () => {
    const p = P({
      gsiMax: 0.5,
      lMax: 10,
      fsiMax: 2,
      lots: { L2: { ...lotDefaults(P({})), gsi: 0.35, L: 7 } },
    });
    expect(planLot('L1', p)).toMatchObject({ L: 4, g: 0.5, fsi: 2, specific: false });
    const l2 = planLot('L2', p);
    expect(l2).toMatchObject({ L: 7, g: 0.35, specific: true, limitedByLmax: false });
    expect(l2.fsi).toBeCloseTo(2.45, 12); // may exceed the island's FSI_max: actual values, not maxima
  });
});

describe('lot sliders: FSI follows GSI × L', () => {
  const s0: LotSettings = { gsi: 0.5, L: 4, frontSetback: 0, slicing: { ...DEFAULT_SLICING } };
  it('moving GSI or L keeps the other one', () => {
    expect(withGsi(s0, 0.3)).toMatchObject({ gsi: 0.3, L: 4 });
    expect(withLevels(s0, 6)).toMatchObject({ gsi: 0.5, L: 6 });
    expect(withLevels(s0, 0).L).toBe(1);
    expect(withGsi(s0, 1.4).gsi).toBe(1);
  });
  it('moving FSI keeps L and recomputes GSI, raising L when GSI would pass 1', () => {
    expect(withFsi(s0, 3)).toMatchObject({ L: 4, gsi: 0.75 });
    const hi = withFsi(s0, 5.5);
    expect(hi.L).toBe(6);
    expect(hi.gsi * hi.L).toBeCloseTo(5.5, 2);
    expect(hi.gsi).toBeLessThanOrEqual(1);
  });
  it('initial lot settings are what the island settings give the lot', () => {
    const d = lotDefaults(P({ gsiMax: 0.3, lMax: 10, fsiMax: 2, frontSetback: 3 }));
    expect(d.L).toBe(7);
    expect(d.gsi).toBeCloseTo(2 / 7, 3);
    expect(d.frontSetback).toBe(3);
  });
});

describe('saved projects from earlier versions', () => {
  it('drops the randomiser and turns per-lot slicing into specific lot settings', () => {
    const old = {
      gsiMax: 0.4,
      randomize: true,
      seed: 3,
      gsiMin: 0.04,
      gsiMinReachFsi: false,
      lMax: 5,
      fsiMax: 1.6,
      frontSetback: 2,
      slicing: { enabled: true, maxArea: 200, gap: 3 },
      lotSlicing: { L7: { enabled: false, maxArea: 300, gap: 4 } },
    };
    const p = normalizeParams(old);
    expect(p).not.toHaveProperty('randomize');
    expect(p).not.toHaveProperty('lotSlicing');
    expect(p.lots.L7).toMatchObject({ gsi: 0.4, L: 4, frontSetback: 2, slicing: { enabled: false } });
    expect(forLots(p, ['L1']).lots).toEqual({});
  });
});

describe('footprint (§8 step 4)', () => {
  const lot = [[rect(0, 0, 20, 30)]];
  it('inward offset matches g × A within 0.5 % and stays inside the lot', () => {
    for (const g of [0.2, 0.45, 0.8]) {
      const f = footprint(lot, g, { frontSetback: 0 });
      expect(f.ok).toBe(true);
      expect(Math.abs(f.area / (g * 600) - 1)).toBeLessThanOrEqual(0.005);
      expect(mpArea(intersection(f.geom, lot))).toBeCloseTo(f.area, 3);
    }
  });
  it('keeps the largest part when the offset splits the lot (dumbbell)', () => {
    const dumbbell: Pt[] = [
      [0, 0],
      [20, 0],
      [20, 9],
      [24, 9],
      [24, 0],
      [34, 0],
      [34, 10],
      [24, 10],
      [24, 10.5],
      [20, 10.5],
      [20, 20],
      [0, 20],
    ];
    const f = footprint([[dumbbell]], 0.3, { frontSetback: 0 });
    expect(f.geom).toHaveLength(1);
    expect(f.ok).toBe(true);
  });
  it('front setback: street sides found on the block outline (not the island boundary), shared sides excluded', () => {
    // two lots forming a block; the island boundary (street centreline) is 5 m away, as in real data
    const L1 = [[rect(0, 0, 20, 30)]];
    const L2 = [[rect(20, 0, 40, 30)]];
    const outlines = blockOutlines([L1, L2]);
    expect(frontSegments(L1, [rect(-5, -5, 45, 35)])).toHaveLength(0); // the old, wrong reference finds nothing
    const fronts = frontSegments(L1, outlines);
    expect(fronts).toHaveLength(3); // west, south, north — not the east side shared with L2
    const f = footprint(L1, 0.3, { frontSetback: 5 }, outlines);
    expect(f.front).toBe(true);
    expect(f.ok).toBe(true);
    const pts = f.geom.flatMap((p) => p[0]!);
    expect(Math.min(...pts.map((q) => q[0]))).toBeGreaterThanOrEqual(5 - 1e-6);
    expect(Math.min(...pts.map((q) => q[1]))).toBeGreaterThanOrEqual(5 - 1e-6);
    expect(Math.max(...pts.map((q) => q[1]))).toBeLessThanOrEqual(25 + 1e-6);
  });
  it('setback changes the footprint; without a street front nothing is applied', () => {
    const L1 = [[rect(0, 0, 20, 30)]];
    const outlines = blockOutlines([L1]);
    const a = footprint(L1, 0.3, { frontSetback: 0 }, outlines);
    const b = footprint(L1, 0.3, { frontSetback: 6 }, outlines);
    expect(b.geom).not.toEqual(a.geom);
    expect(footprint(L1, 0.3, { frontSetback: 6 }, []).front).toBe(false);
  });
});

describe('generate', () => {
  it('one building per lot with levels L; FSI of each lot = FSI_max when reachable', () => {
    const lots = [
      { id: 'L1', geom: [[rect(0, 0, 20, 30)]] },
      { id: 'L2', geom: [[rect(20, 0, 45, 30)]] },
    ];
    const res = generate(lots, P({ gsiMax: 0.5, lMax: 6, fsiMax: 2 }));
    expect(res).toHaveLength(2);
    for (const b of res) {
      const A = mpArea(lots.find((l) => l.id === b.lotId)!.geom);
      expect((b.footprint * b.levels) / A).toBeCloseTo(2, 1);
      expect(b.levels).toBe(4);
    }
  });
});

describe('slicing (blocks along the long axis)', () => {
  const sl = (maxArea: number, gap = 4) => ({ enabled: true, maxArea, gap });
  const extent = (mp: Pt[][][], axis: 0 | 1) => {
    const v = mp.flatMap((p) => p[0]!.map((q) => q[axis]));
    return [Math.min(...v), Math.max(...v)] as const;
  };

  it('long axis is the longer side of the minimum bounding rectangle, also when rotated', () => {
    const [ux, uy] = longAxis([[rect(0, 0, 20, 60)]]);
    expect(Math.abs(uy)).toBeCloseTo(1, 9);
    expect(Math.abs(ux)).toBeCloseTo(0, 9);
    const c = Math.cos(Math.PI / 6);
    const sn = Math.sin(Math.PI / 6);
    const rot = rect(0, 0, 60, 20).map(([x, y]) => [x * c - y * sn, x * sn + y * c] as Pt);
    const u = longAxis([[rot]]);
    expect(Math.abs(u[0] * c + u[1] * sn)).toBeCloseTo(1, 6); // parallel to the rotated 60 m side
  });

  it('n = ⌈target / max block area⌉ blocks, cut perpendicular to the long axis, `gap` apart, area kept', () => {
    // lot 20 × 60 = 1,200 m², g = 0.5 → target 600 m²; max 250 m² per block → 3 blocks
    const f = footprint([[rect(0, 0, 20, 60)]], 0.5, { frontSetback: 0, slicing: sl(250, 4) });
    expect(f.ok).toBe(true);
    expect(f.geom).toHaveLength(3);
    expect(Math.abs(f.area / 600 - 1)).toBeLessThanOrEqual(0.005);
    const parts = f.geom.map((q) => extent([q], 1)).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < parts.length; i++) expect(parts[i]![0] - parts[i - 1]![1]).toBeCloseTo(4, 6);
    for (const q of f.geom) expect(mpArea([q])).toBeLessThanOrEqual(250 + 1e-6);
  });

  it('a rotated lot is sliced across its own long axis', () => {
    const c = Math.cos(Math.PI / 6);
    const sn = Math.sin(Math.PI / 6);
    const rot = rect(0, 0, 60, 20).map(([x, y]) => [x * c - y * sn, x * sn + y * c] as Pt);
    const f = footprint([[rot]], 0.5, { frontSetback: 0, slicing: sl(250, 3) });
    expect(f.geom).toHaveLength(3);
    expect(f.ok).toBe(true);
  });

  it('slicing off, or a footprint below the max block area: one block', () => {
    expect(footprint([[rect(0, 0, 20, 60)]], 0.5, { frontSetback: 0 }).geom).toHaveLength(1);
    expect(footprint([[rect(0, 0, 20, 60)]], 0.5, { frontSetback: 0, slicing: sl(1000) }).geom).toHaveLength(
      1,
    );
  });

  it('island setting applies to every lot; a lot can override it', () => {
    const lots = [
      { id: 'L1', geom: [[rect(0, 0, 20, 60)]] },
      { id: 'L2', geom: [[rect(20, 0, 40, 60)]] },
    ];
    const base = { ...P({ gsiMax: 0.5, lMax: 6, fsiMax: 1.5 }), slicing: sl(250) };
    const both = generate(lots, base);
    expect(both.map((b) => b.geom.length)).toEqual([3, 3]);
    const own = generate(lots, {
      ...base,
      lots: { L2: { ...lotDefaults(base), slicing: { enabled: false, maxArea: 250, gap: 4 } } },
    });
    expect(own.map((b) => b.geom.length)).toEqual([3, 1]);
    // FSI is unchanged by slicing (footprint area kept within 0.5 %)
    for (const b of own)
      expect(Math.abs((b.footprint * b.levels) / 1200 / 1.5 - 1)).toBeLessThanOrEqual(0.006);
  });
});

describe('specific lot settings in the generator', () => {
  it('own GSI, L, setback and slicing for one lot; the other lots follow the island', () => {
    const lots = [
      { id: 'L1', geom: [[rect(0, 0, 20, 60)]] },
      { id: 'L2', geom: [[rect(20, 0, 40, 60)]] },
    ];
    const base = P({ gsiMax: 0.5, lMax: 6, fsiMax: 1.5 });
    const out = generate(lots, {
      ...base,
      lots: { L2: { gsi: 0.3, L: 8, frontSetback: 0, slicing: { enabled: true, maxArea: 150, gap: 2 } } },
    });
    const [b1, b2] = out;
    expect(b1!.levels).toBe(3);
    expect(Math.abs(b1!.footprint / 600 - 1)).toBeLessThanOrEqual(0.005); // island: g = 1.5 / 3 = 0.5
    expect(b1!.geom).toHaveLength(1);
    expect(b2!.levels).toBe(8);
    expect(b2!.plan.specific).toBe(true);
    expect(Math.abs(b2!.footprint / 360 - 1)).toBeLessThanOrEqual(0.005); // 0.3 × 1,200
    expect(b2!.geom).toHaveLength(3); // ⌈360 / 150⌉
  });
});
