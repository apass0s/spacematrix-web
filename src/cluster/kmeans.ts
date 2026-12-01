// k-means++ with restarts, silhouette and inertia (PROMPT §7.3). Deterministic for a given seed.
// This clustering is a feature of the tool, not of the book (it is exploratory).
import { mulberry32 } from '../util/prng';

export type Norm = 'zscore' | 'minmax';

export interface KMeansResult {
  /** Cluster per point, 0..k−1, ordered by ascending centroid of the first column (raw units). */
  labels: number[];
  /** Centroids in raw (un-normalised) units. */
  centroids: number[][];
  /** Within-cluster sum of squares in normalised space. */
  inertia: number;
  k: number;
}

export function normalize(X: number[][], norm: Norm): number[][] {
  if (!X.length) return [];
  const d = X[0]!.length;
  const out = X.map((r) => r.slice());
  for (let j = 0; j < d; j++) {
    const col = X.map((r) => r[j]!);
    if (norm === 'zscore') {
      const m = col.reduce((a, b) => a + b, 0) / col.length;
      const sd = Math.sqrt(col.reduce((a, b) => a + (b - m) ** 2, 0) / col.length) || 1;
      out.forEach((r) => (r[j] = (r[j]! - m) / sd));
    } else {
      const lo = Math.min(...col);
      const span = Math.max(...col) - lo || 1;
      out.forEach((r) => (r[j] = (r[j]! - lo) / span));
    }
  }
  return out;
}

const d2 = (a: number[], b: number[]) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i]! - b[i]!) ** 2;
  return s;
};

function once(
  Z: number[][],
  k: number,
  rand: () => number,
  maxIter: number,
): { labels: number[]; C: number[][]; inertia: number } {
  const n = Z.length;
  // k-means++ seeding
  const C: number[][] = [Z[Math.floor(rand() * n)]!.slice()];
  const dist = Z.map((z) => d2(z, C[0]!));
  while (C.length < k) {
    const total = dist.reduce((a, b) => a + b, 0);
    let r = rand() * total;
    let i = 0;
    if (total > 0) {
      for (; i < n - 1; i++) {
        r -= dist[i]!;
        if (r <= 0) break;
      }
    } else i = Math.floor(rand() * n);
    C.push(Z[i]!.slice());
    for (let j = 0; j < n; j++) dist[j] = Math.min(dist[j]!, d2(Z[j]!, C[C.length - 1]!));
  }
  const labels = new Array<number>(n).fill(0);
  for (let it = 0; it < maxIter; it++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bd = Infinity;
      for (let c = 0; c < k; c++) {
        const dd = d2(Z[i]!, C[c]!);
        if (dd < bd - 1e-15) {
          bd = dd;
          best = c;
        }
      }
      if (labels[i] !== best) {
        labels[i] = best;
        changed = true;
      }
    }
    // update; an empty cluster takes the point farthest from its centroid
    const dim = Z[0]!.length;
    const sums = Array.from({ length: k }, () => new Array<number>(dim).fill(0));
    const counts = new Array<number>(k).fill(0);
    Z.forEach((z, i) => {
      counts[labels[i]!]!++;
      z.forEach((v, j) => (sums[labels[i]!]![j]! += v));
    });
    for (let c = 0; c < k; c++) {
      if (counts[c]) C[c] = sums[c]!.map((s) => s / counts[c]!);
      else {
        let far = 0;
        let fd = -1;
        Z.forEach((z, i) => {
          const dd = d2(z, C[labels[i]!]!);
          if (dd > fd) {
            fd = dd;
            far = i;
          }
        });
        C[c] = Z[far]!.slice();
        labels[far] = c;
        changed = true;
      }
    }
    if (!changed && it > 0) break;
  }
  const inertia = Z.reduce((a, z, i) => a + d2(z, C[labels[i]!]!), 0);
  return { labels, C, inertia };
}

/**
 * Cluster raw points X (rows = points). `restarts` runs of k-means++ from one seeded PRNG; the run
 * with the lowest inertia wins. Labels are renumbered by ascending centroid of column 0 of `orderBy`
 * (default: X) so colours are stable.
 */
export function kmeans(
  X: number[][],
  k: number,
  opts: { seed: number; restarts?: number; norm?: Norm; maxIter?: number; orderCol?: number },
): KMeansResult {
  const n = X.length;
  const kk = Math.max(1, Math.min(k, n));
  if (!n) return { labels: [], centroids: [], inertia: 0, k: kk };
  const Z = normalize(X, opts.norm ?? 'zscore');
  const rand = mulberry32(opts.seed);
  let best: ReturnType<typeof once> | null = null;
  for (let r = 0; r < (opts.restarts ?? 10); r++) {
    const res = once(Z, kk, rand, opts.maxIter ?? 100);
    if (!best || res.inertia < best.inertia - 1e-12) best = res;
  }
  // centroids in raw units, then order clusters by the chosen column
  const dim = X[0]!.length;
  const raw = Array.from({ length: kk }, () => new Array<number>(dim).fill(0));
  const cnt = new Array<number>(kk).fill(0);
  X.forEach((x, i) => {
    const c = best!.labels[i]!;
    cnt[c]!++;
    x.forEach((v, j) => (raw[c]![j]! += v));
  });
  raw.forEach((r, c) => r.forEach((_, j) => (r[j] = cnt[c] ? r[j]! / cnt[c]! : NaN)));
  const col = opts.orderCol ?? 0;
  const order = raw.map((_, c) => c).sort((a, b) => raw[a]![col]! - raw[b]![col]! || a - b);
  const rank = new Array<number>(kk);
  order.forEach((c, i) => (rank[c] = i));
  return {
    labels: best!.labels.map((l) => rank[l]!),
    centroids: order.map((c) => raw[c]!),
    inertia: best!.inertia,
    k: kk,
  };
}

/** Mean silhouette coefficient in normalised space (−1..1; higher = better separated). */
export function silhouette(X: number[][], labels: number[], norm: Norm = 'zscore'): number {
  const Z = normalize(X, norm);
  const n = Z.length;
  const k = Math.max(...labels) + 1;
  if (k < 2 || n <= k) return 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const sums = new Array<number>(k).fill(0);
    const cnt = new Array<number>(k).fill(0);
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      sums[labels[j]!]! += Math.sqrt(d2(Z[i]!, Z[j]!));
      cnt[labels[j]!]!++;
    }
    const own = labels[i]!;
    if (!cnt[own]) continue; // singleton: s = 0
    const a = sums[own]! / cnt[own]!;
    let b = Infinity;
    for (let c = 0; c < k; c++) if (c !== own && cnt[c]) b = Math.min(b, sums[c]! / cnt[c]!);
    total += b === Infinity ? 0 : (b - a) / Math.max(a, b);
  }
  return total / n;
}

/** Silhouette and inertia for k = kMin..kMax, and the k with the best silhouette. */
export function suggestK(
  X: number[][],
  opts: { seed: number; restarts?: number; norm?: Norm; kMin?: number; kMax?: number },
) {
  const rows: { k: number; silhouette: number; inertia: number }[] = [];
  const kMax = Math.min(opts.kMax ?? 8, X.length - 1);
  for (let k = opts.kMin ?? 2; k <= kMax; k++) {
    const r = kmeans(X, k, opts);
    rows.push({ k, silhouette: silhouette(X, r.labels, opts.norm), inertia: r.inertia });
  }
  const best = rows.reduce(
    (a, b) => (b.silhouette > a.silhouette + 1e-9 ? b : a),
    rows[0] ?? { k: 2, silhouette: 0, inertia: 0 },
  );
  return { rows, best: best.k };
}
