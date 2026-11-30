import { describe, expect, it } from 'vitest';
import { clean } from '../../src/clean/pipeline';
import { summarize } from '../../src/clean/report';
import { makeValid, mpArea, sharedBoundaryLength } from '../../src/geom/jsts';
import type { Pt } from '../../src/dxf/types';
import { pointInPolygon } from '../../src/geom/ring';
import { rawFromResult, rawOf, rect } from '../fixtures/rawBuilder';

const SQUARE = rect(0, 0, 100, 100);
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

describe('geometry helpers', () => {
  it('makeValid keeps both lobes of a bow-tie (buffer(0) would drop one)', () => {
    const fixed = makeValid([
      [
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ],
    ]);
    expect(fixed).toHaveLength(2);
    expect(mpArea(fixed)).toBeCloseTo(50, 6);
  });
  it('sharedBoundaryLength counts collinear overlaps only', () => {
    expect(sharedBoundaryLength([[rect(0, 0, 10, 10)]], [[rect(10, 5, 20, 20)]])).toBeCloseTo(5, 9);
    expect(sharedBoundaryLength([[rect(0, 0, 10, 10)]], [[rect(11, 0, 20, 10)]])).toBe(0);
  });
});

describe('network', () => {
  const net = rawOf({
    external: SQUARE,
    internal: [
      [
        [50, 0],
        [50, 99.7], // 0.3 m undershoot at the top
      ],
      [
        [0, 50],
        [100.4, 50], // 0.4 m overshoot past the outline
      ],
      [
        [50, 25],
        [80, 25], // 30 m dead end: real network, kept
      ],
      [
        [25, 50],
        [25, 50.6], // 0.6 m stub: error, removed
      ],
    ],
  });
  const r = clean(net);
  const s = summarize(r.fixes);

  it('closes the gap, removes the overshoot and the short dangle, keeps the long dangle', () => {
    expect(s.gapClosed?.n).toBe(1);
    expect(r.fixes.find((f) => f.type === 'gapClosed')!.before).toBeCloseTo(0.3, 6);
    const removed = r.fixes.filter((f) => f.type === 'shortDangleRemoved').map((f) => f.before!);
    expect(removed.sort()).toEqual([expect.closeTo(0.4, 3), expect.closeTo(0.6, 3)]);
    expect(s.longDangleKept?.n).toBe(1);
    expect(r.network.filter((e) => e.kind === 'dangle').reduce((a, e) => a + e.length, 0)).toBeCloseTo(30, 3);
  });

  it('gives 4 islands tiling the fabric, with ids in reading order (N→S, W→E)', () => {
    expect(r.islands.map((i) => i.id)).toEqual(['I01', 'I02', 'I03', 'I04']);
    for (const i of r.islands) expect(i.area).toBeCloseTo(2500, 3);
    expect(r.fabric.area).toBeCloseTo(10000, 6);
    const c = r.islands.map((i) => i.geom[0]![0]!.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]));
    expect(c[0]![1]).toBeGreaterThan(c[2]![1]); // I01 north of I03
    expect(c[0]![0]).toBeLessThan(c[1]![0]); // I01 west of I02
  });

  it('l_i counts the internal network incl. the long dangle; l_e is the perimeter', () => {
    expect(r.fabric.lInternal).toBeCloseTo(230, 2);
    expect(r.fabric.lExternal).toBeCloseTo(400, 6);
  });

  it('reports the implicitly closed outline', () => {
    expect(s.ringClosed?.n).toBe(1);
  });
});

