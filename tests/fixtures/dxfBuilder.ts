// Tiny DXF text builder for synthetic test fixtures.
export type G = [number, string | number];

const pairs = (gs: G[]) => gs.map(([c, v]) => `${c}\n${v}`).join('\n');

export function dxf(
  entities: G[][],
  opts: { insunits?: number; blocks?: G[][]; version?: string } = {},
): string {
  const header: G[] = [
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, opts.version ?? 'AC1018'],
  ];
  if (opts.insunits !== undefined) header.push([9, '$INSUNITS'], [70, opts.insunits]);
  header.push([0, 'ENDSEC']);
  const out: G[] = [...header];
  if (opts.blocks) {
    out.push([0, 'SECTION'], [2, 'BLOCKS']);
    for (const b of opts.blocks) out.push(...b);
    out.push([0, 'ENDSEC']);
  }
  out.push([0, 'SECTION'], [2, 'ENTITIES']);
  for (const e of entities) out.push(...e);
  out.push([0, 'ENDSEC'], [0, 'EOF']);
  return pairs(out) + '\n';
}

/** HATCH with polyline boundary paths. Each path: list of [x, y, bulge?]. */
export function hatchPoly(paths: [number, number, number?][][], layer = '0'): G[] {
  const g: G[] = [
    [0, 'HATCH'],
    [5, 'A1'],
    [8, layer],
    [10, 0],
    [20, 0],
    [30, 0],
    [2, 'SOLID'],
    [70, 1],
    [71, 0],
    [91, paths.length],
  ];
  for (const p of paths) {
    const bulge = p.some((v) => (v[2] ?? 0) !== 0);
    g.push([92, 2], [72, bulge ? 1 : 0], [73, 1], [93, p.length]);
    for (const [x, y, b] of p) {
      g.push([10, x], [20, y]);
      if (bulge) g.push([42, b ?? 0]);
    }
    g.push([97, 0]);
  }
  g.push([75, 0], [76, 1], [98, 0]);
  return g;
}

export type Edge =
  | { t: 'line'; a: [number, number]; b: [number, number] }
  | { t: 'arc'; c: [number, number]; r: number; a0: number; a1: number; ccw: boolean };

export function hatchEdges(edges: Edge[]): G[] {
  const g: G[] = [
    [0, 'HATCH'],
    [8, '0'],
    [2, 'SOLID'],
    [70, 1],
    [71, 0],
    [91, 1],
    [92, 1],
    [93, edges.length],
  ];
  for (const e of edges) {
    if (e.t === 'line') g.push([72, 1], [10, e.a[0]], [20, e.a[1]], [11, e.b[0]], [21, e.b[1]]);
    else g.push([72, 2], [10, e.c[0]], [20, e.c[1]], [40, e.r], [50, e.a0], [51, e.a1], [73, e.ccw ? 1 : 0]);
  }
  g.push([97, 0], [75, 0], [76, 1], [98, 0]);
  return g;
}

export function lwpoly(pts: [number, number, number?][], closed: boolean, layer = '0'): G[] {
  const g: G[] = [
    [0, 'LWPOLYLINE'],
    [8, layer],
    [90, pts.length],
    [70, closed ? 1 : 0],
  ];
  for (const [x, y, b] of pts) {
    g.push([10, x], [20, y]);
    if (b) g.push([42, b]);
  }
  return g;
}
