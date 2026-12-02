// Spacematrix indicators (PROMPT §5; Berghauser Pont & Haupt 2023, pp. 96–97).
//   GSI_x = B_x / A_x            FSI_x = F_x / A_x
//   L_x   = FSI_x / GSI_x        OSR_x = (1 − GSI_x) / FSI_x
//   N_f   = [Σl_i + Σl_e / 2] / A_f
//   T_x   = (A_x − Σ A_(x−1)) / A_x   (tare: island vs its lots; fabric vs its islands)
import type { CleanResult } from '../model/types';

export interface HeightSettings {
  /** Floor-to-floor height (m) used to convert height ↔ levels. */
  floorToFloor: number;
  /** Levels assumed for buildings whose height was not provided. */
  defaultLevels: number;
  /** If a height is below one floor, count it as 1 level instead of 0 (off by default: rule followed exactly). */
  subFloorAsOne: boolean;
}

export const DEFAULT_HEIGHT_SETTINGS: HeightSettings = {
  floorToFloor: 3,
  defaultLevels: 1,
  subFloorAsOne: false,
};

/** A value entered by the user for one building, in the mode active when it was entered. */
export interface HeightEntry {
  mode: 'height' | 'levels';
  value: number;
}
export type Heights = Record<string, HeightEntry>;

export interface BuildingLevels {
  levels: number;
  /** Height used for 3D: entered height, or levels × floorToFloor. */
  height: number;
  gfa: number;
  /** True when the user provided a value. */
  set: boolean;
  /** Height below one floor → 0 levels (GFA 0) unless subFloorAsOne. */
  belowFloor: boolean;
  /** Outline inside another building, without a height or with height 0: open space, neither footprint nor building. */
  courtyard?: boolean;
}

export function levelsOf(entry: HeightEntry | undefined, s: HeightSettings): Omit<BuildingLevels, 'gfa'> {
  if (!entry)
    return {
      levels: s.defaultLevels,
      height: s.defaultLevels * s.floorToFloor,
      set: false,
      belowFloor: false,
    };
  if (entry.mode === 'levels') {
    const levels = Math.max(0, Math.floor(entry.value));
    return { levels, height: levels * s.floorToFloor, set: true, belowFloor: false };
  }
  const h = Math.max(0, entry.value);
  let levels = Math.floor(h / s.floorToFloor + 1e-9);
  const belowFloor = h > 0 && levels === 0;
  if (belowFloor && s.subFloorAsOne) levels = 1;
  return { levels, height: h, set: true, belowFloor };
}

export interface Ind {
  A: number;
  B: number;
  F: number;
  GSI: number | null;
  FSI: number | null;
  /** Average number of levels; null when GSI = 0. */
  L: number | null;
  /** Spaciousness; null when FSI = 0 (undefined). */
  OSR: number | null;
  /** Number of buildings counted. */
  n: number;
}
export interface IslandInd extends Ind {
  /** Tare between island and its lots: 1 − ΣA_lots / A_island. */
  T: number | null;
  lotsArea: number;
}
export interface FabricInd extends Ind {
  /** Network density N_f (m/m²). */
  N: number | null;
  lI: number;
  lE: number;
}
// No fabric tare: with islands as centreline faces it is 0 by construction, whereas the book's
// fabric tare is the street area (islands end at the street edge, p. 93). See DECISOES D36.

export interface Indicators {
  buildings: Map<string, BuildingLevels>;
  lots: Map<string, Ind>;
  islands: Map<string, IslandInd>;
  fabric: FabricInd;
}

export function ratios(A: number, B: number, F: number, n: number): Ind {
  if (!(A > 0)) return { A, B, F, GSI: null, FSI: null, L: null, OSR: null, n };
  const GSI = B / A;
  const FSI = F / A;
  return { A, B, F, GSI, FSI, L: GSI > 0 ? FSI / GSI : null, OSR: FSI > 0 ? (1 - GSI) / FSI : null, n };
}

export function computeIndicators(
  r: CleanResult,
  heights: Heights,
  s: HeightSettings,
  overrides?: Map<string, BuildingLevels>,
): Indicators {
  const buildings = new Map<string, BuildingLevels>();
  const acc = (
    m: Map<string, { B: number; F: number; n: number }>,
    k: string | null,
    b: number,
    f: number,
  ) => {
    if (!k) return;
    const v = m.get(k) ?? { B: 0, F: 0, n: 0 };
    v.B += b;
    v.F += f;
    v.n++;
    m.set(k, v);
  };
  const lotAcc = new Map<string, { B: number; F: number; n: number }>();
  const islAcc = new Map<string, { B: number; F: number; n: number }>();
  let B = 0;
  let F = 0;
  let n = 0;
  for (const b of r.buildings) {
    const lv = overrides?.get(b.id) ?? { ...levelsOf(heights[b.id], s), gfa: 0 };
    const courtyard = b.flags.includes('insideBuilding') && (!lv.set || lv.height === 0);
    if (courtyard) Object.assign(lv, { levels: 0, height: 0 });
    const gfa = b.footprint * lv.levels;
    buildings.set(b.id, { ...lv, gfa, courtyard });
    if (courtyard) continue;
    n++;
    acc(lotAcc, b.lotId, b.footprint, gfa);
    acc(islAcc, b.islandId, b.footprint, gfa);
    B += b.footprint;
    F += gfa;
  }
  const lots = new Map<string, Ind>();
  for (const l of r.lots) {
    const v = lotAcc.get(l.id) ?? { B: 0, F: 0, n: 0 };
    lots.set(l.id, ratios(l.area, v.B, v.F, v.n));
  }
  const lotArea = new Map(r.lots.map((l) => [l.id, l.area]));
  const islands = new Map<string, IslandInd>();
  for (const i of r.islands) {
    const v = islAcc.get(i.id) ?? { B: 0, F: 0, n: 0 };
    const lotsArea = i.lotIds.reduce((a, id) => a + (lotArea.get(id) ?? 0), 0);
    islands.set(i.id, {
      ...ratios(i.area, v.B, v.F, v.n),
      lotsArea,
      T: i.area > 0 ? 1 - lotsArea / i.area : null,
    });
  }
  const Af = r.fabric.area;
  const fabric: FabricInd = {
    ...ratios(Af, B, F, n),
    N: Af > 0 ? (r.fabric.lInternal + r.fabric.lExternal / 2) / Af : null,
    lI: r.fabric.lInternal,
    lE: r.fabric.lExternal,
  };
  return { buildings, lots, islands, fabric };
}
