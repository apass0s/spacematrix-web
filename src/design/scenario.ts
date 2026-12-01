// Proposal scenario (PROMPT §8): a proposal replaces the existing buildings of ONE island; the other
// islands keep the existing scenario. Lots, islands, network and fabric geometry are unchanged, so
// N_f does not change.
import type { BuildingLevels, HeightSettings } from '../indicators/compute';
import type { Building, CleanResult } from '../model/types';
import type { ProposalBuilding } from './generate';
import type { DesignParams } from './params';

export interface Proposal {
  id: string;
  name: string;
  islandId: string;
  params: DesignParams;
  buildings: ProposalBuilding[];
  createdAt: string;
}

/** Merge the active proposals into the cleaned result; heights of proposal buildings as overrides. */
export function applyProposals(
  r: CleanResult,
  active: Proposal[],
  s: HeightSettings,
): { result: CleanResult; overrides: Map<string, BuildingLevels> } {
  const overrides = new Map<string, BuildingLevels>();
  if (!active.length) return { result: r, overrides };
  const replaced = new Set(active.map((p) => p.islandId));
  const lotIsland = new Map(r.lots.map((l) => [l.id, l.islandId]));
  const kept = r.buildings.filter((b) => !b.islandId || !replaced.has(b.islandId));
  const added: Building[] = [];
  for (const p of active) {
    for (const pb of p.buildings) {
      added.push({
        id: pb.id,
        geom: pb.geom,
        footprint: pb.footprint,
        heightMode: 'levels',
        levels: pb.levels,
        lotId: pb.lotId,
        islandId: lotIsland.get(pb.lotId) ?? p.islandId,
        flags: [
          'proposal',
          ...(pb.plan.limitedByLmax ? ['limitedByLmax'] : []),
          ...(pb.ok ? [] : ['footprintApprox']),
        ],
        src: -1,
      });
      overrides.set(pb.id, {
        levels: pb.levels,
        height: pb.levels * s.floorToFloor,
        set: true,
        belowFloor: false,
        gfa: 0,
      });
    }
  }
  const buildings = [...kept, ...added];
  const byLot = new Map<string, string[]>();
  const byIsland = new Map<string, string[]>();
  for (const b of buildings) {
    if (b.lotId) byLot.set(b.lotId, [...(byLot.get(b.lotId) ?? []), b.id]);
    if (b.islandId) byIsland.set(b.islandId, [...(byIsland.get(b.islandId) ?? []), b.id]);
  }
  return {
    result: {
      ...r,
      buildings,
      lots: r.lots.map((l) => ({ ...l, buildingIds: byLot.get(l.id) ?? [] })),
      islands: r.islands.map((i) => ({ ...i, buildingIds: byIsland.get(i.id) ?? [] })),
    },
    overrides,
  };
}
