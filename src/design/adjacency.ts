// Lots that share a boundary (not just a corner), for merging lots in the design tool. Plain geometry,
// so it runs in the UI: vertices on the other lot's boundary at least 1 m apart mean a shared edge.
import type { Pt } from '../dxf/types';
import type { MPoly } from '../geom/jsts';
import { bboxOf, distToLine } from '../geom/ring';

const TOL = 0.2;

/** Vertices of `a` lying on the boundary of `b`. */
function onBoundary(a: MPoly, b: MPoly): Pt[] {
  const out: Pt[] = [];
  for (const poly of a)
    for (const ring of poly)
      for (const p of ring)
        if (b.some((q) => q.some((r) => distToLine(p[0], p[1], r, true) <= TOL))) out.push(p);
  return out;
}

/** Shared boundary of some length (not a single corner). */
function shareEdge(a: MPoly, b: MPoly): boolean {
  const pts = [...onBoundary(a, b), ...onBoundary(b, a)];
  return pts.some((p) => pts.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= 1));
}

export function adjacentLots(lots: { id: string; geom: MPoly }[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>(lots.map((l) => [l.id, new Set<string>()]));
  const boxes = lots.map((l) => bboxOf(l.geom.flat(2) as Iterable<Pt>));
  for (let i = 0; i < lots.length; i++)
    for (let j = i + 1; j < lots.length; j++) {
      const [a, b] = [boxes[i]!, boxes[j]!];
      if (a.minX > b.maxX + TOL || b.minX > a.maxX + TOL || a.minY > b.maxY + TOL || b.minY > a.maxY + TOL)
        continue;
      if (shareEdge(lots[i]!.geom, lots[j]!.geom)) {
        out.get(lots[i]!.id)!.add(lots[j]!.id);
        out.get(lots[j]!.id)!.add(lots[i]!.id);
      }
    }
  return out;
}

/** Whether the lots form one connected group (each reachable from the others across shared edges). */
export function connected(ids: string[], adj: Map<string, Set<string>>): boolean {
  if (ids.length < 2) return true;
  const want = new Set(ids);
  const seen = new Set([ids[0]!]);
  const todo = [ids[0]!];
  while (todo.length) {
    const x = todo.pop()!;
    for (const n of adj.get(x) ?? [])
      if (want.has(n) && !seen.has(n)) {
        seen.add(n);
        todo.push(n);
      }
  }
  return seen.size === want.size;
}

/** Neighbours of a design lot (a lot or a merged group), as design lot ids. */
export function designNeighbours(
  designId: string,
  adj: Map<string, Set<string>>,
  toDesignId: (lotId: string) => string,
): string[] {
  const members = designId.split('+');
  const out = new Set<string>();
  for (const m of members) for (const n of adj.get(m) ?? []) if (!members.includes(n)) out.add(toDesignId(n));
  return [...out].sort();
}
