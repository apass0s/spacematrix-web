// Design-tool parameters (PROMPT §8). Dependency-free, so the UI can import them without JSTS.

export interface DesignParams {
  gsiMax: number;
  randomize: boolean;
  seed: number;
  /** Lower bound of the random GSI (default 0.1 × gsiMax). */
  gsiMin: number;
  /** Raise gsiMin to FSI_max / L_max so every lot can reach FSI_max (off by default). */
  gsiMinReachFsi: boolean;
  lMax: number;
  fsiMax: number;
  /** Minimum setback from the street front (island boundary), m. */
  frontSetback: number;
  /** Slicing of the footprints into blocks, for the whole island. */
  slicing: Slicing;
  /** Per-lot slicing overriding the island setting (lot id → setting). */
  lotSlicing: Record<string, Slicing>;
}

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

/** Slicing that applies to a lot: its own setting, else the island's. */
export function slicingFor(p: Pick<DesignParams, 'slicing' | 'lotSlicing'>, lotId: string): Slicing {
  return p.lotSlicing?.[lotId] ?? p.slicing ?? DEFAULT_SLICING;
}

export const DEFAULT_DESIGN: DesignParams = {
  gsiMax: 0.6,
  randomize: false,
  seed: 1,
  gsiMin: 0.06,
  gsiMinReachFsi: false,
  lMax: 4,
  fsiMax: 1.8,
  frontSetback: 0,
  slicing: { ...DEFAULT_SLICING },
  lotSlicing: {},
};
