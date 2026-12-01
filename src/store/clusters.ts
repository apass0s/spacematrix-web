// Clustering state (PROMPT §7.3): k-means on (GSI, FSI) [+ L, OSR], lots and islands separately or together.
import { computed, signal } from '@preact/signals';
import { kmeans, suggestK, type Norm } from '../cluster/kmeans';
import type { Ind } from '../indicators/compute';
import { indicators } from './analysis';

/** Okabe–Ito (colourblind-safe), with grey instead of black for the 8th class. */
export const CLUSTER_COLORS = [
  '#E69F00',
  '#56B4E9',
  '#009E73',
  '#F0E442',
  '#0072B2',
  '#D55E00',
  '#CC79A7',
  '#7F7F7F',
];
export const UNCLUSTERED = '#cfcfcf';

export interface ClusterSettings {
  population: 'separate' | 'together';
  kLots: number;
  kIslands: number;
  kAll: number;
  seed: number;
  restarts: number;
  norm: Norm;
  useL: boolean;
  useOSR: boolean;
}

export const clusterSettings = signal<ClusterSettings>({
  population: 'separate',
  kLots: 4,
  kIslands: 3,
  kAll: 4,
  seed: 42,
  restarts: 10,
  norm: 'zscore',
  useL: false,
  useOSR: false,
});

export interface ClusterRow {
  label: number;
  n: number;
  centroid: { GSI: number; FSI: number };
  mean: { GSI: number; FSI: number; L: number | null; OSR: number | null };
}
export interface ClusterSet {
  /** id → cluster label (missing = not clustered: undefined feature). */
  labels: Map<string, number>;
  rows: ClusterRow[];
  excluded: number;
}

function features(i: Ind, s: ClusterSettings): number[] | null {
  if (i.GSI === null || i.FSI === null) return null;
  const v = [i.GSI, i.FSI];
  if (s.useL) {
    if (i.L === null) return null;
    v.push(i.L);
  }
  if (s.useOSR) {
    if (i.OSR === null) return null;
    v.push(i.OSR);
  }
  return v;
}

const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export function clusterPopulation(items: [string, Ind][], k: number, s: ClusterSettings): ClusterSet {
  const pts: { id: string; x: number[]; ind: Ind }[] = [];
  let excluded = 0;
  for (const [id, ind] of items) {
    const x = features(ind, s);
    if (x) pts.push({ id, x, ind });
    else excluded++;
  }
  if (!pts.length) return { labels: new Map(), rows: [], excluded };
  // clusters numbered by ascending FSI centroid (column 1) → stable colours
  const r = kmeans(
    pts.map((p) => p.x),
    k,
    { seed: s.seed, restarts: s.restarts, norm: s.norm, orderCol: 1 },
  );
  const labels = new Map(pts.map((p, i) => [p.id, r.labels[i]!]));
  const rows: ClusterRow[] = r.centroids.map((c, label) => {
    const members = pts.filter((_, i) => r.labels[i] === label).map((p) => p.ind);
    return {
      label,
      n: members.length,
      centroid: { GSI: c[0]!, FSI: c[1]! },
      mean: {
        GSI: mean(members.map((m) => m.GSI))!,
        FSI: mean(members.map((m) => m.FSI))!,
        L: mean(members.map((m) => m.L)),
        OSR: mean(members.map((m) => m.OSR)),
      },
    };
  });
  return { labels, rows, excluded };
}

export const clusters = computed(() => {
  const ind = indicators.value;
  const s = clusterSettings.value;
  if (!ind) return null;
  const lots = [...ind.lots.entries()];
  const islands = [...ind.islands.entries()];
  if (s.population === 'together') {
    const all = clusterPopulation([...lots, ...islands], s.kAll, s);
    return { lots: all, islands: all, together: true as const };
  }
  return {
    lots: clusterPopulation(lots, s.kLots, s),
    islands: clusterPopulation(islands, s.kIslands, s),
    together: false as const,
  };
});

/** Silhouette/elbow over k = 2..8 for one population (run on demand: O(n²)). */
export function suggestFor(pop: 'lots' | 'islands' | 'all') {
  const ind = indicators.value;
  const s = clusterSettings.value;
  if (!ind) return null;
  const items =
    pop === 'lots'
      ? [...ind.lots.entries()]
      : pop === 'islands'
        ? [...ind.islands.entries()]
        : [...ind.lots.entries(), ...ind.islands.entries()];
  const X = items.map(([, i]) => features(i, s)).filter((x): x is number[] => !!x);
  return suggestK(X, { seed: s.seed, restarts: s.restarts, norm: s.norm, kMin: 2, kMax: 8 });
}

export const clusterColor = (label: number | undefined) =>
  label === undefined ? UNCLUSTERED : CLUSTER_COLORS[label % CLUSTER_COLORS.length]!;
