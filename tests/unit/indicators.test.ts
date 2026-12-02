// Hand-computed fixture (PROMPT §11): 100 × 100 m fabric, a centreline cross (Σl_i = 200 m,
// Σl_e = 400 m) → 4 islands of 2,500 m²; 4 lots; 1 building of 10 × 20 = 200 m² in the SW lot.
import { describe, expect, it } from 'vitest';
import { clean } from '../../src/clean/pipeline';
import {
  computeIndicators,
  DEFAULT_HEIGHT_SETTINGS,
  levelsOf,
  type HeightSettings,
} from '../../src/indicators/compute';
import { importHeightsCsv } from '../../src/io/heightsCsv';
import { rawOf, rect } from '../fixtures/rawBuilder';
import type { Pt } from '../../src/dxf/types';

const CROSS: Pt[][] = [
  [
    [50, 0],
    [50, 100],
  ],
  [
    [0, 50],
    [100, 50],
  ],
];
const S = DEFAULT_HEIGHT_SETTINGS;

describe('height → levels', () => {
  it('uses floor(height / floorToFloor)', () => {
    expect(levelsOf({ mode: 'height', value: 9 }, S).levels).toBe(3);
    expect(levelsOf({ mode: 'height', value: 8.99 }, S).levels).toBe(2);
    expect(levelsOf({ mode: 'height', value: 12 }, { ...S, floorToFloor: 4 }).levels).toBe(3);
  });
  it('below one floor → 0 levels with a warning, or 1 level if enabled', () => {
    const r = levelsOf({ mode: 'height', value: 2.5 }, S);
    expect(r).toMatchObject({ levels: 0, belowFloor: true });
    const s2: HeightSettings = { ...S, subFloorAsOne: true };
    expect(levelsOf({ mode: 'height', value: 2.5 }, s2).levels).toBe(1);
  });
  it('levels mode implies height = levels × floorToFloor; unset uses the default', () => {
    expect(levelsOf({ mode: 'levels', value: 4 }, S)).toMatchObject({ levels: 4, height: 12, set: true });
    expect(levelsOf(undefined, { ...S, defaultLevels: 2 })).toMatchObject({
      levels: 2,
      height: 6,
      set: false,
    });
  });
});

describe('indicators on the 100 × 100 m fixture', () => {
  const lots = [
    [rect(0, 0, 50, 50)],
    [rect(50, 0, 100, 50)],
    [rect(0, 50, 50, 100)],
    [rect(50, 50, 100, 100)],
  ];
  const r = clean(
    rawOf({ external: rect(0, 0, 100, 100), internal: CROSS, lots, buildings: [[rect(10, 10, 20, 30)]] }),
  );
  const b = r.buildings[0]!;
  const ind = computeIndicators(r, { [b.id]: { mode: 'height', value: 9 } }, S);

  it('building: 3 levels, GFA = 600 m²', () => {
    expect(ind.buildings.get(b.id)).toMatchObject({ levels: 3, gfa: 600 });
  });

  it('lot with the building: GSI 0.08, FSI 0.24, L 3, OSR 3.8333', () => {
    const l = ind.lots.get(b.lotId!)!;
    expect(l.A).toBeCloseTo(2500, 6);
    expect(l.GSI).toBeCloseTo(0.08, 9);
    expect(l.FSI).toBeCloseTo(0.24, 9);
    expect(l.L).toBeCloseTo(3, 9);
    expect(l.OSR).toBeCloseTo(0.92 / 0.24, 9);
  });

  it('empty lots: GSI = FSI = 0, L and OSR undefined', () => {
    const empty = r.lots.filter((l) => l.id !== b.lotId).map((l) => ind.lots.get(l.id)!);
    expect(empty).toHaveLength(3);
    for (const e of empty) expect(e).toMatchObject({ GSI: 0, FSI: 0, L: null, OSR: null, n: 0 });
  });

  it('island = lot here (lots fill the islands, tare 0)', () => {
    const i = ind.islands.get(b.islandId!)!;
    expect(i.GSI).toBeCloseTo(0.08, 9);
    expect(i.FSI).toBeCloseTo(0.24, 9);
    expect(i.T).toBeCloseTo(0, 9);
  });

  it('fabric: GSI 0.02, FSI 0.06, L 3, OSR 16.333, N_f = (200 + 400/2)/10,000 = 0.04 m/m²', () => {
    const f = ind.fabric;
    expect(f.A).toBeCloseTo(10000, 6);
    expect(f.GSI).toBeCloseTo(0.02, 9);
    expect(f.FSI).toBeCloseTo(0.06, 9);
    expect(f.L).toBeCloseTo(3, 9);
    expect(f.OSR).toBeCloseTo(0.98 / 0.06, 9);
    expect(f.lI).toBeCloseTo(200, 6);
    expect(f.lE).toBeCloseTo(400, 6);
    expect(f.N).toBeCloseTo(0.04, 9);
    expect(f.N! * 10000).toBeCloseTo(400, 6); // m/ha
    expect('T' in f).toBe(false); // no fabric tare (DECISOES D36)
  });

  it('island tare with smaller lots: T = 1 − 1,600/2,500 = 0.36', () => {
    const small = [
      [rect(5, 5, 45, 45)],
      [rect(55, 5, 95, 45)],
      [rect(5, 55, 45, 95)],
      [rect(55, 55, 95, 95)],
    ];
    const r2 = clean(rawOf({ external: rect(0, 0, 100, 100), internal: CROSS, lots: small }));
    const ind2 = computeIndicators(r2, {}, S);
    for (const i of ind2.islands.values()) expect(i.T).toBeCloseTo(0.36, 9);
  });

  it('a building without a lot counts for the island and the fabric only', () => {
    const r3 = clean(
      rawOf({
        external: rect(0, 0, 100, 100),
        internal: CROSS,
        lots: [[rect(0, 0, 10, 10)]],
        buildings: [[rect(30, 30, 40, 40)]],
      }),
    );
    const ind3 = computeIndicators(r3, {}, S);
    const bb = r3.buildings[0]!;
    expect(bb.lotId).toBeNull();
    expect(ind3.lots.get(r3.lots[0]!.id)!.B).toBe(0);
    expect(ind3.islands.get(bb.islandId!)!.B).toBeCloseTo(100, 6);
    expect(ind3.fabric.B).toBeCloseTo(100, 6);
  });

  it('heights change only the floor area, not the footprint (no re-cleaning)', () => {
    const lo = computeIndicators(r, { [b.id]: { mode: 'levels', value: 5 } }, S);
    expect(lo.fabric.F).toBeCloseTo(1000, 6);
    expect(lo.fabric.B).toBeCloseTo(200, 6);
  });
});

