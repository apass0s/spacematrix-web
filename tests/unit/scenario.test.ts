import { describe, expect, it } from 'vitest';
import { clean } from '../../src/clean/pipeline';
import { DEFAULT_DESIGN, generate } from '../../src/design/generate';
import { applyProposals, type Proposal } from '../../src/design/scenario';
import { parseDxfText } from '../../src/dxf/entities';
import { computeIndicators, DEFAULT_HEIGHT_SETTINGS } from '../../src/indicators/compute';
import { proposalToDxf, proposalToGeoJson } from '../../src/io/exportProposal';
import { polygonArea } from '../../src/geom/ring';
import type { Pt } from '../../src/dxf/types';
import { rawOf, rect } from '../fixtures/rawBuilder';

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

describe('proposal scenario', () => {
  const lots = [
    [rect(0, 0, 25, 50)],
    [rect(25, 0, 50, 50)],
    [rect(50, 0, 100, 50)],
    [rect(0, 50, 50, 100)],
    [rect(50, 50, 100, 100)],
  ];
  const buildings = [[rect(5, 5, 15, 15)], [rect(60, 60, 70, 70)]];
  const r = clean(rawOf({ external: rect(0, 0, 100, 100), internal: CROSS, lots, buildings }));
  const sw = r.islands.find((i) => i.geom[0]![0]!.every((p) => p[0] <= 50 && p[1] <= 50))!;
  const params = { ...DEFAULT_DESIGN, gsiMax: 0.5, lMax: 6, fsiMax: 2 };
  const pb = generate(
    r.lots.filter((l) => l.islandId === sw.id).map((l) => ({ id: l.id, geom: l.geom })),
    params,
  );
  const prop: Proposal = {
    id: 'p1',
    name: 'Proposta 1',
    islandId: sw.id,
    params,
    buildings: pb,
    createdAt: '',
  };
  const base = computeIndicators(r, {}, S);
  const { result, overrides } = applyProposals(r, [prop], S);
  const ind = computeIndicators(result, {}, S, overrides);

  it('replaces buildings only in the chosen island', () => {
    expect(pb).toHaveLength(2);
    expect(result.buildings.filter((b) => b.islandId === sw.id).every((b) => b.id.startsWith('P-'))).toBe(
      true,
    );
    expect(result.buildings.some((b) => b.id === r.buildings.find((x) => x.islandId !== sw.id)!.id)).toBe(
      true,
    );
  });

  it('island FSI = FSI_max (lots fill the island), other islands and N_f unchanged', () => {
    // footprints match g × A within 0.5 % (§8 step 4), so FSI is FSI_max within 0.5 %
    expect(Math.abs(ind.islands.get(sw.id)!.FSI! / 2 - 1)).toBeLessThanOrEqual(0.005);
    for (const i of r.islands.filter((x) => x.id !== sw.id))
      expect(ind.islands.get(i.id)).toEqual(base.islands.get(i.id));
    expect(ind.fabric.N).toBe(base.fabric.N);
    // fabric GFA grows by the proposal's GFA minus the replaced existing GFA (1 level × 100 m²)
    expect(Math.abs(ind.fabric.F - base.fabric.F - (2 * 2500 - 100))).toBeLessThanOrEqual(0.005 * 2 * 2500);
  });

  it('DXF export: R12, closed polylines with thickness = height, world coordinates; readable by our parser', () => {
    const dxf = proposalToDxf(prop, [1000, 2000], 3);
    expect(dxf).toContain('AC1009');
    const back = parseDxfText(dxf);
    expect(back.lines).toHaveLength(2);
    expect(back.lines.every((l) => l.closed)).toBe(true);
    expect(back.bbox!.minX).toBeGreaterThanOrEqual(1000);
    expect(back.bbox!.minY).toBeGreaterThanOrEqual(2000);
    const area = back.lines.reduce((a, l) => a + polygonArea([l.pts]), 0);
    expect(area).toBeCloseTo(
      pb.reduce((a, b) => a + b.footprint, 0),
      1,
    );
    expect(dxf).toMatch(/ 39\r\n12\.000\r\n/); // 4 levels × 3 m
  });

  it('GeoJSON export: EPSG CRS, closed rings, properties', () => {
    const gj = JSON.parse(proposalToGeoJson(prop, [1000, 2000], 3, 31984));
    expect(gj.crs.properties.name).toBe('urn:ogc:def:crs:EPSG::31984');
    expect(gj.features).toHaveLength(2);
    const ring = gj.features[0].geometry.coordinates[0][0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(gj.features[0].properties).toMatchObject({ levels: 4, height_m: 12 });
  });
});
