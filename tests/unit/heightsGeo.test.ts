import { describe, expect, it } from 'vitest';
import { clean } from '../../src/clean/pipeline';
import { summarize } from '../../src/clean/report';
import {
  GeoHeightsError,
  isGeoFile,
  matchGeoHeights,
  numericFields,
  parseCsv,
  parseWkt,
  readGeoFile,
} from '../../src/io/heightsGeo';
import { rawOf, rect } from '../fixtures/rawBuilder';
import type { Pt } from '../../src/dxf/types';

describe('reading GIS exports', () => {
  it('WKT polygons and multipolygons, with or without Z', () => {
    expect(parseWkt('POLYGON ((0 0, 10 0, 10 10, 0 10, 0 0))')).toEqual([
      [
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
          [0, 0],
        ],
      ],
    ]);
    const m = parseWkt(
      'MultiPolygonZ (((0 0 5,1 0 5,1 1 5,0 0 5)),((2 2 0,3 2 0,3 3 0,2 2 0),(2.1 2.1 0,2.2 2.1 0,2.2 2.2 0,2.1 2.1 0)))',
    );
    expect(m).toHaveLength(2);
    expect(m[1]).toHaveLength(2); // outer ring + hole
    expect(m[0]![0]![1]).toEqual([1, 0]);
    expect(parseWkt('POINT (1 2)')).toEqual([]);
  });
  it('CSV with quoted WKT (commas inside), either separator', () => {
    const csv = 'WKT,id,altura\n"POLYGON ((0 0, 4 0, 4 4, 0 0))",7,"12,5"\n';
    expect(parseCsv(csv)).toEqual([
      ['WKT', 'id', 'altura'],
      ['POLYGON ((0 0, 4 0, 4 4, 0 0))', '7', '12,5'],
    ]);
    expect(isGeoFile('b.csv', csv)).toBe(true);
    expect(isGeoFile('alturas.csv', 'id,cx,cy,altura,pavimentos\n')).toBe(false);
    const feats = readGeoFile('b.csv', csv);
    expect(feats).toHaveLength(1);
    expect(feats[0]!.props).toEqual({ id: '7', altura: '12,5' });
    expect(numericFields(feats)).toEqual(['altura', 'id']); // the likely height field first
  });
});

describe('matching by location, not by order', () => {
  // three buildings; a building with a courtyard drawn as an inner outline
  const r = clean(
    rawOf({
      external: rect(0, 0, 100, 100),
      lots: [[rect(0, 0, 50, 50)], [rect(50, 0, 100, 50)]],
      buildings: [[rect(5, 5, 15, 15)], [rect(60, 10, 90, 40)], [rect(70, 20, 80, 30)]],
    }),
  );
  const at = (x: number, y: number) =>
    r.buildings.find((b) => b.geom.some((q) => q[0]!.some((p) => p[0] === x && p[1] === y)))!.id;
  const poly = (x0: number, y0: number, x1: number, y1: number) =>
    `"POLYGON ((${x0} ${y0}, ${x1} ${y0}, ${x1} ${y1}, ${x0} ${y1}, ${x0} ${y0}))"`;
  // rows in another order, polygons a little off (as after the cleaning), the courtyard with 0
  const csv = [
    'WKT;fid;pavimentos',
    `${poly(70.2, 20.1, 79.9, 29.8)};3;0`,
    `${poly(5.3, 4.8, 15.2, 15.1)};1;2`,
    `${poly(60, 10, 90, 40)};2;8`,
    `${poly(500, 500, 510, 510)};9;4`,
  ].join('\n');
  it('each building takes the value of the smallest polygon around a point inside it', () => {
    const m = matchGeoHeights(readGeoFile('x.csv', csv), 'pavimentos', 'levels', r);
    expect(Object.fromEntries(m.items)).toEqual({
      [at(5, 5)]: { mode: 'levels', value: 2 },
      [at(60, 10)]: { mode: 'levels', value: 8 },
      [at(70, 20)]: { mode: 'levels', value: 0 },
    });
    expect(m).toMatchObject({ matched: 3, unmatched: 0, empty: 0, unused: 1 });
  });
  it('GeoJSON works the same way; degrees are refused when the drawing is projected', () => {
    const square = (x: number, y: number): Pt[][] => [rect(x, y, x + 10, y + 10)];
    const gj = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { h: 9 }, geometry: { type: 'Polygon', coordinates: square(5, 5) } },
      ],
    });
    const m = matchGeoHeights(readGeoFile('b.geojson', gj), 'h', 'height', r);
    expect(m.items).toEqual([[at(5, 5), { mode: 'height', value: 9 }]]);
    const far = { ...r, origin: [551000, 9586000] as Pt };
    const deg = readGeoFile('b.geojson', gj.replace('[5,5]', '[-38.5,-3.7]'));
    expect(() => matchGeoHeights(deg, 'h', 'height', far)).toThrow(GeoHeightsError);
  });
});

describe('external outline in separate pieces', () => {
  it('pieces that do not close are chained, and every gap above the snap tolerance is a warning', () => {
    const raw = rawOf({ external: rect(0, 0, 100, 100), lots: [[rect(10, 10, 40, 40)]] });
    const pieces: Pt[][] = [
      [
        [0, 0],
        [60, 0],
      ],
      [
        [63, 0], // 3 m gap
        [100, 0],
        [100, 100],
      ],
      [
        [0, 100],
        [99.8, 100], // 0.2 m: within the snap tolerance
      ],
      [
        [0, 99],
        [0, 0.8], // drawn downwards, 1 m and 0.8 m from its neighbours
      ],
    ];
    raw.roles.external!.lines = pieces.map((pts) => ({
      pts,
      closed: false,
      layer: '0',
      handle: '',
      entity: 'LINE',
    }));
    const r = clean(raw);
    expect(r.fabric.area).toBeGreaterThan(9900);
    expect(r.lots).toHaveLength(1);
    const s = summarize(r.fixes);
    expect(s.outlineGapBridged?.n).toBe(3);
    expect(s.ringClosed?.n).toBe(1);
  });
  it('an outline that cannot be closed is an error, not an empty map', () => {
    const raw = rawOf({ external: rect(0, 0, 100, 100) });
    raw.roles.external!.lines = [
      {
        pts: [
          [0, 0],
          [100, 0],
        ],
        closed: false,
        layer: '0',
        handle: '',
        entity: 'LINE',
      },
      {
        pts: [
          [100, 50],
          [0, 50],
        ],
        closed: false,
        layer: '0',
        handle: '',
        entity: 'LINE',
      },
    ];
    expect(() => clean(raw)).toThrow('error.noFabric');
  });
});
