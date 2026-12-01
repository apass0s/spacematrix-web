// Cleaning on the real data in ./dados (skipped when absent). Expected values: PROMPT.md §1,
// with 24 islands (confirmed by the user; see DECISOES.md D4).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDataset, type Role } from '../../src/dxf/dataset';
import { clean } from '../../src/clean/pipeline';
import { summarize } from '../../src/clean/report';
import { intersection, mpArea } from '../../src/geom/jsts';

const DIR = join(__dirname, '../../dados');
const FILES: Record<Role, string> = {
  buildings: 'edificacoes.dxf',
  lots: 'lotes.dxf',
  external: 'externas.dxf',
  internal: 'internas.dxf',
};
const available = Object.values(FILES).every((f) => existsSync(join(DIR, f)));

describe.skipIf(!available)('cleaning real data', () => {
  const raw = available
    ? buildDataset(
        (Object.keys(FILES) as Role[]).map((role) => ({
          role,
          name: FILES[role],
          bytes: new Uint8Array(readFileSync(join(DIR, FILES[role]))),
          units: 'auto' as const,
        })),
      )
    : null!;
  const t0 = performance.now();
  const r = available ? clean(raw) : null!;
  const ms = performance.now() - t0;
  const s = available ? summarize(r.fixes) : {};

  it('runs in reasonable time', () => {
    expect(ms).toBeLessThan(20000);
  });

  it('fabric: A_f ≈ 325,979 m² (±1), Σl_e ≈ 3,321 m (±1)', () => {
    expect(Math.abs(r.fabric.area - 325979.2)).toBeLessThan(1);
    expect(Math.abs(r.fabric.lExternal - 3321.3)).toBeLessThan(1);
  });

  it('24 islands that tile the fabric', () => {
    expect(r.islands).toHaveLength(24);
    const sum = r.islands.reduce((a, i) => a + i.area, 0);
    expect(Math.abs(sum - r.fabric.area)).toBeLessThan(0.5);
  });

  it('Σl_i ≈ 3,809 m, within the length changes reported by the cleaning', () => {
    const changed = r.fixes
      .filter((f) => f.target === 'network' && f.unit === 'm')
      .reduce((a, f) => a + Math.abs(f.delta ?? 0), 0);
    expect(Math.abs(r.fabric.lInternal - 3809.3)).toBeLessThanOrEqual(changed + 0.05);
    expect(Math.abs(r.fabric.lInternal - 3809.3)).toBeLessThan(5);
  });

  it('closes the 4 undershoots, removes the 2 overshoots (0.463 and 0.535 m); no long dangles', () => {
    // §1 listed 5 "gaps" of 0.1–0.5 m by distance; two of them (and line 0's end) actually cross the
    // street they meet, so they are overshoots, pruned as short dangles.
    expect(s.gapClosed?.n).toBe(4);
    const dangles = r.fixes
      .filter((f) => f.type === 'shortDangleRemoved')
      .map((f) => Math.round((f.before ?? 0) * 100) / 100);
    expect(dangles.sort()).toEqual([0.46, 0.53]);
    expect(s.longDangleKept).toBeUndefined();
  });

  it('keeps every lot and building except the reported spurious ones; lots become a partition', () => {
    const removed = (target: string) =>
      r.fixes.filter(
        (f) =>
          f.target === target &&
          [
            'tinyRemoved',
            'sliverRemoved',
            'duplicateRemoved',
            'lotOutsideFabric',
            'buildingOutsideFabric',
          ].includes(f.type),
      ).length;
    expect(r.lots.length + removed('lot')).toBe(296);
    expect(r.buildings.length + removed('building')).toBe(354);
    expect(removed('lot')).toBe(1); // a 0.88 m² hatch
    expect(removed('building')).toBe(1); // a 1.96 m² sliver
    const lotArea = r.lots.reduce((a, l) => a + l.area, 0);
    // overlaps (≈114 m²) are now counted once
    expect(Math.abs(lotArea - (209842.7 - 114.5 - 0.9))).toBeLessThan(5);
    expect(Math.abs((s.lotOverlapResolved?.total ?? 0) - 114.5)).toBeLessThan(5);
    expect(Math.abs((s.buildingOverlapTrimmed?.total ?? 0) - 24.9)).toBeLessThan(2);
  });

  it('places the buildings outside every lot: nearest lot ≤ 2 m (0.69, 1.56 m), else the island', () => {
    // §1: 4 buildings outside every lot; one of them is the 1.96 m² sliver removed above
    expect(r.buildings.filter((b) => b.flags.includes('nearestLot'))).toHaveLength(2);
    expect(r.buildings.filter((b) => b.flags.includes('noLot'))).toHaveLength(1);
    for (const b of r.buildings) expect(b.islandId).not.toBeNull();
    // the removed sliver touches no lot, so it was the 4th building outside every lot
    const sliver = r.fixes.find((f) => f.type === 'sliverRemoved' && f.target === 'building')!;
    const sliverGeom = [raw.roles.buildings!.polygons[sliver.src!]!.rings];
    const allLots = raw.roles.lots!.polygons.map((q) => q.rings);
    expect(mpArea(intersection(sliverGeom, allLots))).toBe(0);
  });

  it('is deterministic and idempotent', () => {
    const again = clean(raw);
    expect(again.fixes).toEqual(r.fixes);
    expect(again.buildings.map((b) => b.id + b.lotId)).toEqual(r.buildings.map((b) => b.id + b.lotId));
  });

  it('every lot belongs to an island; island areas are positive', () => {
    for (const l of r.lots) expect(l.islandId).not.toBeNull();
    for (const i of r.islands) expect(mpArea(i.geom)).toBeGreaterThan(1000);
  });
});
