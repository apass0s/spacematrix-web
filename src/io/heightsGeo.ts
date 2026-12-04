// Heights from a GIS export of the buildings (GeoJSON, or CSV with a WKT geometry column, as QGIS writes
// them). Rows are matched by location, not by order: each building of the tool takes the value of the
// exported polygon that contains a point inside it (the smallest one, when polygons are nested).
import Flatbush from 'flatbush';
import type { Pt } from '../dxf/types';
import { bboxOf, pointInPolygon, polygonArea } from '../geom/ring';
import type { HeightEntry } from '../indicators/compute';
import type { CleanResult } from '../model/types';

export interface GeoFeature {
  /** Polygons in world coordinates (rings open or closed). */
  polys: Pt[][][];
  props: Record<string, unknown>;
}

export class GeoHeightsError extends Error {}

/** Drop a byte-order mark (Excel and some exports start with one). */
const noBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

// ---------------------------------------------------------------- CSV (quotes, , or ;)

export function parseCsv(text: string): string[][] {
  const s = noBom(text);
  const firstLine = s.slice(0, s.search(/\r?\n|$/));
  const count = (c: string) => firstLine.replace(/"[^"]*"/g, '').split(c).length;
  const sep = count(';') > count(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

// ---------------------------------------------------------------- WKT

/** POLYGON / MULTIPOLYGON (with or without Z/M) → polygons; anything else → []. */
export function parseWkt(wkt: string): Pt[][][] {
  const m = /^\s*(MULTIPOLYGON|POLYGON)\s*(?:Z|M|ZM)?\s*(\(.*\))\s*$/is.exec(wkt);
  if (!m) return [];
  let i = 0;
  const body = m[2]!;
  const list = (): unknown => {
    while (body[i] === ' ') i++;
    if (body[i] !== '(') {
      const end = body.slice(i).search(/[,)]/);
      const nums = body
        .slice(i, i + end)
        .trim()
        .split(/\s+/)
        .map(Number);
      i += end;
      return [nums[0], nums[1]];
    }
    i++; // (
    const out: unknown[] = [];
    for (;;) {
      out.push(list());
      while (body[i] === ' ') i++;
      if (body[i] === ',') i++;
      else {
        i++; // )
        return out;
      }
    }
  };
  const v = list();
  return m[1]!.toUpperCase() === 'POLYGON' ? [v as Pt[][]] : (v as Pt[][][]);
}

// ---------------------------------------------------------------- reading

export function readGeoFile(name: string, text: string): GeoFeature[] {
  const t = noBom(text).trimStart();
  if (/\.(geo)?json$/i.test(name) || t.startsWith('{')) {
    let gj: { features?: { geometry?: { type: string; coordinates: unknown }; properties?: object }[] };
    try {
      gj = JSON.parse(t);
    } catch {
      throw new GeoHeightsError('heightsGeo.badFile');
    }
    return (gj.features ?? []).flatMap((f) => {
      const g = f.geometry;
      const polys =
        g?.type === 'Polygon'
          ? [g.coordinates as Pt[][]]
          : g?.type === 'MultiPolygon'
            ? (g.coordinates as Pt[][][])
            : [];
      return polys.length ? [{ polys, props: { ...(f.properties ?? {}) } }] : [];
    });
  }
  const rows = parseCsv(t);
  const head = (rows[0] ?? []).map((h) => h.trim());
  const iw = head.findIndex((h) => /^(wkt|geom|geometry|the_geom)$/i.test(h));
  if (iw < 0) return [];
  return rows.slice(1).flatMap((r) => {
    const polys = parseWkt(r[iw] ?? '');
    if (!polys.length) return [];
    const props: Record<string, unknown> = {};
    head.forEach((h, k) => k !== iw && (props[h] = r[k]));
    return [{ polys, props }];
  });
}

/** Is this file a geometry export (as opposed to the tool's own id/cx/cy CSV)? */
export function isGeoFile(name: string, text: string): boolean {
  if (/\.(geo)?json$/i.test(name) || text.trimStart().startsWith('{')) return true;
  const head = parseCsv(text.split(/\r?\n/, 1)[0] ?? '')[0] ?? [];
  return head.some((h) => /^(wkt|geom|geometry|the_geom)$/i.test(h.trim()));
}

export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/^"|"$/g, '');
  if (!t) return null;
  const x = Number(t.includes(',') && !t.includes('.') ? t.replace(',', '.') : t);
  return Number.isFinite(x) ? x : null;
}

