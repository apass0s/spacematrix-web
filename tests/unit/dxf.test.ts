import { describe, expect, it } from 'vitest';
import { parseDxfText } from '../../src/dxf/entities';
import { buildDataset, guessRole } from '../../src/dxf/dataset';
import { resolveUnits } from '../../src/dxf/units';
import { DxfError, tokenize } from '../../src/dxf/reader';
import { lineLength, polygonArea } from '../../src/geom/ring';
import { dxf, hatchEdges, hatchPoly, lwpoly, type G } from '../fixtures/dxfBuilder';

const enc = (s: string) => new TextEncoder().encode(s);

describe('reader', () => {
  it('tokenizes CRLF files', () => {
    expect(tokenize('0\r\nSECTION\r\n2\r\nHEADER\r\n')).toEqual([
      { c: 0, v: 'SECTION' },
      { c: 2, v: 'HEADER' },
    ]);
  });
  it('rejects files without ENTITIES', () => {
    expect(() => parseDxfText('0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n')).toThrow(DxfError);
  });
  it('rejects malformed group codes', () => {
    expect(() => tokenize('abc\nfoo\n0\nEOF\n')).toThrow(DxfError);
  });
});

describe('HATCH', () => {
  it('reads a polyline path with a bulge (semicircle outward on one side)', () => {
    // square 10×10, CCW; edge (10,0)→(10,10) is a CCW semicircle bulging to x = 15
    const r = parseDxfText(
      dxf([
        hatchPoly([
          [
            [0, 0],
            [10, 0, 1],
            [10, 10],
            [0, 10],
          ],
        ]),
      ]),
    );
    expect(r.polygons).toHaveLength(1);
    const area = polygonArea(r.polygons[0]!.rings);
    expect(area).toBeCloseTo(100 + (Math.PI * 25) / 2, 0);
    expect(Math.max(...r.polygons[0]!.rings[0]!.map((p) => p[0]))).toBeCloseTo(15, 6);
  });

  it('sorts several paths into outer ring and hole by containment, in any order', () => {
    const outer: [number, number][] = [
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ];
    const hole: [number, number][] = [
      [5, 5],
      [15, 5],
      [15, 15],
      [5, 15],
    ];
    for (const paths of [
      [outer, hole],
      [hole, outer],
    ]) {
      const r = parseDxfText(dxf([hatchPoly(paths)]));
      expect(r.polygons).toHaveLength(1);
      expect(r.polygons[0]!.rings).toHaveLength(2);
      expect(polygonArea(r.polygons[0]!.rings)).toBeCloseTo(300, 9);
    }
  });

  it('splits disjoint outer paths into separate polygons; island inside hole is a new polygon', () => {
    const a: [number, number][] = [
      [0, 0],
      [30, 0],
      [30, 30],
      [0, 30],
    ];
    const hole: [number, number][] = [
      [5, 5],
      [25, 5],
      [25, 25],
      [5, 25],
    ];
    const island: [number, number][] = [
      [10, 10],
      [20, 10],
      [20, 20],
      [10, 20],
    ];
    const far: [number, number][] = [
      [100, 0],
      [110, 0],
      [110, 10],
      [100, 10],
    ];
    const r = parseDxfText(dxf([hatchPoly([island, far, a, hole])]));
    const areas = r.polygons.map((p) => polygonArea(p.rings)).sort((x, y) => x - y);
    expect(areas).toEqual([100, 100, 500]);
  });

  it('reads an edge path with lines and a CCW arc (quarter disc)', () => {
    const r = parseDxfText(
      dxf([
        hatchEdges([
          { t: 'line', a: [0, 0], b: [10, 0] },
          { t: 'arc', c: [0, 0], r: 10, a0: 0, a1: 90, ccw: true },
          { t: 'line', a: [0, 10], b: [0, 0] },
        ]),
      ]),
    );
    expect(polygonArea(r.polygons[0]!.rings)).toBeCloseTo(25 * Math.PI, 0);
  });

  it('reads a clockwise edge arc (mirrored angles) to the same shape', () => {
    const r = parseDxfText(
      dxf([
        hatchEdges([
          { t: 'line', a: [0, 0], b: [0, 10] },
          // actual sweep 90° → 0° clockwise, stored as 360−90 = 270 → 360−0 = 360
          { t: 'arc', c: [0, 0], r: 10, a0: 270, a1: 360, ccw: false },
          { t: 'line', a: [10, 0], b: [0, 0] },
        ]),
      ]),
    );
    const ring = r.polygons[0]!.rings[0]!;
    expect(polygonArea(r.polygons[0]!.rings)).toBeCloseTo(25 * Math.PI, 0);
    expect(Math.min(...ring.map((p) => p[0]))).toBeGreaterThanOrEqual(-1e-9);
    expect(Math.min(...ring.map((p) => p[1]))).toBeGreaterThanOrEqual(-1e-9);
  });
});

