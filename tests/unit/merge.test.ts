import { describe, expect, it } from 'vitest';
import { adjacentLots, designNeighbours } from '../../src/design/adjacency';
import {
  DEFAULT_DESIGN,
  designLotIds,
  forLots,
  lotDefaults,
  mergeLots,
  mergedId,
  normalizeParams,
  unmergeLot,
} from '../../src/design/params';
import { applyProposals, type Proposal } from '../../src/design/scenario';
import { generate } from '../../src/design/generate';
import { clean } from '../../src/clean/pipeline';
import { mpArea, unionAll } from '../../src/geom/jsts';
import { DEFAULT_HEIGHT_SETTINGS } from '../../src/indicators/compute';
import { rawOf, rect } from '../fixtures/rawBuilder';

// one island with four lots in a row: A | B | C | D, and a lot E touching D only at a corner
const r = clean(
  rawOf({
    external: rect(0, 0, 100, 100),
    lots: [
      [rect(0, 0, 20, 40)],
      [rect(20, 0, 40, 40)],
      [rect(40, 0, 60, 40)],
      [rect(60, 0, 80, 40)],
      [rect(80, 40, 100, 60)],
    ],
  }),
);
const id = (x: number) =>
  r.lots.find(
    (l) => Math.min(...l.geom[0]![0]!.map((p) => p[0])) === x && l.geom[0]![0]!.some((p) => p[1] === 0),
  )!.id;
const [A, B, C, D] = [0, 20, 40, 60].map(id) as [string, string, string, string];

describe('merging lots', () => {
  it('neighbours share an edge; a shared corner is not enough', () => {
    const adj = adjacentLots(r.lots);
    expect([...adj.get(B)!].sort()).toEqual([A, C].sort());
    expect([...adj.get(D)!]).toEqual([C]);
  });
  it('merges grow, can be undone, and drop the specific settings of their lots', () => {
    let p = { ...DEFAULT_DESIGN, lots: { [A]: lotDefaults(DEFAULT_DESIGN) } };
    p = mergeLots(p, [A, B]);
    expect(p.merges).toEqual([[A, B].sort()]);
    expect(p.lots).toEqual({});
    p = mergeLots(p, [mergedId([A, B]), C]);
    expect(p.merges).toEqual([[A, B, C].sort()]);
    expect(designLotIds([A, B, C, D], p.merges)).toEqual([D, mergedId([A, B, C])]);
    const toDesign = (x: string) =>
      designLotIds([A, B, C, D], p.merges).find((d) => d.split('+').includes(x))!;
    expect(designNeighbours(mergedId([A, B, C]), adjacentLots(r.lots), toDesign)).toEqual([D]);
    expect(unmergeLot(p, mergedId([A, B, C])).merges).toEqual([]);
    // a proposal keeps only the merges of its own island
    expect(forLots(p, [A, B]).merges).toEqual([]);
    expect(normalizeParams({}).merges).toEqual([]);
  });
  it('a merged lot gets one building and replaces its lots in the proposal scenario', () => {
    const group = [A, B];
    const geom = unionAll(r.lots.filter((l) => group.includes(l.id)).map((l) => l.geom));
    expect(mpArea(geom)).toBeCloseTo(1600, 3);
    const mid = mergedId(group);
    const params = { ...DEFAULT_DESIGN, gsiMax: 0.5, fsiMax: 1, lMax: 4, merges: [group] };
    const lots = [...r.lots.filter((l) => !group.includes(l.id)), { id: mid, geom }];
    const buildings = generate(lots, params);
    const big = buildings.find((b) => b.lotId === mid)!;
    expect(big.footprint).toBeCloseTo(800, -1); // GSI 0.5 of 1,600 m²
    const islandId = r.lots[0]!.islandId!;
    const prop: Proposal = {
      id: 'p',
      name: 'p',
      islandId,
      params,
      buildings,
      lots: [{ id: mid, members: group, geom, area: mpArea(geom) }],
      createdAt: '',
    };
    const v = applyProposals(r, [prop], DEFAULT_HEIGHT_SETTINGS).result;
    expect(v.lots.map((l) => l.id)).not.toContain(A);
    const m = v.lots.find((l) => l.id === mid)!;
    expect(m).toMatchObject({ area: 1600, islandId, buildingIds: [big.id] });
    expect(v.islands.find((i) => i.id === islandId)!.lotIds).toContain(mid);
  });
});
