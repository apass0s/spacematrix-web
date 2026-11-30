// Heights CSV (PROMPT §6): columns id, cx, cy, altura, pavimentos (world coordinates).
// Import matches by id first, then by nearest centroid within a tolerance.
import type { Pt } from '../dxf/types';
import { centroid } from '../geom/ring';
import type { HeightEntry, Indicators } from '../indicators/compute';
import type { CleanResult } from '../model/types';

export function exportHeightsCsv(r: CleanResult, ind: Indicators): string {
  const rows = r.buildings.map((b) => {
    const c = centroid(b.geom);
    const lv = ind.buildings.get(b.id)!;
    return [b.id, (c[0] + r.origin[0]).toFixed(3), (c[1] + r.origin[1]).toFixed(3), lv.set ? lv.height.toFixed(2) : '', lv.set ? String(lv.levels) : ''].join(',');
  });
  return ['id,cx,cy,altura,pavimentos', ...rows].join('\n');
}

export interface ImportResult {
  items: [string, HeightEntry][];
  byId: number;
  byCentroid: number;
  unmatched: number;
  invalid: number;
}

/** Parse a number in either "1.5" or "1,5" form. */
function num(s: string | undefined): number | null {
  if (s === undefined) return null;
  const t = s.trim().replace(/^"|"$/g, '');
  if (!t) return null;
  const v = parseFloat(t.includes(',') && !t.includes('.') ? t.replace(',', '.') : t);
  return Number.isFinite(v) ? v : null;
}

export function importHeightsCsv(text: string, r: CleanResult, tol = 1): ImportResult {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const out: ImportResult = { items: [], byId: 0, byCentroid: 0, unmatched: 0, invalid: 0 };
  if (!lines.length) return out;
  // semicolon files (common with decimal commas) or comma files
  const sep = lines[0]!.includes(';') ? ';' : ',';
  const head = lines[0]!.split(sep).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ''));
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iId = col('id');
  const iX = col('cx', 'x');
  const iY = col('cy', 'y');
  const iH = col('altura', 'height', 'h');
  const iL = col('pavimentos', 'levels', 'niveis', 'níveis', 'floors');
  const ids = new Set(r.buildings.map((b) => b.id));
  const cents: [string, Pt][] = r.buildings.map((b) => [b.id, centroid(b.geom)]);
  for (const line of lines.slice(1)) {
    const c = line.split(sep);
    const h = iH >= 0 ? num(c[iH]) : null;
    const l = iL >= 0 ? num(c[iL]) : null;
    let entry: HeightEntry | null = null;
    if (h !== null && h >= 0) entry = { mode: 'height', value: h };
    else if (l !== null && l >= 0) entry = { mode: 'levels', value: Math.floor(l) };
    if (!entry) {
      out.invalid++;
      continue;
    }
    const id = iId >= 0 ? c[iId]?.trim().replace(/^"|"$/g, '') : undefined;
    if (id && ids.has(id)) {
      out.items.push([id, entry]);
      out.byId++;
      continue;
    }
    const x = iX >= 0 ? num(c[iX]) : null;
    const y = iY >= 0 ? num(c[iY]) : null;
    if (x === null || y === null) {
      out.unmatched++;
      continue;
    }
    const lx = x - r.origin[0];
    const ly = y - r.origin[1];
    let best: string | null = null;
    let bd = tol;
    for (const [bid, p] of cents) {
      const d = Math.hypot(p[0] - lx, p[1] - ly);
      if (d <= bd) {
        bd = d;
        best = bid;
      }
    }
    if (best) {
      out.items.push([best, entry]);
      out.byCentroid++;
    } else out.unmatched++;
  }
  return out;
}