describe('lots and buildings', () => {
  const tabbed: Pt[] = [
    [0, 0],
    [50, 0],
    [50, 10],
    [51, 10],
    [51, 20],
    [50, 20],
    [50, 50],
    [0, 50],
  ];
  const lots = [[tabbed], [rect(50, 0, 100, 50)], [rect(0, 50, 50, 100)], [rect(0.1, 50, 50.1, 100)], [rect(50, 50, 100, 100)], [rect(60, 60, 70, 70)]];
  const buildings = [
    [rect(65, 65, 75, 75)], // 25 m² in the nested lot, 75 m² in the big one
    [rect(10, 10, 20, 20)],
    [rect(15, 10, 30, 20)], // overlaps the previous by 50 m²
    [rect(5, 30, 5.5, 31)], // 0.5 m²: tiny
    [rect(5, 40, 15, 40.1)], // 10 × 0.1 m: sliver
  ];
  const r = clean(rawOf({ external: SQUARE, internal: CROSS, lots, buildings }));
  const s = summarize(r.fixes);
  const lotWith = (x: number, y: number) => r.lots.find((l) => l.geom.some((q) => pointInPolygon(x, y, q)));

  it('lot overlap: the piece goes to the lot sharing more boundary with it', () => {
    expect(s.lotOverlapResolved?.n).toBe(1);
    expect(lotWith(25, 25)!.area).toBeCloseTo(2500, 3); // tab removed from A
    expect(lotWith(75, 25)!.area).toBeCloseTo(2500, 3);
  });

  it('lot overlap rule "largerLot" gives the piece to the larger lot', () => {
    const r2 = clean(rawOf({ external: SQUARE, internal: CROSS, lots }), { lotOverlapRule: 'largerLot' });
    const lw = (x: number, y: number) => r2.lots.find((l) => contains(l.geom[0]![0]!, x, y))!;
    expect(lw(25, 25).area).toBeCloseTo(2510, 3);
    expect(lw(75, 25).area).toBeCloseTo(2490, 3);
  });

  it('removes duplicates (IoU) and turns a nested lot into a hole of its container', () => {
    expect(s.duplicateRemoved?.n).toBe(1);
    expect(s.nestedAsHole?.n).toBe(1);
    expect(lotWith(90, 90)!.area).toBeCloseTo(2400, 3);
    expect(lotWith(65, 65)!.area).toBeCloseTo(100, 3);
    expect(r.lots).toHaveLength(5);
  });

  it('building overlap: trims the smaller building', () => {
    expect(s.buildingOverlapTrimmed?.n).toBe(1);
    const fp = r.buildings.map((b) => Math.round(b.footprint)).sort((a, b) => a - b);
    expect(fp).toEqual([50, 100, 150]);
  });

  it('building overlap rule "merge" unites them', () => {
    const r2 = clean(rawOf({ external: SQUARE, internal: CROSS, lots, buildings }), { buildingOverlapRule: 'merge' });
    expect(r2.buildings.map((b) => Math.round(b.footprint)).sort((a, b) => a - b)).toEqual([100, 200]);
  });

  it('removes tiny and sliver buildings', () => {
    expect(s.tinyRemoved?.n).toBe(1);
    expect(s.sliverRemoved?.n).toBe(1);
    expect(r.buildings).toHaveLength(3);
  });

  it('containment by largest overlap: a building 75/25 goes to the 75 % lot and is flagged', () => {
    const b = r.buildings.find((x) => Math.round(x.footprint) === 100 && contains(x.geom[0]![0]!, 70, 70))!;
    expect(b.lotId).toBe(lotWith(90, 90)!.id);
    expect(b.flags).toContain('straddlesLots');
  });

  it('is idempotent: cleaning the cleaned result changes nothing', () => {
    const again = clean(rawFromResult(r));
    expect(again.fixes.filter((f) => f.severity !== 'info')).toEqual([]);
    expect(again.islands.map((i) => Math.round(i.area))).toEqual(r.islands.map((i) => Math.round(i.area)));
    expect(again.lots.map((l) => [l.id, Math.round(l.area)])).toEqual(r.lots.map((l) => [l.id, Math.round(l.area)]));
    expect(again.buildings.map((b) => [b.id, b.lotId])).toEqual(r.buildings.map((b) => [b.id, b.lotId]));
  });
});

describe('containment of buildings outside lots and lots across islands', () => {
  const lot = rect(10, 10, 40, 40);
  const r = clean(
    rawOf({
      external: SQUARE,
      lots: [[lot]],
      buildings: [[rect(41, 10, 45, 15)], [rect(60, 60, 70, 70)], [rect(200, 200, 210, 210)]],
    }),
  );
  it('nearest lot within 2 m; otherwise the island ("no lot"); outside the fabric is ignored', () => {
    expect(r.buildings).toHaveLength(2);
    const near = r.buildings.find((b) => b.flags.includes('nearestLot'))!;
    expect(near.lotId).toBe(r.lots[0]!.id);
    const far = r.buildings.find((b) => b.flags.includes('noLot'))!;
    expect(far.lotId).toBeNull();
    expect(far.islandId).toBe(r.islands[0]!.id);
    expect(r.fixes.filter((f) => f.type === 'buildingOutsideFabric')).toHaveLength(1);
  });

  const across = [[rect(40, 10, 60, 20)]];
  it('a lot split across islands is assigned whole and flagged, or split on request', () => {
    const a = clean(rawOf({ external: SQUARE, internal: CROSS, lots: across }));
    expect(a.lots).toHaveLength(1);
    expect(a.lots[0]!.flags).toContain('splitAcrossIslands');
    const b = clean(rawOf({ external: SQUARE, internal: CROSS, lots: across }), { lotSplitRule: 'split' });
    expect(b.lots).toHaveLength(2);
    expect(b.lots.map((l) => l.area)).toEqual([expect.closeTo(100, 6), expect.closeTo(100, 6)]);
    expect(new Set(b.lots.map((l) => l.islandId)).size).toBe(2);
  });
});

function contains(ring: Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
