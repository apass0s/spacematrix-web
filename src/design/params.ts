// Design-tool parameters (PROMPT §8). Dependency-free, so the UI can import them without JSTS.
//
// A proposal is configured by general settings for its island (GSI_max, FSI_max, L_max, minimum
// front setback, slicing) and, optionally, specific settings for individual lots (actual GSI and L —
// FSI = GSI × L — front setback and slicing) that differ from the rest of the island.

/**
 * Slicing (user request): the footprint is cut by equally spaced planes perpendicular to its long
 * axis into n = ⌈footprint / maxArea⌉ blocks, separated by `gap` metres.
 */
export interface Slicing {
  enabled: boolean;
  /** Maximum footprint of one block (m²). */
  maxArea: number;
  /** Distance between blocks (m). */
  gap: number;
}

export const DEFAULT_SLICING: Slicing = { enabled: false, maxArea: 300, gap: 4 };

/** Specific settings of one lot: actual values, not maxima. FSI = gsi × L. */
export interface LotSettings {
  gsi: number;
  /** Levels (whole number ≥ 1). */
  L: number;
  /** Minimum setback from the street front, m. */
  frontSetback: number;
  slicing: Slicing;
}

export interface DesignParams {
  gsiMax: number;
  lMax: number;
  fsiMax: number;
  /** Minimum setback from the street front, m. */
  frontSetback: number;
  /** Slicing of the footprints into blocks, for the whole island. */
  slicing: Slicing;
  /** Lots with specific settings (lot id → settings); the other lots follow the island settings. */
  lots: Record<string, LotSettings>;
  /** Groups of adjacent lots merged into one larger lot (id: the members joined by "+"). */
  merges: string[][];
  /**
   * Lots with no specific settings keep their existing buildings (true), or follow the island
   * settings (false): with true, a proposal changes only the lots with specific settings and the
   * merged lots.
   */
  keepOthers: boolean;
}

export const DEFAULT_DESIGN: DesignParams = {
  gsiMax: 0.6,
  lMax: 4,
  fsiMax: 1.8,
  frontSetback: 0,
  slicing: { ...DEFAULT_SLICING },
  lots: {},
  merges: [],
  keepOthers: false,
};

/** Smallest GSI of a lot with specific settings. */
export const LOT_GSI_MIN = 0.01;

type IslandLimits = Pick<DesignParams, 'gsiMax' | 'lMax' | 'fsiMax' | 'frontSetback'>;

/** Ranges of the lot sliders, from the general island settings. */
export function lotRanges(p: IslandLimits) {
  return {
    gsi: [LOT_GSI_MIN, Math.max(LOT_GSI_MIN, Math.min(p.gsiMax, p.fsiMax))],
    L: [1, Math.max(1, Math.min(p.lMax, Math.floor(p.fsiMax / LOT_GSI_MIN + 1e-9)))],
    fsi: [LOT_GSI_MIN, Math.max(LOT_GSI_MIN, Math.min(p.fsiMax, p.gsiMax * p.lMax))],
  } as const;
}

export interface LotPlan {
  /** Levels. */
  L: number;
  /** GSI of the lot (FSI_max / L when it can be reached, else GSI_max). */
  g: number;
  fsi: number;
  limitedByLmax: boolean;
  /** The lot has specific settings. */
  specific: boolean;
}

/** Island rule (§8 steps 1–3): g0 = GSI_max, L = min(L_max, ⌈FSI_max / g0⌉), then g = FSI_max / L. */
export function planIsland(p: Pick<DesignParams, 'gsiMax' | 'lMax' | 'fsiMax'>): LotPlan {
  const g0 = p.gsiMax;
  if (!(g0 > 0) || !(p.fsiMax > 0) || p.lMax < 1)
    return { L: 0, g: 0, fsi: 0, limitedByLmax: false, specific: false };
  const L = Math.max(1, Math.min(p.lMax, Math.ceil(p.fsiMax / g0 - 1e-9)));
  if (g0 * L >= p.fsiMax - 1e-12)
    return { L, g: p.fsiMax / L, fsi: p.fsiMax, limitedByLmax: false, specific: false };
  return { L, g: g0, fsi: g0 * L, limitedByLmax: true, specific: false };
}