/** Fields with numbers, the likeliest height or levels field first. */
export function numericFields(feats: GeoFeature[]): string[] {
  const names = [...new Set(feats.flatMap((f) => Object.keys(f.props)))];
  const ok = names.filter((n) => feats.some((f) => toNumber(f.props[n]) !== null));
  const score = (n: string) =>
    /altura|height|gabarito|pavim|levels?|andares|floors?|n_?pav|storeys?/i.test(n)
      ? 0
      : /^(id|fid|gid|ogc_fid|objectid|x|y|cx|cy|area|perim)/i.test(n)
        ? 2
        : 1;
  return ok.sort((a, b) => score(a) - score(b));
}

/** Guess whether a field holds levels (else metres). */
export const looksLikeLevels = (field: string) =>
  /pavim|levels?|andares|floors?|n_?pav|storeys?|niveis|níveis/i.test(field);

// ---------------------------------------------------------------- matching

/** A point inside the largest polygon: middle of the widest horizontal chord through its middle. */
export function interiorPoint(mp: Pt[][][]): Pt | null {
  const poly = [...mp].sort((a, b) => polygonArea(b) - polygonArea(a))[0];
  if (!poly?.length) return null;
  const b = bboxOf(poly[0]!);
  for (const f of [0.5, 0.37, 0.63, 0.21, 0.79]) {
    const y = b.minY + (b.maxY - b.minY) * f + 1e-7;
    const xs: number[] = [];
    for (const ring of poly)
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i]!;
        const q = ring[(i + 1) % ring.length]!;
        if (p[1] > y !== q[1] > y) xs.push(p[0] + ((y - p[1]) * (q[0] - p[0])) / (q[1] - p[1]));
      }
    xs.sort((u, v) => u - v);
    let best: Pt | null = null;
    let w = 0;
    for (let k = 0; k + 1 < xs.length; k += 2)
      if (xs[k + 1]! - xs[k]! > w) [w, best] = [xs[k + 1]! - xs[k]!, [(xs[k]! + xs[k + 1]!) / 2, y]];
    if (best) return best;
  }
  return null;
}

export interface GeoMatch {
  items: [string, HeightEntry][];
  /** Buildings of the tool that got a value. */
  matched: number;
  /** Buildings inside an exported polygon whose field is empty. */
  empty: number;
  /** Buildings inside no exported polygon. */
  unmatched: number;
  /** Exported polygons that contain no building. */
  unused: number;
}

export function matchGeoHeights(
  feats: GeoFeature[],
  field: string,
  mode: 'height' | 'levels',
  r: CleanResult,
): GeoMatch {
  const [ox, oy] = r.origin;
  // the tool works in projected metres: degrees mean the export used another CRS
  const all = feats.flatMap((f) => f.polys.flat(2));
  if (
    all.length &&
    Math.abs(ox) + Math.abs(oy) > 1000 &&
    all.every((p) => Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)
  )
    throw new GeoHeightsError('heightsGeo.degrees');
  const local = feats.map((f) =>
    f.polys.map((poly) => poly.map((ring) => ring.map((p): Pt => [p[0] - ox, p[1] - oy]))),
  );
  const area = local.map((mp) => mp.reduce((s, poly) => s + polygonArea(poly), 0));
  const ix = new Flatbush(Math.max(1, local.length));
  if (!local.length) ix.add(0, 0, 0, 0);
  for (const mp of local) {
    const b = bboxOf(mp.flat(2));
    ix.add(b.minX, b.minY, b.maxX, b.maxY);
  }
  ix.finish();
  const used = new Set<number>();
  const out: GeoMatch = { items: [], matched: 0, empty: 0, unmatched: 0, unused: 0 };
  for (const b of r.buildings) {
    const p = interiorPoint(b.geom);
    const hits = p
      ? ix
          .search(p[0], p[1], p[0], p[1])
          .filter((i) => local[i]!.some((poly) => pointInPolygon(p[0], p[1], poly)))
          .sort((i, j) => area[i]! - area[j]! || i - j)
      : [];
    if (!hits.length) {
      out.unmatched++;
      continue;
    }
    used.add(hits[0]!);
    const v = toNumber(feats[hits[0]!]!.props[field]);
    if (v === null || v < 0) {
      out.empty++;
      continue;
    }
    out.items.push([b.id, { mode, value: mode === 'levels' ? Math.floor(v) : v }]);
    out.matched++;
  }
  out.unused = feats.length - used.size;
  if (feats.length && !used.size) throw new GeoHeightsError('heightsGeo.noOverlap');
  return out;
}
