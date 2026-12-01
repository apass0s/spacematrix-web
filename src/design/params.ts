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
  typology: 'offset' | 'courtyard';
  /** Minimum setback from the street front (island boundary), m. */
  frontSetback: number;
}

export const DEFAULT_DESIGN: DesignParams = {
  gsiMax: 0.6,
  randomize: false,
  seed: 1,
  gsiMin: 0.06,
  gsiMinReachFsi: false,
  lMax: 4,
  fsiMax: 1.8,
  typology: 'offset',
  frontSetback: 0,
};
