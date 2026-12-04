/** Cleaning parameters (PROMPT §4). Distances in metres, areas in m². */
export interface CleanParams {
  /** Snap tolerance for endpoints (gaps, near-closed rings). */
  snapTol: number;
  /** Dangles (dead-end branches) shorter than this are removed as errors; longer ones are kept. */
  maxDangle: number;
  /** Polygons, parts and faces smaller than this are spurious. */
  minArea: number;
  /** Polygons with area/perimeter below this are slivers (≈ half their width). */
  sliverRatio: number;
  /** Containment tolerance: fraction of area allowed outside the container. */
  containTol: number;
  /** Douglas–Peucker tolerance for duplicate/collinear vertex removal. */
  simplifyTol: number;
  /** IoU above which two polygons of the same kind are duplicates. */
  duplicateIoU: number;
  /** Overlapping piece between two lots goes to the lot sharing more boundary with it, or to the larger lot. */
  lotOverlapRule: 'sharedBoundary' | 'largerLot';
  /** Overlapping buildings: trim the smaller one, or merge both into one building. */
  buildingOverlapRule: 'trim' | 'merge';
  /** Lot spread across islands beyond containTol: keep whole in the majority island, or split along the network. */
  lotSplitRule: 'assignWhole' | 'split';
  /** A building outside every lot goes to the nearest lot within this distance. */
  nearestLotDist: number;
  /** Largest gap bridged when the external outline comes in separate pieces that do not close. */
  outlineGapMax: number;
}

export const DEFAULT_PARAMS: CleanParams = {
  snapTol: 0.5,
  maxDangle: 1.0,
  minArea: 1,
  sliverRatio: 0.2,
  containTol: 0.05,
  simplifyTol: 0.01,
  duplicateIoU: 0.95,
  lotOverlapRule: 'sharedBoundary',
  buildingOverlapRule: 'trim',
  lotSplitRule: 'assignWhole',
  nearestLotDist: 2,
  outlineGapMax: 10,
};