/** Plan of one lot: its specific settings (within the island limits), else the island rule. */
export function planLot(lotId: string, p: DesignParams): LotPlan {
  if (!p.lots[lotId]) return planIsland(p);
  const s = fitLot(p.lots[lotId], p);
  return { L: s.L, g: s.gsi, fsi: s.gsi * s.L, limitedByLmax: false, specific: true };
}

/** Settings that apply to a lot (setback and slicing): its own, else the island's. */
export function lotSetbackSlicing(
  p: DesignParams,
  lotId: string,
): { frontSetback: number; slicing: Slicing } {
  const s = p.lots[lotId] ? fitLot(p.lots[lotId], p) : p;
  return { frontSetback: s.frontSetback, slicing: s.slicing };
}

/** Initial specific settings of a lot: what the island settings give it. */
export function lotDefaults(p: DesignParams): LotSettings {
  const pl = planIsland(p);
  return {
    gsi: Math.max(LOT_GSI_MIN, pl.g || p.gsiMax),
    L: Math.max(1, pl.L || 1),
    frontSetback: p.frontSetback,
    slicing: { ...p.slicing },
  };
}

// ------------------------------------------------- coupled lot sliders (FSI = GSI × L)

const clamp = (x: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, x));

/**
 * Lot settings within the island limits: GSI ≤ GSI_max, L ≤ L_max, FSI ≤ FSI_max (GSI is trimmed),
 * setback ≥ the island minimum. Applied where the settings are used, not to the stored values, so
 * a limit being typed ("1" on the way to "1.8") does not destroy them.
 */
export function fitLot(s: LotSettings, p: IslandLimits): LotSettings {
  const r = lotRanges(p);
  const L = clamp(Math.round(s.L), r.L);
  const gsi = Math.min(clamp(s.gsi, r.gsi), p.fsiMax / L);
  return { ...s, L, gsi, frontSetback: Math.max(s.frontSetback, p.frontSetback) };
}

/** Moving GSI keeps L (FSI follows); L is lowered only when FSI would pass FSI_max. */
export function withGsi(s: LotSettings, gsi: number, p: IslandLimits): LotSettings {
  const r = lotRanges(p);
  const g = clamp(gsi, r.gsi);
  return fitLot({ ...s, gsi: g, L: Math.min(s.L, Math.max(1, Math.floor(p.fsiMax / g + 1e-9))) }, p);
}
/** Moving L keeps GSI (FSI follows); GSI is lowered only when FSI would pass FSI_max. */
export function withLevels(s: LotSettings, L: number, p: IslandLimits): LotSettings {
  return fitLot({ ...s, L }, p);
}
/** Moving FSI keeps L and sets GSI = FSI / L; L changes only when GSI would leave its range. */
export function withFsi(s: LotSettings, fsi: number, p: IslandLimits): LotSettings {
  const r = lotRanges(p);
  const f = clamp(fsi, r.fsi);
  const lo = Math.ceil(f / r.gsi[1] - 1e-9);
  const hi = Math.max(1, Math.floor(f / r.gsi[0] + 1e-9));
  const L = clamp(Math.min(hi, Math.max(lo, s.L)), r.L);
  return fitLot({ ...s, L, gsi: f / L }, p);
}

// ------------------------------------------------- migration of saved projects

