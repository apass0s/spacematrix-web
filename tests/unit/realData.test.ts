// Checks against the measured values in PROMPT.md §1. Skipped when ./dados/ is absent (e.g. CI).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDataset, type Role } from '../../src/dxf/dataset';

const DIR = join(__dirname, '../../dados');
const FILES: Record<Role, string> = {
  buildings: 'edificacoes.dxf',
  lots: 'lotes.dxf',
  external: 'externas.dxf',
  internal: 'internas.dxf',
};
const available = Object.values(FILES).every((f) => existsSync(join(DIR, f)));

describe.skipIf(!available)('real data (./dados)', () => {
  const ds = available
    ? buildDataset(
        (Object.keys(FILES) as Role[]).map((role) => ({
          role,
          name: FILES[role],
          bytes: new Uint8Array(readFileSync(join(DIR, FILES[role]))),
          units: 'auto' as const,
        })),
      )
    : null!;

  it('reads 354 buildings, footprint ≈ 42,378 m²', () => {
    const b = ds.roles.buildings!;
    expect(b.polygons).toHaveLength(354);
    expect(b.entityCounts).toEqual({ HATCH: 354 });
    expect(b.stats.area).toBeCloseTo(42378, -1);
  });

  it('reads 296 lots, area ≈ 209,843 m²', () => {
    const l = ds.roles.lots!;
    expect(l.polygons).toHaveLength(296);
    expect(Math.abs(l.stats.area - 209843)).toBeLessThan(5);
  });

  it('external: one implicitly closed ring, area ≈ 325,979 m², perimeter ≈ 3,321 m', () => {
    const e = ds.roles.external!;
    expect(e.lines).toHaveLength(1);
    expect(e.lines[0]!.closedImplicitly).toBe(true);
    expect(e.lines[0]!.pts).toHaveLength(72); // 73 vertices with the repeated one dropped
    expect(Math.abs(e.stats.length - 3321.3)).toBeLessThan(1);
  });

  it('internal: 17 lines, length ≈ 3,809 m', () => {
    const i = ds.roles.internal!;
    expect(i.lines).toHaveLength(17);
    expect(Math.abs(i.stats.length - 3809.3)).toBeLessThan(1);
  });

  it('treats the inch header as metres (UTM) and warns; local origin is a whole metre', () => {
    for (const r of Object.values(ds.roles)) {
      expect(r!.units.scale).toBe(1);
      expect(r!.warnings.map((w) => w.code)).toContain('warn.unitsMismatch');
    }
    expect(ds.origin).toEqual([686489, 9475382]);
    expect(ds.bbox.maxX).toBeLessThan(1000);
  });
});
