// Scale check (PROMPT §11): ≥ 3,000 lots and ≥ 5,000 buildings. Thresholds are generous (CI machines
// vary); the measured times are printed into test-results/performance.txt.
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clean } from '../../src/clean/pipeline';
import { computeIndicators, DEFAULT_HEIGHT_SETTINGS } from '../../src/indicators/compute';
import { clusterPopulation, clusterSettings } from '../../src/store/clusters';
import { syntheticFabric } from '../fixtures/synthetic';

describe('performance at 3,000 lots / 5,000 buildings', () => {
  const raw = syntheticFabric(10, 30);
  const t0 = performance.now();
  const r = clean(raw);
  const tClean = performance.now() - t0;

  it('builds the expected fabric', () => {
    expect(r.islands).toHaveLength(100);
    expect(r.lots).toHaveLength(3000);
    expect(r.buildings.length).toBeGreaterThanOrEqual(5000);
  });

  it('cleans, recomputes indicators and clusters within budget', () => {
    const t1 = performance.now();
    const heights = Object.fromEntries(
      r.buildings.map((b, i) => [b.id, { mode: 'levels' as const, value: 1 + (i % 6) }]),
    );
    const ind = computeIndicators(r, heights, DEFAULT_HEIGHT_SETTINGS);
    const tInd = performance.now() - t1;
    const t2 = performance.now();
    const cl = clusterPopulation([...ind.lots.entries()], 4, clusterSettings.value);
    const tK = performance.now() - t2;
    expect(cl.rows).toHaveLength(4);
    mkdirSync('test-results', { recursive: true });
    writeFileSync(
      'test-results/performance.txt',
      `lots=${r.lots.length} buildings=${r.buildings.length}\nclean=${tClean.toFixed(0)} ms\nindicators=${tInd.toFixed(1)} ms\nkmeans(10 restarts)=${tK.toFixed(0)} ms\n`,
    );
    expect(tClean).toBeLessThan(60_000);
    expect(tInd).toBeLessThan(200); // per height edit
    expect(tK).toBeLessThan(2_000);
  });
});