/** Bring parameters saved by earlier versions (randomiser, per-lot slicing only) to the current shape. */
export function normalizeParams(raw: unknown): DesignParams {
  const o = (raw ?? {}) as Partial<DesignParams> & { lotSlicing?: Record<string, Slicing> };
  const p: DesignParams = {
    gsiMax: o.gsiMax ?? DEFAULT_DESIGN.gsiMax,
    lMax: o.lMax ?? DEFAULT_DESIGN.lMax,
    fsiMax: o.fsiMax ?? DEFAULT_DESIGN.fsiMax,
    frontSetback: o.frontSetback ?? 0,
    slicing: { ...DEFAULT_SLICING, ...(o.slicing ?? {}) },
    lots: { ...(o.lots ?? {}) },
    merges: (o.merges ?? []).map((g) => [...g]),
    keepOthers: o.keepOthers ?? false,
  };
  // older versions: a lot could only override the slicing → specific settings with the island values
  for (const [id, sl] of Object.entries(o.lotSlicing ?? {}))
    if (!p.lots[id]) p.lots[id] = { ...lotDefaults(p), slicing: { ...sl } };
  return p;
}

/** Keep only the specific settings of the given lots, within the island limits (a proposal stores those of its island). */
export function forLots(p: DesignParams, ids: Iterable<string>): DesignParams {
  const all = new Set(ids);
  const merges = p.merges.filter((g) => g.every((id) => all.has(id))).map((g) => [...g]);
  const lots: Record<string, LotSettings> = {};
  for (const id of designLotIds([...all], merges)) if (p.lots[id]) lots[id] = fitLot(p.lots[id], p);
  return { ...p, lots, merges };
}

// ------------------------------------------------- merged lots

/** Id of a merged lot: its members in order, joined by "+" (L012+L013). */
export const mergedId = (group: string[]) => [...group].sort().join('+');

/** Lots of an island as the design tool sees them: merged groups in place of their members. */
export function designLotIds(islandLotIds: string[], merges: string[][]): string[] {
  const ids = new Set(islandLotIds);
  const groups = merges.filter((g) => g.length > 1 && g.every((id) => ids.has(id)));
  const inGroup = new Set(groups.flat());
  return [...islandLotIds.filter((id) => !inGroup.has(id)), ...groups.map(mergedId)];
}

/**
 * Whether the proposal changes a design lot (a lot or a merged group): every lot, unless the other
 * lots keep their existing buildings; then only lots with specific settings and merged lots.
 */
export const isEdited = (p: DesignParams, designId: string) =>
  !p.keepOthers || !!p.lots[designId] || designId.includes('+');

/** Short name of a lot for display: a merged lot of many lots as "L001+…+L017 (17)". */
export function lotLabel(id: string): string {
  const m = id.split('+');
  return m.length <= 3 ? id : `${m[0]}+…+${m[m.length - 1]} (${m.length})`;
}

/** Members of a design lot (the lot itself, or the lots of a merged group). */
export const membersOf = (designId: string) => designId.split('+');

/**
 * Lots that merging these design lots (lots or merged groups) gives: their members, plus the whole of
 * any merged group one of them belongs to.
 */
export function mergeGroup(p: DesignParams, ids: string[]): string[] {
  const group = new Set(ids.flatMap(membersOf));
  for (const g of p.merges) if (g.some((id) => group.has(id))) for (const id of g) group.add(id);
  return [...group].sort();
}

/**
 * Merge design lots (each a lot or a merged group) into one group. Specific settings of the old lots
 * are dropped: the new lot follows the island until it gets its own.
 */
export function mergeLots(p: DesignParams, ids: string[]): DesignParams {
  const group = mergeGroup(p, ids);
  if (group.length < 2) return p;
  const merges = [...p.merges.filter((g) => !g.some((id) => group.includes(id))), group];
  const lots = { ...p.lots };
  for (const id of Object.keys(lots)) if (membersOf(id).some((x) => group.includes(x))) delete lots[id];
  return { ...p, merges, lots };
}

/** Undo a merge: its lots become separate again. */
export function unmergeLot(p: DesignParams, designId: string): DesignParams {
  const lots = { ...p.lots };
  delete lots[designId];
  return { ...p, lots, merges: p.merges.filter((g) => mergedId(g) !== designId) };
}
