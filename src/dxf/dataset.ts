// Assemble the four role files into one raw dataset in local metric coordinates.
import { parseDxfText } from './entities';
import { decodeDxf, DxfError } from './reader';
import { resolveUnits, type UnitChoice, type UnitResolution } from './units';
import type { BBox, DxfLine, DxfParseResult, DxfPolygon, Msg, ParseOptions, Pt } from './types';
import { DEFAULT_PARSE_OPTIONS } from './types';
import { bboxOf, lineLength, openRing, polygonArea } from '../geom/ring';

export const ROLES = ['buildings', 'lots', 'external', 'internal'] as const;
export type Role = (typeof ROLES)[number];
export const POLYGON_ROLES: readonly Role[] = ['buildings', 'lots'];

export interface FileInput {
  role: Role;
  name: string;
  bytes: Uint8Array;
  units: UnitChoice;
}

export interface RoleData {
  role: Role;
  fileName: string;
  version: string | null;
  units: UnitResolution;
  entityCounts: Record<string, number>;
  layers: Record<string, number>;
  /** Polygons (buildings/lots), local coordinates, rings open. */
  polygons: DxfPolygon[];
  /** Lines (network), local coordinates. Closed polylines keep `closed: true`, open rings stay open. */
  lines: DxfLine[];
  warnings: Msg[];
  errors: Msg[];
  stats: { count: number; area: number; length: number };
}

export interface RawDataset {
  /** Local origin in metres (world = local + origin). */
  origin: Pt;
  bbox: BBox;
  roles: Partial<Record<Role, RoleData>>;
}

/** Ring closure tolerance used only to recognise "closed but not flagged" polylines at parse time (m). */
const CLOSE_EPS = 1e-6;

function toRole(role: Role, res: DxfParseResult): { polygons: DxfPolygon[]; lines: DxfLine[]; warnings: Msg[]; errors: Msg[] } {
  const warnings: Msg[] = [];
  const errors: Msg[] = [];
  let polygons: DxfPolygon[] = [];
  let lines: DxfLine[] = [];
  if (POLYGON_ROLES.includes(role)) {
    polygons = res.polygons.slice();
    let fromLines = 0;
    let open = 0;
    for (const l of res.lines) {
      const o = openRing(l.pts, CLOSE_EPS);
      if ((l.closed || o.wasClosed) && o.pts.length >= 3) {
        polygons.push({ rings: [o.pts], layer: l.layer, handle: l.handle, entity: l.entity });
        fromLines++;
      } else open++;
    }
    if (fromLines) warnings.push({ code: 'warn.polygonsFromPolylines', params: { count: fromLines } });
    if (open) warnings.push({ code: 'warn.openLinesIgnored', params: { count: open } });
    if (!polygons.length) errors.push({ code: 'error.noPolygons' });
  } else {
    lines = res.lines.map((l) => {
      const o = openRing(l.pts, CLOSE_EPS);
      return o.wasClosed && !l.closed ? { ...l, pts: o.pts, closed: true, closedImplicitly: true } : l;
    });
    const implicit = lines.filter((l) => l.closedImplicitly).length;
    if (implicit) warnings.push({ code: 'warn.implicitlyClosed', params: { count: implicit } });
    if (res.polygons.length) {
      for (const p of res.polygons) for (const r of p.rings) lines.push({ pts: r, closed: true, layer: p.layer, handle: p.handle, entity: 'HATCH' });
      warnings.push({ code: 'warn.hatchAsLines', params: { count: res.polygons.length } });
    }
    if (!lines.length) errors.push({ code: 'error.noLines' });
    if (role === 'external' && lines.length && !lines.some((l) => l.closed)) warnings.push({ code: 'warn.externalNotClosed' });
  }
  return { polygons, lines, warnings, errors };
}

/** Parse all files, resolve units, shift to a common local origin. */
export function buildDataset(files: FileInput[], opt: ParseOptions = DEFAULT_PARSE_OPTIONS): RawDataset {
  const parsed: { f: FileInput; res: DxfParseResult; units: UnitResolution }[] = [];
  for (const f of files) {
    let res: DxfParseResult;
    try {
      res = parseDxfText(decodeDxf(f.bytes), opt);
    } catch (e) {
      if (e instanceof DxfError) throw new DxfError(e.code, { ...e.params, file: f.name });
      throw new DxfError('error.readFailed', { file: f.name, detail: String(e) });
    }
    parsed.push({ f, res, units: resolveUnits(res.insunits, res.bbox, f.units) });
  }
  // global bbox in metres
  let gb: BBox | null = null;
  for (const { res, units } of parsed) {
    if (!res.bbox) continue;
    const s = units.scale;
    gb = bboxOf(
      [
        [res.bbox.minX * s, res.bbox.minY * s],
        [res.bbox.maxX * s, res.bbox.maxY * s],
      ],
      gb ?? undefined,
    );
  }
  if (!gb) throw new DxfError('error.emptyFiles');
  // whole-metre origin keeps exported coordinates exact
  const origin: Pt = [Math.floor(gb.minX), Math.floor(gb.minY)];
  const tx = (s: number) => (p: Pt): Pt => [p[0] * s - origin[0], p[1] * s - origin[1]];
  const roles: Partial<Record<Role, RoleData>> = {};
  for (const { f, res, units } of parsed) {
    const t = tx(units.scale);
    const shifted: DxfParseResult = {
      ...res,
      polygons: res.polygons.map((p) => ({ ...p, rings: p.rings.map((r) => r.map(t)) })),
      lines: res.lines.map((l) => ({ ...l, pts: l.pts.map(t) })),
    };
    const r = toRole(f.role, shifted);
    roles[f.role] = {
      role: f.role,
      fileName: f.name,
      version: res.version,
      units,
      entityCounts: res.entityCounts,
      layers: res.layers,
      polygons: r.polygons,
      lines: r.lines,
      warnings: [...units.warnings, ...res.warnings, ...r.warnings],
      errors: r.errors,
      stats: {
        count: r.polygons.length || r.lines.length,
        area: r.polygons.reduce((s, p) => s + polygonArea(p.rings), 0),
        length: r.lines.reduce((s, l) => s + lineLength(l.pts, l.closed), 0),
      },
    };
  }
  const bbox: BBox = { minX: gb.minX - origin[0], minY: gb.minY - origin[1], maxX: gb.maxX - origin[0], maxY: gb.maxY - origin[1] };
  return { origin, bbox, roles };
}

/** Guess a file's role from its name (PT/EN keywords). External is checked before internal ("vias externas"). */
export function guessRole(fileName: string): Role | null {
  const n = fileName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  if (/edif|build|bldg|predi|footprint|constru/.test(n)) return 'buildings';
  if (/lote|\blots?\b|parcel|terreno|plot/.test(n)) return 'lots';
  if (/extern|outer|perim|limite|boundary|contorno|edge/.test(n)) return 'external';
  if (/intern|inner|vias|street|ruas?\b|network|rede|eixo|axis|centerline|centreline/.test(n)) return 'internal';
  return null;
}
