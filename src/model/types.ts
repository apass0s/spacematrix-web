// Cleaned data model (PROMPT §3). Geometry is MPoly (multi-polygon) because trims and fixes can
// legitimately split a feature; see DECISOES.md D17.
import type { Pt } from '../dxf/types';
import type { MPoly } from '../geom/jsts';
import type { CleanParams } from '../clean/params';
import type { Fix } from '../clean/report';

export type HeightMode = 'height' | 'levels';

export interface Building {
  id: string;
  geom: MPoly;
  footprint: number;
  heightMode: HeightMode;
  height?: number;
  levels: number;
  lotId: string | null;
  islandId: string | null;
  flags: string[];
  /** Index of the source HATCH/polyline in the input file. */
  src: number;
}

export interface Lot {
  id: string;
  geom: MPoly;
  area: number;
  islandId: string | null;
  buildingIds: string[];
  flags: string[];
  src: number;
}

export interface Island {
  id: string;
  geom: MPoly;
  area: number;
  lotIds: string[];
  /** Buildings counted in this island, including those without a lot. */
  buildingIds: string[];
  flags: string[];
}

export interface Fabric {
  geom: MPoly;
  area: number;
  /** Σ l_i: internal network length after cleaning (m). */
  lInternal: number;
  /** Σ l_e: external network length = fabric perimeter (m). */
  lExternal: number;
}

export type EdgeKind = 'external' | 'internal' | 'dangle';
export interface NetEdge {
  pts: Pt[];
  kind: EdgeKind;
  length: number;
}

export interface CleanResult {
  origin: Pt;
  params: CleanParams;
  fabric: Fabric;
  islands: Island[];
  lots: Lot[];
  buildings: Building[];
  network: NetEdge[];
  fixes: Fix[];
}
