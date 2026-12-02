// The example data of the site (public/demo, written by scripts/make-demo.mjs), read and cleaned.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clean } from '../../src/clean/pipeline';
import { summarize } from '../../src/clean/report';
import { buildDataset, guessRole } from '../../src/dxf/dataset';
import { computeIndicators, DEFAULT_HEIGHT_SETTINGS } from '../../src/indicators/compute';
import { importHeightsCsv } from '../../src/io/heightsCsv';

const DIR = 'public/demo';
const raw = buildDataset(
  ['edificacoes.dxf', 'lotes.dxf', 'externas.dxf', 'internas.dxf'].map((name) => ({
    role: guessRole(name)!,
    name,
    bytes: new Uint8Array(readFileSync(`${DIR}/${name}`)),
    units: 'auto' as const,
  })),
);
const r = clean(raw);

describe('example data', () => {
  it('has only the deliberate drawing errors', () => {
    const s = summarize(r.fixes);
    expect(r.islands).toHaveLength(20);
    expect(s.lotOverlapResolved?.n).toBe(1);
    expect(s.duplicateRemoved?.n).toBe(1);
    expect(s.tinyRemoved?.n).toBe(1);
    expect(s.buildingOverlapTrimmed?.n).toBe(1);
    expect(s.gapClosed?.n).toBe(2);
    expect(s.shortDangleRemoved?.n).toBe(2);
    expect(s.longDangleKept?.n).toBe(3);
    expect(s.buildingNoLot?.n).toBe(1);
    expect(s.nestedAsHole?.n).toBe(8);
    expect(s.buildingStraddlesLots).toBeUndefined();
  });
  it('every height matches one outline, and the 8 inner outlines become courtyards', () => {
    const h = importHeightsCsv(readFileSync(`${DIR}/alturas.csv`, 'utf8'), r);
    expect(h.unmatched + h.invalid).toBe(0);
    expect(new Set(h.items.map((x) => x[0])).size).toBe(r.buildings.length - 5); // the kiosk and 4 courtyards have none
    const ind = computeIndicators(r, Object.fromEntries(h.items), DEFAULT_HEIGHT_SETTINGS);
    expect([...ind.buildings.values()].filter((b) => b.courtyard)).toHaveLength(8);
    expect(ind.fabric.n).toBe(r.buildings.length - 8);
    expect([...ind.buildings.values()].filter((b) => b.levels === 0 && !b.courtyard)).toHaveLength(0);
  });
});
