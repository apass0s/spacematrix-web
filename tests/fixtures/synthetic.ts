// Large synthetic fabric for performance checks (PROMPT §11: ≥ 5,000 buildings / 3,000 lots).
// A grid of G × G islands (street centrelines every `block` m); each island holds a row of lots,
// each lot one or two buildings. Small random jitter so geometry is not perfectly regular.
import type { Pt } from '../../src/dxf/types';
import { mulberry32 } from '../../src/util/prng';
import { rawOf, rect } from './rawBuilder';

export function syntheticFabric(G = 10, lotsPerIsland = 30, seed = 1) {
  const r = mulberry32(seed);
  const block = 120; // centreline spacing
  const street = 6; // half street width between centreline and lots
  const size = G * block;
  const internal: Pt[][] = [];
  for (let i = 1; i < G; i++) {
    internal.push([
      [i * block, 0],
      [i * block, size],
    ]);
    internal.push([
      [0, i * block],
      [size, i * block],
    ]);
  }
  const lots: Pt[][][] = [];
  const buildings: Pt[][][] = [];
  const rows = 2;
  const perRow = Math.ceil(lotsPerIsland / rows);
  for (let gx = 0; gx < G; gx++) {
    for (let gy = 0; gy < G; gy++) {
      const x0 = gx * block + street;
      const y0 = gy * block + street;
      const w = (block - 2 * street) / perRow;
      const h = (block - 2 * street) / rows;
      for (let k = 0; k < lotsPerIsland; k++) {
        const cx = x0 + (k % perRow) * w;
        const cy = y0 + Math.floor(k / perRow) * h;
        lots.push([rect(cx, cy, cx + w, cy + h)]);
        const bw = w * (0.4 + 0.3 * r());
        const bh = h * (0.3 + 0.2 * r());
        buildings.push([rect(cx + 1, cy + 1, cx + 1 + bw, cy + 1 + bh)]);
        if (k % 3 !== 2) buildings.push([rect(cx + 1, cy + h - 1 - bh * 0.6, cx + 1 + bw * 0.8, cy + h - 1)]);
      }
    }
  }
  return rawOf({ external: rect(0, 0, size, size), internal, lots, buildings });
}
