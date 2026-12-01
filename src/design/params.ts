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
}

export const DEFAULT_DESIGN: DesignParams = {
  gsiMax: 0.6,
  lMax: 4,
  fsiMax: 1.8,
  frontSetback: 0,
  slicing: { ...DEFAULT_SLICING },
  lots: {},
};

/** Limits of the lot sliders. */
export const LOT_LIMITS = { gsiMin: 0.01, gsiMax: 1, lMin: 1, lMax: 40 } as const;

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

/** Plan of one lot: its specific settings, else the island rule. */
export function planLot(lotId: string, p: DesignParams): LotPlan {
  const s = p.lots[lotId];
  if (!s) return planIsland(p);
  return { L: s.L, g: s.gsi, fsi: s.gsi * s.L, limitedByLmax: false, specific: true };
}

/** Settings that apply to a lot (setback and slicing): its own, else the island's. */
export function lotSetbackSlicing(
  p: DesignParams,
  lotId: string,
): { frontSetback: number; slicing: Slicing } {
  const s = p.lots[lotId];
  return s
    ? { frontSetback: s.frontSetback, slicing: s.slicing }
    : { frontSetback: p.frontSetback, slicing: p.slicing };
}

/** Initial specific settings of a lot: what the island settings give it. */
export function lotDefaults(p: DesignParams): LotSettings {
  const pl = planIsland(p);
  return {
    gsi: Math.round(Math.min(LOT_LIMITS.gsiMax, Math.max(LOT_LIMITS.gsiMin, pl.g || p.gsiMax)) * 1000) / 1000,
    L: Math.max(1, pl.L || 1),
    frontSetback: p.frontSetback,
    slicing: { ...p.slicing },
  };
}

// ------------------------------------------------- coupled lot sliders (FSI = GSI × L)

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const clampG = (g: number) => Math.min(LOT_LIMITS.gsiMax, Math.max(LOT_LIMITS.gsiMin, g));
const clampL = (L: number) => Math.min(LOT_LIMITS.lMax, Math.max(LOT_LIMITS.lMin, Math.round(L)));

/** Moving GSI keeps L (FSI follows). */
export function withGsi(s: LotSettings, gsi: number): LotSettings {
  return { ...s, gsi: r3(clampG(gsi)) };
}
/** Moving L keeps GSI (FSI follows). */
export function withLevels(s: LotSettings, L: number): LotSettings {
  return { ...s, L: clampL(L) };
}
/** Moving FSI keeps L and sets GSI = FSI / L, raising L when GSI would pass 1. */
export function withFsi(s: LotSettings, fsi: number): LotSettings {
  const f = Math.max(LOT_LIMITS.gsiMin, fsi);
  const L = clampL(Math.max(s.L, Math.ceil(f / LOT_LIMITS.gsiMax - 1e-9)));
  return { ...s, L, gsi: r3(clampG(f / L)) };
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
  };
  // older versions: a lot could only override the slicing → specific settings with the island values
  for (const [id, sl] of Object.entries(o.lotSlicing ?? {}))
    if (!p.lots[id]) p.lots[id] = { ...lotDefaults(p), slicing: { ...sl } };
  return p;
}

/** Keep only the specific settings of the given lots (a proposal stores those of its island). */
export function forLots(p: DesignParams, ids: Iterable<string>): DesignParams {
  const lots: Record<string, LotSettings> = {};
  for (const id of ids) if (p.lots[id]) lots[id] = p.lots[id];
  return { ...p, lots };
}
