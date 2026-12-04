import type { Pt } from '../dxf/types';

export type FixType =
  // normalisation
  | 'verticesRemoved'
  | 'ringClosed'
  // validity / spurious
  | 'invalidFixed'
  | 'partDropped'
  | 'tinyRemoved'
  | 'sliverRemoved'
  | 'duplicateRemoved'
  | 'nestedAsHole'
  // overlaps
  | 'lotOverlapResolved'
  | 'buildingOverlapTrimmed'
  | 'buildingOverlapMerged'
  | 'buildingsTouching'
  // network
  | 'gapClosed'
  | 'shortDangleRemoved'
  | 'longDangleKept'
  | 'networkClipped'
  | 'externalMultipart'
  | 'outlineGapBridged'
  | 'outlinePieceIgnored'
  // islands
  | 'faceMerged'
  // containment
  | 'lotOutsideFabric'
  | 'lotSplitAcrossIslands'
  | 'lotSplit'
  | 'buildingOutsideFabric'
  | 'buildingStraddlesLots'
  | 'buildingNearestLot'
  | 'buildingNoLot';

export type Target = 'building' | 'lot' | 'network' | 'fabric' | 'island';
export type Severity = 'info' | 'fix' | 'warn';

export interface Fix {
  /** Sequential id (F0001…), stable for the same input and parameters. */
  id: string;
  type: FixType;
  target: Target;
  /** Final feature id (B0001, L001, I01) when the feature survives; null otherwise. */
  targetId: string | null;
  /** Source index in the input file (for features that may not survive). */
  src: number | null;
  /** Quantity before/after and the change, in `unit`. */
  before?: number;
  after?: number;
  delta?: number;
  unit: 'm' | 'm2' | 'n' | '';
  severity: Severity;
  /** Marker position for the Problems layer (local coordinates). */
  at: Pt | null;
  /** Extra parameters for the message (other ids, etc.). */
  detail?: Record<string, string | number>;
}

export const SEVERITY: Record<FixType, Severity> = {
  verticesRemoved: 'info',
  ringClosed: 'fix',
  invalidFixed: 'fix',
  partDropped: 'fix',
  tinyRemoved: 'fix',
  sliverRemoved: 'fix',
  duplicateRemoved: 'fix',
  nestedAsHole: 'fix',
  lotOverlapResolved: 'fix',
  buildingOverlapTrimmed: 'fix',
  buildingOverlapMerged: 'fix',
  buildingsTouching: 'info',
  gapClosed: 'fix',
  shortDangleRemoved: 'fix',
  longDangleKept: 'info',
  networkClipped: 'fix',
  externalMultipart: 'warn',
  outlineGapBridged: 'warn',
  outlinePieceIgnored: 'warn',
  faceMerged: 'fix',
  lotOutsideFabric: 'warn',
  lotSplitAcrossIslands: 'warn',
  lotSplit: 'fix',
  buildingOutsideFabric: 'warn',
  buildingStraddlesLots: 'info',
  buildingNearestLot: 'warn',
  buildingNoLot: 'warn',
};

export type FixInput = Omit<Fix, 'id' | 'severity' | 'targetId'> & { targetId?: string | null };

export class Report {
  readonly fixes: Fix[] = [];
  add(f: FixInput): Fix {
    const fix: Fix = { ...f, targetId: f.targetId ?? null, id: '', severity: SEVERITY[f.type] };
    this.fixes.push(fix);
    return fix;
  }
  /** Assign final ids to fixes, given maps from source index to final id. */
  finalize(idOf: Partial<Record<'building' | 'lot', Map<number, string>>>) {
    this.fixes.forEach((f, i) => {
      f.id = `F${String(i + 1).padStart(4, '0')}`;
      if (f.target !== 'building' && f.target !== 'lot') return;
      const ids = idOf[f.target];
      if (!f.targetId && f.src !== null) f.targetId = ids?.get(f.src) ?? null;
      // the other feature in a pair (overlap, duplicate, nesting): source index → final id
      const other = f.detail?.otherSrc;
      if (typeof other === 'number') {
        f.detail = { ...f.detail, other: ids?.get(other) ?? `#${other + 1}` };
        delete f.detail.otherSrc;
      }
    });
  }
}

/** Counts per fix type. */
export function summarize(fixes: Fix[]): Partial<Record<FixType, { n: number; total: number }>> {
  const out: Partial<Record<FixType, { n: number; total: number }>> = {};
  for (const f of fixes) {
    const s = (out[f.type] ??= { n: 0, total: 0 });
    s.n++;
    s.total += Math.abs(f.delta ?? 0);
  }
  return out;
}

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV export (coordinates in world units: local + origin). */
export function fixesToCsv(fixes: Fix[], origin: Pt): string {
  const head = [
    'id',
    'type',
    'severity',
    'target',
    'target_id',
    'source_index',
    'before',
    'after',
    'delta',
    'unit',
    'x',
    'y',
    'detail',
  ];
  const rows = fixes.map((f) =>
    [
      f.id,
      f.type,
      f.severity,
      f.target,
      f.targetId,
      f.src,
      f.before?.toFixed(3),
      f.after?.toFixed(3),
      f.delta?.toFixed(3),
      f.unit,
      f.at ? (f.at[0] + origin[0]).toFixed(3) : '',
      f.at ? (f.at[1] + origin[1]).toFixed(3) : '',
      f.detail ? JSON.stringify(f.detail) : '',
    ]
      .map(csvCell)
      .join(','),
  );
  return [head.join(','), ...rows].join('\n');
}
