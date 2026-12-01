import { describe, expect, it } from 'vitest';
import { clean } from '../../src/clean/pipeline';
import { HeightHistory } from '../../src/edit/history';
import { computeIndicators, DEFAULT_HEIGHT_SETTINGS } from '../../src/indicators/compute';
import { exportHeightsCsv, importHeightsCsv } from '../../src/io/heightsCsv';
import { makeProject, parseProject } from '../../src/io/project';
import { DEFAULT_PARAMS } from '../../src/clean/params';
import { rawOf, rect } from '../fixtures/rawBuilder';

describe('undo/redo', () => {
  it('applies batches and undoes/redoes them as one step', () => {
    const h = new HeightHistory();
    h.apply(['B1', 'B2'], { mode: 'levels', value: 3 });
    h.apply(['B2'], { mode: 'height', value: 12 });
    expect(h.heights).toEqual({ B1: { mode: 'levels', value: 3 }, B2: { mode: 'height', value: 12 } });
    h.undo();
    expect(h.heights.B2).toEqual({ mode: 'levels', value: 3 });
    h.undo();
    expect(h.heights).toEqual({});
    expect(h.canUndo).toBe(false);
    h.redo();
    expect(h.heights).toEqual({ B1: { mode: 'levels', value: 3 }, B2: { mode: 'levels', value: 3 } });
    h.apply(['B1'], undefined); // a new edit clears the redo stack
    expect(h.canRedo).toBe(false);
    expect(h.heights.B1).toBeUndefined();
  });
  it('ignores no-op edits', () => {
    const h = new HeightHistory({ B1: { mode: 'levels', value: 2 } });
    h.apply(['B1'], { mode: 'levels', value: 2 });
    expect(h.canUndo).toBe(false);
  });
});

describe('heights CSV', () => {
  const raw = rawOf({
    external: rect(0, 0, 100, 100),
    buildings: [[rect(10, 10, 20, 20)], [rect(60, 60, 70, 70)]],
  });
  raw.origin = [1000, 2000];
  const r = clean(raw);
  r.origin = [1000, 2000];

  it('round-trips: export → import matches by id', () => {
    const ind = computeIndicators(
      r,
      { [r.buildings[0]!.id]: { mode: 'height', value: 7.5 } },
      DEFAULT_HEIGHT_SETTINGS,
    );
    const csv = exportHeightsCsv(r, ind);
    expect(csv.split('\n')[0]).toBe('id,cx,cy,altura,pavimentos');
    const imp = importHeightsCsv(csv, r);
    expect(imp.byId).toBe(1);
    expect(imp.invalid).toBe(1); // the building without a value
    expect(imp.items[0]).toEqual([r.buildings[0]!.id, { mode: 'height', value: 7.5 }]);
  });

  it('matches by centroid (world coordinates) when the id is unknown; reads semicolons and decimal commas', () => {
    const csv = 'id;cx;cy;altura;pavimentos\nX9;1065,2;2064,9;;4\nX8;5000;5000;9;';
    const imp = importHeightsCsv(csv, r);
    expect(imp.byCentroid).toBe(1);
    expect(imp.unmatched).toBe(1);
    const b = r.buildings.find((x) => x.geom[0]![0]!.some((p) => p[0] === 60))!;
    expect(imp.items).toEqual([[b.id, { mode: 'levels', value: 4 }]]);
  });
});

describe('project file', () => {
  it('round-trips and rejects foreign JSON', () => {
    const raw = rawOf({ external: rect(0, 0, 10, 10) });
    const p = makeProject({
      name: 'x',
      raw,
      params: DEFAULT_PARAMS,
      excludedLayers: {},
      heights: { B0001: { mode: 'levels', value: 2 } },
      heightSettings: DEFAULT_HEIGHT_SETTINGS,
      proposals: [],
      activeProposals: {},
    });
    const back = parseProject(JSON.stringify(p));
    expect(back.heights).toEqual(p.heights);
    expect(back.raw.roles.external!.lines[0]!.pts).toEqual(raw.roles.external!.lines[0]!.pts);
    expect(() => parseProject('{"a":1}')).toThrow();
    expect(() => parseProject('not json')).toThrow();
  });
});