describe('closed outline inside another building', () => {
  // 20 × 20 building with a concentric 10 × 10 outline
  const r = clean(
    rawOf({
      external: rect(0, 0, 100, 100),
      lots: [[rect(0, 0, 50, 50)]],
      buildings: [[rect(10, 10, 30, 30)], [rect(15, 15, 25, 25)]],
    }),
  );
  const inner = r.buildings.find((b) => b.flags.includes('insideBuilding'))!;
  const outer = r.buildings.find((b) => b !== inner)!;
  const at = (heights: Parameters<typeof computeIndicators>[1]) => computeIndicators(r, heights, S).fabric;
  const three = { mode: 'levels', value: 3 } as const;

  it('is a courtyard unless it has a height above 0', () => {
    expect(at({ [outer.id]: three, [inner.id]: { mode: 'height', value: 0 } })).toMatchObject({
      B: 300,
      F: 900,
      n: 1,
    });
    expect(at({ [outer.id]: three, [inner.id]: { mode: 'levels', value: 0 } })).toMatchObject({
      B: 300,
      n: 1,
    });
    expect(at({ [outer.id]: three })).toMatchObject({ B: 300, F: 900, n: 1 }); // no height
    expect(at({ [outer.id]: three, [inner.id]: { mode: 'height', value: 2 } })).toMatchObject({
      B: 400,
      n: 2,
    });
  });
  it('a building inside the courtyard outline is a building, whatever the drawing order', () => {
    const rings = [[rect(10, 10, 30, 30)], [rect(15, 15, 25, 25)], [rect(18, 18, 20, 20)]];
    for (const buildings of [rings, [...rings].reverse(), [rings[0]!, rings[2]!, rings[1]!]]) {
      const c = clean(rawOf({ external: rect(0, 0, 100, 100), lots: [[rect(0, 0, 50, 50)]], buildings }));
      expect(computeIndicators(c, {}, S).fabric).toMatchObject({ B: 304, n: 2 });
    }
  });
  it('height 0 on a building that is not inside another keeps its footprint', () => {
    expect(at({ [outer.id]: { mode: 'height', value: 0 } })).toMatchObject({ B: 300, F: 0, n: 1 });
  });
  it('heights CSV: with the same centroid, the 0 goes to the inner outline in any order', () => {
    for (const rows of [
      ['x,20,20,9,', 'y,20,20,0,'],
      ['y,20,20,0,', 'x,20,20,9,'],
    ]) {
      const { items } = importHeightsCsv(['id,cx,cy,altura,pavimentos', ...rows].join('\n'), r);
      expect(Object.fromEntries(items)).toEqual({
        [outer.id]: { mode: 'height', value: 9 },
        [inner.id]: { mode: 'height', value: 0 },
      });
    }
  });
});
