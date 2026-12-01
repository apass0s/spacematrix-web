// Build RawDataset fixtures directly from coordinates (local metres, origin 0,0).
import type { RawDataset, Role } from '../../src/dxf/dataset';
import type { DxfLine, DxfPolygon, Pt } from '../../src/dxf/types';
import type { CleanResult } from '../../src/model/types';
import { bboxOf } from '../../src/geom/ring';

export const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

const poly = (rings: Pt[][]): DxfPolygon => ({ rings, layer: '0', handle: '', entity: 'TEST' });
const line = (pts: Pt[], closed = false): DxfLine => ({
  pts,
  closed,
  layer: '0',
  handle: '',
  entity: 'TEST',
});

export function rawOf(d: {
  buildings?: Pt[][][];
  lots?: Pt[][][];
  external: Pt[];
  internal?: Pt[][];
  externalFlaggedClosed?: boolean;
}): RawDataset {
  const role = (r: Role, polygons: DxfPolygon[], lines: DxfLine[]) => ({
    role: r,
    fileName: `${r}.dxf`,
    version: 'AC1018',
    units: { scale: 1, unit: 'm', declared: 'm', warnings: [] },
    entityCounts: {},
    layers: {},
    polygons,
    lines,
    warnings: [],
    errors: [],
    stats: { count: 0, area: 0, length: 0 },
  });
  const bb = bboxOf(d.external);
  return {
    origin: [0, 0],
    bbox: bb,
    roles: {
      buildings: role('buildings', (d.buildings ?? []).map(poly), []),
      lots: role('lots', (d.lots ?? []).map(poly), []),
      // by default the outline is open with first == last, like externas.dxf
      external: role(
        'external',
        [],
        [d.externalFlaggedClosed ? line(d.external, true) : line([...d.external, d.external[0]!])],
      ),
      internal: role(
        'internal',
        [],
        (d.internal ?? []).map((l) => line(l)),
      ),
    },
  };
}

/** Turn a cleaning result back into raw input (for idempotence tests). */
export function rawFromResult(r: CleanResult): RawDataset {
  const ext = r.fabric.geom[0]![0]!;
  return rawOf({
    external: ext,
    externalFlaggedClosed: true,
    internal: r.network.filter((e) => e.kind !== 'external').map((e) => e.pts),
    lots: r.lots.flatMap((l) => l.geom),
    buildings: r.buildings.flatMap((b) => b.geom),
  });
}
