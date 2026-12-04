import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clean } from '../../src/clean/pipeline';
import { adjacentLots, connected } from '../../src/design/adjacency';
import { DEFAULT_DESIGN, mergedId } from '../../src/design/params';
import { generate, mergeLotGeom } from '../../src/design/generate';
import { buildDataset, guessRole } from '../../src/dxf/dataset';
import { mpArea, unionAll } from '../../src/geom/jsts';

const raw = buildDataset(
  ['edificacoes.dxf', 'lotes.dxf', 'externas.dxf', 'internas.dxf'].map((name) => ({
    role: guessRole(name)!,
    name,
    bytes: new Uint8Array(readFileSync(`public/demo/${name}`)),
    units: 'auto' as const,
  })),
);
const r = clean(raw);

describe('merging every lot of an island (example data)', () => {
  // cleaned lots are a few millimetres apart: a plain union stays in pieces
  it('a plain union leaves pieces; the merged outline is one polygon without slits', () => {
    const lots = r.lots.filter((l) => l.islandId === 'I01');
    expect(unionAll(lots.map((l) => l.geom)).length).toBeGreaterThan(1);
    for (const isl of r.islands) {
      const ls = r.lots.filter((l) => l.islandId === isl.id);
      if (
        ls.length < 2 ||
        !connected(
          ls.map((l) => l.id),
          adjacentLots(ls),
        )
      )
        continue;
      const g = mergeLotGeom(ls.map((l) => l.geom));
      const sum = ls.reduce((s, l) => s + l.area, 0);
      expect(g, isl.id).toHaveLength(1);
      expect(g[0]!.length, `${isl.id} holes`).toBe(1);
      expect(Math.abs(mpArea(g) - sum) / sum, isl.id).toBeLessThan(0.002);
    }
  });
  it('the merged lot gets one building over the whole lot', () => {
    const ls = r.lots.filter((l) => l.islandId === 'I01');
    const group = ls.map((l) => l.id);
    const geom = mergeLotGeom(ls.map((l) => l.geom));
    const params = { ...DEFAULT_DESIGN, merges: [group] };
    const [b, ...rest] = generate([{ id: mergedId(group), geom }], params);
    expect(rest).toHaveLength(0);
    expect(b!.ok).toBe(true);
    expect(b!.footprint / mpArea(geom)).toBeCloseTo(params.gsiMax, 2);
  });
});
