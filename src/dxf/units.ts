import type { BBox, Msg } from './types';

export type UnitChoice = 'auto' | 'm' | 'cm' | 'mm' | 'ft' | 'in';

export const UNIT_SCALE: Record<Exclude<UnitChoice, 'auto'>, number> = {
  m: 1,
  cm: 0.01,
  mm: 0.001,
  ft: 0.3048,
  in: 0.0254,
};

/** $INSUNITS code → metres per unit (only the common ones). */
const INSUNITS_SCALE: Record<number, number> = {
  1: 0.0254,
  2: 0.3048,
  4: 0.001,
  5: 0.01,
  6: 1,
  7: 1000,
  10: 0.9144,
};
const INSUNITS_NAME: Record<number, string> = {
  1: 'in',
  2: 'ft',
  4: 'mm',
  5: 'cm',
  6: 'm',
  7: 'km',
  10: 'yd',
};

export interface UnitResolution {
  scale: number;
  /** Unit actually used. */
  unit: string;
  /** What the header declared ('—' when missing/unitless). */
  declared: string;
  warnings: Msg[];
}

/**
 * Decide the scale to metres. Rules:
 * 1. A user override wins.
 * 2. Missing/unitless header → metres (warning).
 * 3. If the coordinates look like projected metres (UTM-like magnitudes) but the header says otherwise,
 *    trust the coordinates → metres (warning). This is the case of the test data ($INSUNITS = 1, inches).
 * 4. Otherwise use the header, but warn if the resulting extent is implausible for an urban fabric.
 */
export function resolveUnits(insunits: number | null, bbox: BBox | null, choice: UnitChoice): UnitResolution {
  const declared = insunits !== null && INSUNITS_NAME[insunits] ? INSUNITS_NAME[insunits]! : '—';
  if (choice !== 'auto') return { scale: UNIT_SCALE[choice], unit: choice, declared, warnings: [] };
  const warnings: Msg[] = [];
  const headerScale = insunits !== null ? INSUNITS_SCALE[insunits] : undefined;
  const mag = bbox
    ? Math.max(Math.abs(bbox.minX), Math.abs(bbox.maxX), Math.abs(bbox.minY), Math.abs(bbox.maxY))
    : 0;
  const extent = bbox ? Math.max(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY) : 0;
  const looksProjectedMetres = mag > 1e5 && mag < 2e7 && extent > 10 && extent < 1e5;
  if (headerScale === undefined) {
    warnings.push({ code: 'warn.unitsMissing' });
    return { scale: 1, unit: 'm', declared, warnings };
  }
  if (headerScale !== 1 && looksProjectedMetres) {
    warnings.push({ code: 'warn.unitsMismatch', params: { declared } });
    return { scale: 1, unit: 'm', declared, warnings };
  }
  const extM = extent * headerScale;
  if (bbox && (extM < 1 || extM > 1e5))
    warnings.push({ code: 'warn.unitsImplausible', params: { declared, extent: Math.round(extM) } });
  return { scale: headerScale, unit: declared, declared, warnings };
}
