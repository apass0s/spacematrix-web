// Map layers for a cleaning result (Phase 2: geometry + Problems layer).
import { fmt, t } from '../i18n';
import type { CleanResult } from '../model/types';
import { fixText, SEVERITY_COLOR } from '../ui/fixText';
import type { MapFeature, MapLayer } from './MapView';

export const NET_COLOR = { internal: '#d0621b', external: '#b3261e', dangle: '#7b3fa0' } as const;

export function resultLayers(r: CleanResult, hiddenFixTypes: string[]): MapLayer[] {
  const islands: MapFeature[] = r.islands.map((s) => ({
    key: s.id,
    kind: 'poly',
    parts: s.geom,
    tip: () => [`${t('entity.island')} ${s.id}`, `${t('tip.area')}: ${fmt(s.area, 1)} m²`, `${t('entity.lots')}: ${s.lotIds.length} · ${t('entity.buildings')}: ${s.buildingIds.length}`],
  }));
  const lots: MapFeature[] = r.lots.map((l) => ({
    key: l.id,
    kind: 'poly',
    parts: l.geom,
    tip: () => [`${t('entity.lot')} ${l.id}`, `${t('tip.area')}: ${fmt(l.area, 1)} m²`, `${t('entity.island')}: ${l.islandId ?? '—'} · ${t('entity.buildings')}: ${l.buildingIds.length}`, ...l.flags.map((f) => t(`flag.${f}`))],
  }));
  const buildings: MapFeature[] = r.buildings.map((b) => ({
    key: b.id,
    kind: 'poly',
    parts: b.geom,
    tip: () => [
      `${t('entity.building')} ${b.id}`,
      `${t('tip.footprint')}: ${fmt(b.footprint, 1)} m²`,
      `${t('entity.lot')}: ${b.lotId ?? '—'} · ${t('entity.island')}: ${b.islandId ?? '—'}`,
      ...b.flags.map((f) => t(`flag.${f}`)),
    ],
  }));
  const network: MapFeature[] = r.network.map((e, i) => ({
    key: `N${i}`,
    kind: 'line',
    parts: [[e.pts]],
    stroke: NET_COLOR[e.kind],
    tip: () => [t(`net.${e.kind}`), `${t('tip.length')}: ${fmt(e.length, 2)} m`],
  }));
  const problems: MapFeature[] = r.fixes
    .filter((f) => f.at && !hiddenFixTypes.includes(f.type))
    .map((f) => ({
      key: f.id,
      kind: 'point',
      parts: [[[f.at!]]],
      fill: SEVERITY_COLOR[f.severity],
      tip: () => [`${f.id} · ${t(`fix.${f.type}`)}`, fixText(f)],
    }));
  return [
    { id: 'islands', features: islands, style: { fill: '#f3f1ea', stroke: '#8c8571', width: 1.2 } },
    { id: 'lots', features: lots, style: { fill: '#e6dfcc', stroke: '#a69d84', width: 0.6 } },
    { id: 'buildings', features: buildings, style: { fill: '#4b5060', stroke: '#2b2f38', width: 0.4 } },
    { id: 'network', features: network, style: { stroke: NET_COLOR.internal, width: 2 } },
    { id: 'problems', features: problems, style: { stroke: '#ffffff', width: 1.5, radius: 5 } },
  ];
}
