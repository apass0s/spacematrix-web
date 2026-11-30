export type Pt = [number, number];

/** A warning or error, expressed as an i18n key plus parameters (never hard-coded text). */
export interface Msg {
  code: string;
  params?: Record<string, string | number>;
}

/** A polygon read from a HATCH: rings[0] is the outer ring, the rest are holes. Not yet normalised. */
export interface DxfPolygon {
  rings: Pt[][];
  layer: string;
  handle: string;
  entity: string;
}

/** A polyline/line read from the file (LINE, LWPOLYLINE, POLYLINE, ARC, CIRCLE, ELLIPSE, SPLINE). */
export interface DxfLine {
  pts: Pt[];
  /** Flagged closed in the file (bit 1 of code 70), or an inherently closed entity (CIRCLE). */
  closed: boolean;
  /** Not flagged closed, but the first vertex repeats the last (e.g. externas.dxf). */
  closedImplicitly?: boolean;
  layer: string;
  handle: string;
  entity: string;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DxfParseResult {
  version: string | null;
  insunits: number | null;
  polygons: DxfPolygon[];
  lines: DxfLine[];
  /** Feature count per layer (after INSERT expansion). */
  layers: Record<string, number>;
  /** Raw entity count per type in ENTITIES (before INSERT expansion). */
  entityCounts: Record<string, number>;
  bbox: BBox | null;
  warnings: Msg[];
}

export interface ParseOptions {
  /** Maximum angle (degrees) of one chord when approximating arcs, bulges, ellipses. */
  arcStepDeg: number;
  /** Segments per control point when sampling splines. */
  splineSegmentsPerSpan: number;
}

export const DEFAULT_PARSE_OPTIONS: ParseOptions = { arcStepDeg: 5, splineSegmentsPerSpan: 8 };