describe('lines', () => {
  it('LWPOLYLINE: closed flag, bulge length', () => {
    const r = parseDxfText(
      dxf([
        lwpoly(
          [
            [0, 0, 1],
            [10, 0],
          ],
          false,
        ),
        lwpoly(
          [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
          true,
        ),
      ]),
    );
    expect(lineLength(r.lines[0]!.pts)).toBeCloseTo(Math.PI * 5, 1);
    expect(r.lines[1]!.closed).toBe(true);
  });

  it('POLYLINE with VERTEX/SEQEND, LINE, ARC, CIRCLE', () => {
    const poly: G[] = [
      [0, 'POLYLINE'],
      [8, 'L1'],
      [66, 1],
      [70, 1],
      [0, 'VERTEX'],
      [8, 'L1'],
      [10, 0],
      [20, 0],
      [0, 'VERTEX'],
      [8, 'L1'],
      [10, 4],
      [20, 0],
      [0, 'VERTEX'],
      [8, 'L1'],
      [10, 4],
      [20, 3],
      [0, 'SEQEND'],
    ];
    const line: G[] = [
      [0, 'LINE'],
      [8, 'L2'],
      [10, 0],
      [20, 0],
      [11, 3],
      [21, 4],
    ];
    const arc: G[] = [
      [0, 'ARC'],
      [8, 'L2'],
      [10, 0],
      [20, 0],
      [40, 2],
      [50, 0],
      [51, 180],
    ];
    const circ: G[] = [
      [0, 'CIRCLE'],
      [8, 'L2'],
      [10, 0],
      [20, 0],
      [40, 1],
    ];
    const r = parseDxfText(dxf([poly, line, arc, circ]));
    expect(r.lines).toHaveLength(4);
    expect(lineLength(r.lines[0]!.pts, true)).toBeCloseTo(12, 9);
    expect(lineLength(r.lines[1]!.pts)).toBeCloseTo(5, 9);
    expect(lineLength(r.lines[2]!.pts)).toBeCloseTo(2 * Math.PI, 1);
    expect(r.lines[3]!.closed).toBe(true);
    expect(r.layers).toEqual({ L1: 1, L2: 3 });
  });

  it('expands INSERT recursively with base point, scale, rotation; layer 0 inherits', () => {
    const blockA: G[] = [
      [0, 'BLOCK'],
      [8, '0'],
      [2, 'SQ'],
      [10, 5],
      [20, 5],
      ...lwpoly(
        [
          [5, 5],
          [6, 5],
          [6, 6],
          [5, 6],
        ],
        true,
      ),
      [0, 'ENDBLK'],
    ];
    const blockB: G[] = [
      [0, 'BLOCK'],
      [8, '0'],
      [2, 'NEST'],
      [10, 0],
      [20, 0],
      [0, 'INSERT'],
      [8, '0'],
      [2, 'SQ'],
      [10, 0],
      [20, 0],
      [0, 'ENDBLK'],
    ];
    const ins: G[] = [
      [0, 'INSERT'],
      [8, 'BLD'],
      [2, 'NEST'],
      [10, 100],
      [20, 100],
      [41, 2],
      [42, 2],
      [50, 90],
    ];
    const r = parseDxfText(dxf([ins], { blocks: [blockA, blockB] }));
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]!.layer).toBe('BLD');
    // square (0..1) scaled ×2 and rotated 90° → x ∈ [98, 100], y ∈ [100, 102]
    expect(r.bbox!.minX).toBeCloseTo(98, 9);
    expect(r.bbox!.maxX).toBeCloseTo(100, 9);
    expect(r.bbox!.minY).toBeCloseTo(100, 9);
    expect(r.bbox!.maxY).toBeCloseTo(102, 9);
  });

  it('mirrors X for extrusion (0,0,-1)', () => {
    const e = [
      ...lwpoly(
        [
          [1, 0],
          [2, 0],
        ],
        false,
      ),
      [230, -1] as G,
    ];
    const r = parseDxfText(dxf([e]));
    expect(r.lines[0]!.pts[0]![0]).toBeCloseTo(-1, 9);
  });
});

