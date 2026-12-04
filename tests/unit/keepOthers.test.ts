import { describe, expect, it } from 'vitest';
import { clean } from '../../src/clean/pipeline';
import { generate } from '../../src/design/generate';
import { DEFAULT_DESIGN, isEdited, lotDefaults, normalizeParams } from '../../src/design/params';
import { applyProposals, type Proposal } from '../../src/design/scenario';
import { DEFAULT_HEIGHT_SETTINGS } from '../../src/indicators/compute';
import { rawOf, rect } from '../fixtures/rawBuilder';

// one island, three lots in a row, each with one existing building
const r = clean(
  rawOf({
    external: rect(0, 0, 100, 100),
    lots: [[rect(0, 0, 20, 40)], [rect(20, 0, 40, 40)], [rect(40, 0, 60, 40)]],
    buildings: [[rect(5, 5, 15, 15)], [rect(25, 5, 35, 15)], [rect(45, 5, 55, 15)]],
  }),
);
const lotAt = (x: number) => r.lots.find((l) => Math.min(...l.geom[0]![0]!.map((p) => p[0])) === x)!.id;
const [A, B, C] = [0, 20, 40].map(lotAt) as [string, string, string];
const islandId = r.lots[0]!.islandId!;
const own = (id: string) => r.buildings.filter((b) => b.lotId === id).map((b) => b.id);

function proposal(keepOthers: boolean): Proposal {
  const params = {
    ...DEFAULT_DESIGN,
    keepOthers,
    lots: { [B]: { ...lotDefaults(DEFAULT_DESIGN), gsi: 0.5, L: 6 } },
  };
  const lots = r.lots.map((l) => ({ id: l.id, geom: l.geom }));
  return { id: 'p', name: 'p', islandId, params, buildings: generate(lots, params), createdAt: '' };
}

describe('proposal that changes only some lots', () => {
  it('only lots with specific settings (or merged) are changed when the others stay as they are', () => {
    const p = { ...DEFAULT_DESIGN, keepOthers: true, lots: { [B]: lotDefaults(DEFAULT_DESIGN) } };
    expect([A, B, `${A}+${C}`].map((id) => isEdited(p, id))).toEqual([false, true, true]);
    expect(isEdited({ ...p, keepOthers: false }, A)).toBe(true);
    expect(normalizeParams({}).keepOthers).toBe(false); // older projects: every lot follows the island
  });
  it('generates a building for the changed lot only; the others keep their existing buildings', () => {
    const p = proposal(true);
    expect(p.buildings.map((b) => b.lotId)).toEqual([B]);
    const v = applyProposals(r, [p], DEFAULT_HEIGHT_SETTINGS).result;
    const lot = (id: string) => v.lots.find((l) => l.id === id)!;
    expect(lot(A).buildingIds).toEqual(own(A));
    expect(lot(C).buildingIds).toEqual(own(C));
    expect(lot(B).buildingIds).toEqual([p.buildings[0]!.id]);
    expect(lot(B).flags).toContain('edited');
    expect(lot(A).flags).not.toContain('edited');
    expect(v.islands.find((i) => i.id === islandId)!.buildingIds).toHaveLength(3);
  });
  it('with the island settings, every lot is replaced as before', () => {
    const p = proposal(false);
    expect(p.buildings).toHaveLength(3);
    const v = applyProposals(r, [p], DEFAULT_HEIGHT_SETTINGS).result;
    expect(v.buildings.every((b) => b.flags.includes('proposal'))).toBe(true);
    expect(v.lots.some((l) => l.flags.includes('edited'))).toBe(false);
  });
});
