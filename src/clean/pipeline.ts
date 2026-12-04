// Cleaning pipeline: raw dataset + parameters → cleaned fabric, islands, lots, buildings, report.
// Deterministic: same input and parameters → same ids, geometry and report.
import type { RawDataset } from '../dxf/dataset';
import { mpArea, type MPoly } from '../geom/jsts';
import { pointInPolygon } from '../geom/ring';
import type { Building, CleanResult, Island, Lot } from '../model/types';
import { placeBuildings, placeLots } from './containment';
import { buildIslands, byCentroid, padId } from './islands';
import { cleanNetwork } from './network';
import { DEFAULT_PARAMS, type CleanParams } from './params';
import {
  normalizePolygons,
  removeDuplicatesAndNested,
  resolveBuildingOverlaps,
  resolveLotOverlaps,
} from './polygons';
import { Report } from './report';
import { DxfError } from '../dxf/reader';

export interface BuildingDefaults {
  levels: number;
}

export function clean(
  raw: RawDataset,
  params: Partial<CleanParams> = {},
  defaults: BuildingDefaults = { levels: 1 },
): CleanResult {
  const p: CleanParams = { ...DEFAULT_PARAMS, ...params };
  const rep = new Report();

  // 1–5: polygons
  let lotF = normalizePolygons(raw.roles.lots?.polygons ?? [], 'lot', p, rep);
  lotF = removeDuplicatesAndNested(lotF, 'lot', p, rep);
  lotF = resolveLotOverlaps(lotF, p, rep);
  let bldF = normalizePolygons(raw.roles.buildings?.polygons ?? [], 'building', p, rep);
  bldF = removeDuplicatesAndNested(bldF, 'building', p, rep);
  bldF = resolveBuildingOverlaps(bldF, p, rep);

  // 6: network and fabric
  const net = cleanNetwork(raw.roles.external?.lines ?? [], raw.roles.internal?.lines ?? [], p, rep);

  if (!net.fabric.length || mpArea(net.fabric) <= 0)
    throw new DxfError('error.noFabric', { gap: p.outlineGapMax });

  // 7: islands
  const faces = buildIslands(net.edges, net.fabricRing, p, rep);
  const islandGeoms = faces.map((f) => f.geom);
  const islands: Island[] = faces.map((f, i) => ({
    id: padId('I', i, faces.length, 2),
    geom: f.geom,
    area: f.area,
    lotIds: [],
    buildingIds: [],
    flags: [],
  }));

  // 8: containment
  const placedLots = placeLots(lotF, islandGeoms, net.fabric, p, rep);
  const lotOrder = byCentroid(placedLots, (x) => x.f.geom);
  const lots: Lot[] = lotOrder.map((x, i) => ({
    id: padId('L', i, lotOrder.length, 3),
    geom: x.f.geom,
    area: mpArea(x.f.geom),
    islandId: islands[x.island]?.id ?? null,
    buildingIds: [],
    flags: x.f.flags,
    src: x.f.src,
  }));
  const lotGeoms = lots.map((l) => l.geom);
  const lotIsland = lotOrder.map((x) => x.island);

  const placedB = placeBuildings(bldF, lotGeoms, lotIsland, islandGeoms, net.fabric, p, rep);
  const bOrder = byCentroid(placedB, (x) => x.f.geom);
  const buildings: Building[] = bOrder.map((x, i) => ({
    id: padId('B', i, bOrder.length, 4),
    geom: x.f.geom,
    footprint: mpArea(x.f.geom),
    heightMode: 'levels',
    levels: defaults.levels,
    lotId: lots[x.lot]?.id ?? null,
    islandId: islands[x.island]?.id ?? null,
    flags: ['heightNotProvided', ...x.f.flags],
    src: x.f.src,
  }));

  // back-references
  const lotById = new Map(lots.map((l) => [l.id, l]));
  const islandById = new Map(islands.map((s) => [s.id, s]));
  for (const l of lots) if (l.islandId) islandById.get(l.islandId)!.lotIds.push(l.id);
  for (const b of buildings) {
    if (b.lotId) lotById.get(b.lotId)!.buildingIds.push(b.id);
    if (b.islandId) islandById.get(b.islandId)!.buildingIds.push(b.id);
  }

  // report: final ids
  const lotIdBySrc = new Map<number, string>();
  for (const l of lots) if (!lotIdBySrc.has(l.src)) lotIdBySrc.set(l.src, l.id);
  rep.finalize({ lot: lotIdBySrc, building: new Map(buildings.map((b) => [b.src, b.id])) });
  for (const f of rep.fixes) {
    if (f.type === 'buildingNearestLot' && typeof f.detail?.lotIdx === 'number') {
      f.detail = { ...f.detail, lot: lots[f.detail.lotIdx]?.id ?? '' };
      delete f.detail.lotIdx;
    }
    if (f.target === 'island' && f.at) {
      const [x, y] = f.at;
      f.targetId = islands.find((s) => s.geom.some((q) => pointInPolygon(x, y, q)))?.id ?? null;
    }
  }

  const fabricGeom: MPoly = net.fabric;
  return {
    origin: raw.origin,
    params: p,
    fabric: {
      geom: fabricGeom,
      area: mpArea(fabricGeom),
      lInternal: net.lInternal,
      lExternal: net.lExternal,
    },
    islands,
    lots,
    buildings,
    network: net.edges,
    fixes: rep.fixes,
  };
}