describe('units', () => {
  const utm = { minX: 686500, minY: 9475380, maxX: 687460, maxY: 9476100 };
  it('trusts UTM-like coordinates over an inches header', () => {
    const u = resolveUnits(1, utm, 'auto');
    expect(u.scale).toBe(1);
    expect(u.warnings[0]!.code).toBe('warn.unitsMismatch');
  });
  it('missing header → metres with warning', () => {
    expect(resolveUnits(null, utm, 'auto').warnings[0]!.code).toBe('warn.unitsMissing');
  });
  it('uses a plausible header and honours overrides', () => {
    expect(resolveUnits(4, { minX: 0, minY: 0, maxX: 500000, maxY: 300000 }, 'auto').scale).toBe(0.001);
    expect(resolveUnits(1, utm, 'cm').scale).toBe(0.01);
  });
});

describe('dataset', () => {
  it('shifts to a whole-metre local origin and builds polygons from closed polylines', () => {
    const b = dxf(
      [
        lwpoly(
          [
            [1000.5, 2000.5],
            [1010.5, 2000.5],
            [1010.5, 2010.5],
            [1000.5, 2010.5],
          ],
          true,
        ),
      ],
      { insunits: 6 },
    );
    const e = dxf(
      [
        lwpoly(
          [
            [990, 1990],
            [1100, 1990],
            [1100, 2100],
            [990, 2100],
            [990, 1990],
          ],
          false,
        ),
      ],
      { insunits: 6 },
    );
    const ds = buildDataset([
      { role: 'buildings', name: 'b.dxf', bytes: enc(b), units: 'auto' },
      { role: 'external', name: 'e.dxf', bytes: enc(e), units: 'auto' },
    ]);
    expect(ds.origin).toEqual([990, 1990]);
    expect(ds.roles.buildings!.polygons[0]!.rings[0]![0]).toEqual([10.5, 10.5]);
    expect(ds.roles.buildings!.stats.area).toBeCloseTo(100, 9);
    const ext = ds.roles.external!;
    expect(ext.lines[0]!.closed).toBe(true);
    expect(ext.lines[0]!.closedImplicitly).toBe(true);
    expect(ext.warnings.map((w) => w.code)).toContain('warn.implicitlyClosed');
  });

  it('guesses roles from file names', () => {
    expect(guessRole('edificacoes.dxf')).toBe('buildings');
    expect(guessRole('Lotes_2024.DXF')).toBe('lots');
    expect(guessRole('vias_externas.dxf')).toBe('external');
    expect(guessRole('internas.dxf')).toBe('internal');
    expect(guessRole('vias.dxf')).toBe('internal');
    expect(guessRole('foo.dxf')).toBeNull();
  });
});
