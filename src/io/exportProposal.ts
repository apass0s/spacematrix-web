// Proposal exports (PROMPT §8): DXF and GeoJSON, world coordinates (local origin added back).
//
// DXF: R12 (AC1009) ASCII — the most widely readable flavour. Each footprint ring is a closed
// POLYLINE with thickness (code 39) = height, so CAD shows it extruded; extended data (XDATA,
// application "SPACEMATRIX") carries id, lot, levels and height. Courtyard holes are written as
// separate closed polylines on the layer "<layer>_FURO" (R12 has no hatch with holes).
import type { Pt } from '../dxf/types';
import type { Proposal } from '../design/scenario';

const fx = (v: number) => (Math.round(v * 1000) / 1000).toFixed(3);

export function proposalToDxf(p: Proposal, origin: Pt, floorToFloor: number): string {
  const layer = `PROPOSTA_${p.islandId}`.replace(/[^A-Za-z0-9_-]/g, '_');
  const out: (string | number)[] = [];
  const g = (code: number, value: string | number) => out.push(code, value);
  g(0, 'SECTION');
  g(2, 'HEADER');
  g(9, '$ACADVER');
  g(1, 'AC1009');
  g(9, '$INSBASE');
  g(10, '0.0');
  g(20, '0.0');
  g(30, '0.0');
  g(0, 'ENDSEC');
  g(0, 'SECTION');
  g(2, 'TABLES');
  g(0, 'TABLE');
  g(2, 'APPID');
  g(70, 1);
  g(0, 'APPID');
  g(2, 'SPACEMATRIX');
  g(70, 0);
  g(0, 'ENDTAB');
  g(0, 'TABLE');
  g(2, 'LAYER');
  g(70, 2);
  for (const [name, color] of [
    [layer, 1],
    [`${layer}_FURO`, 8],
  ] as const) {
    g(0, 'LAYER');
    g(2, name);
    g(70, 0);
    g(62, color);
    g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION');
  g(2, 'ENTITIES');
  for (const b of p.buildings) {
    const h = b.levels * floorToFloor;
    for (const poly of b.geom) {
      poly.forEach((ring, k) => {
        g(0, 'POLYLINE');
        g(8, k === 0 ? layer : `${layer}_FURO`);
        g(66, 1);
        g(10, '0.0');
        g(20, '0.0');
        g(30, '0.0');
        g(39, fx(h));
        g(70, 1);
        g(1001, 'SPACEMATRIX');
        g(1000, `id=${b.id}`);
        g(1000, `lot=${b.lotId}`);
        g(1070, b.levels);
        g(1040, fx(h));
        for (const q of ring) {
          g(0, 'VERTEX');
          g(8, k === 0 ? layer : `${layer}_FURO`);
          g(10, fx(q[0] + origin[0]));
          g(20, fx(q[1] + origin[1]));
          g(30, '0.0');
        }
        g(0, 'SEQEND');
        g(8, k === 0 ? layer : `${layer}_FURO`);
      });
    }
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  const lines: string[] = [];
  for (let i = 0; i < out.length; i += 2) lines.push(String(out[i]).padStart(3, ' '), String(out[i + 1]));
  return lines.join('\r\n') + '\r\n';
}

export function proposalToGeoJson(p: Proposal, origin: Pt, floorToFloor: number, epsg: number): string {
  const w = (q: Pt) => [
    Math.round((q[0] + origin[0]) * 1000) / 1000,
    Math.round((q[1] + origin[1]) * 1000) / 1000,
  ];
  const fc = {
    type: 'FeatureCollection',
    name: p.name,
    crs: { type: 'name', properties: { name: `urn:ogc:def:crs:EPSG::${epsg}` } },
    features: p.buildings.map((b) => ({
      type: 'Feature',
      properties: {
        id: b.id,
        lot: b.lotId,
        island: p.islandId,
        levels: b.levels,
        height_m: Math.round(b.levels * floorToFloor * 100) / 100,
        footprint_m2: Math.round(b.footprint * 100) / 100,
        gsi_lot: Math.round(b.plan.g * 10000) / 10000,
        fsi_lot: Math.round(b.plan.fsi * 10000) / 10000,
        limited_by_lmax: b.plan.limitedByLmax,
      },
      geometry: {
        type: 'MultiPolygon',
        // GeoJSON rings are closed (first = last); outer CCW, holes CW (RFC 7946)
        coordinates: b.geom.map((poly) => poly.map((ring) => [...ring, ring[0]!].map(w))),
      },
    })),
  };
  return JSON.stringify(fc);
}
