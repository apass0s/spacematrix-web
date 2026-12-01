import { describe, expect, it } from 'vitest';
import { kmeans, normalize, silhouette, suggestK } from '../../src/cluster/kmeans';
import { mulberry32 } from '../../src/util/prng';

// three well-separated blobs in (GSI, FSI)
function blobs(seed: number): number[][] {
  const r = mulberry32(seed);
  const centres = [
    [0.1, 0.2],
    [0.4, 1.2],
    [0.7, 3.0],
  ];
  return centres.flatMap(([x, y]) =>
    Array.from({ length: 20 }, () => [x! + (r() - 0.5) * 0.06, y! + (r() - 0.5) * 0.2]),
  );
}

describe('k-means', () => {
  it('is reproducible for a fixed seed', () => {
    const X = blobs(1);
    const a = kmeans(X, 3, { seed: 42 });
    const b = kmeans(X, 3, { seed: 42 });
    expect(a).toEqual(b);
  });

  it('finds the three blobs and orders clusters by centroid of the first column', () => {
    const X = blobs(2);
    const r = kmeans(X, 3, { seed: 7, restarts: 5 });
    expect(r.labels.slice(0, 20).every((l) => l === 0)).toBe(true);
    expect(r.labels.slice(20, 40).every((l) => l === 1)).toBe(true);
    expect(r.labels.slice(40).every((l) => l === 2)).toBe(true);
    expect(r.centroids[0]![0]).toBeCloseTo(0.1, 1);
    expect(r.centroids[2]![1]).toBeCloseTo(3.0, 1);
  });

  it('silhouette is high for separated blobs and suggests k = 3', () => {
    const X = blobs(3);
    const r = kmeans(X, 3, { seed: 1 });
    expect(silhouette(X, r.labels)).toBeGreaterThan(0.7);
    const s = suggestK(X, { seed: 1, kMin: 2, kMax: 6 });
    expect(s.best).toBe(3);
    // inertia decreases with k (elbow curve)
    for (let i = 1; i < s.rows.length; i++)
      expect(s.rows[i]!.inertia).toBeLessThanOrEqual(s.rows[i - 1]!.inertia + 1e-9);
  });

  it('handles k ≥ n, identical points and min-max normalisation', () => {
    expect(kmeans([[1, 1]], 3, { seed: 1 }).k).toBe(1);
    const same = kmeans(
      [
        [1, 1],
        [1, 1],
        [1, 1],
      ],
      2,
      { seed: 1 },
    );
    expect(same.labels).toHaveLength(3);
    expect(normalize([[0], [5], [10]], 'minmax')).toEqual([[0], [0.5], [1]]);
  });
});
