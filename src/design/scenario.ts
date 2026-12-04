// Proposal scenario (PROMPT §8): a proposal replaces the existing buildings of ONE island; the other
// islands keep the existing scenario. Lots, islands, network and fabric geometry are unchanged, so
// N_f does not change.
import type { BuildingLevels, HeightSettings } from '../indicators/compute';
import type { Building, CleanResult, Lot } from '../model/types';
import type { ProposalBuilding } from './generate';
import type { MPoly } from '../geom/jsts';
import { isEdited, membersOf, type DesignParams } from './params';

/** Lots merged by a proposal (they replace their members in the proposal scenario). */
export interface MergedLot {
  id: string;
  members: string[];
  geom: MPoly;
  area: number;
}

export interface Proposal {
  id: string;
  name: string;
  islandId: string;
  params: DesignParams;
  buildings: ProposalBuilding[];
  /** Merged lots (missing in projects saved before lots could be merged). */
  lots?: MergedLot[];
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
  // merged lots take the place of their members
  const mergedLots = active.flatMap((p) =>
    (p.lots ?? []).map((m): Lot => ({
      id: m.id,
      geom: m.geom,
      area: m.area,
      islandId: p.islandId,
      buildingIds: [],
      flags: ['merged'],
      src: -1,
    })),
  );
  const members = new Set(active.flatMap((p) => (p.lots ?? []).flatMap((m) => m.members)));
  // proposals that keep the other lots: the existing buildings go only from the lots they change
  const changed = new Set<string>();
  const partial = new Set<string>();
  for (const p of active) {
    if (!p.params.keepOthers) continue;
    partial.add(p.islandId);
    for (const l of r.lots)
      if (l.islandId === p.islandId && (members.has(l.id) || isEdited(p.params, l.id))) changed.add(l.id);
    for (const m of p.lots ?? []) for (const id of membersOf(m.id)) changed.add(id);
  }
  const lotsNow = [
    ...r.lots
      .filter((l) => !members.has(l.id))
      .map((l) => (changed.has(l.id) ? { ...l, flags: [...l.flags, 'edited'] } : l)),
    ...mergedLots,
  ];
  const lotIsland = new Map(lotsNow.map((l) => [l.id, l.islandId]));
  const kept = r.buildings.filter(
    (b) =>
      !b.islandId ||
      !replaced.has(b.islandId) ||
      (partial.has(b.islandId) && !(b.lotId && changed.has(b.lotId))),
  );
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
      lots: lotsNow.map((l) => ({ ...l, buildingIds: byLot.get(l.id) ?? [] })),
      islands: r.islands.map((i) => ({
        ...i,
        lotIds: lotsNow.filter((l) => l.islandId === i.id).map((l) => l.id),
        buildingIds: byIsland.get(i.id) ?? [],
      })),
    },
    overrides,
  };
}
