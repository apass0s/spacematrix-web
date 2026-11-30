// Map layers for a cleaning result (Phase 2: geometry + Problems layer).
import { fmt, t } from '../i18n';
import type { Ind, Indicators } from '../indicators/compute';
import type { CleanResult } from '../model/types';
import { fixText, SEVERITY_COLOR } from '../ui/fixText';
import type { MapFeature, MapLayer } from './MapView';

export const NET_DASH = '10 6';
export const NET_COLOR = { internal: '#d0621b', external: '#b3261e', dangle: '#7b3fa0' } as const;

/** Indicator lines for a tooltip; L and OSR show "—" when undefined. */
export function indLines(i: Ind | undefined): string[] {
  if (!i) return [];
  const v = (x: number | null, d: number) => (x === null ? '—' : fmt(x, d));
  return [`GSI ${v(i.GSI, 3)} · FSI ${v(i.FSI, 3)}`, `L ${v(i.L, 2)} · OSR ${v(i.OSR, 3)}`];
}

/** Grey by number of levels: light = low, dark = high. */
export function greyFor(levels: number, maxLevels: number): string {
  const t = maxLevels > 0 ? Math.min(1, levels / maxLevels) : 0;
  const l = Math.round(82 - t * 64); // 82 % → 18 % lightness
  return `hsl(220 8% ${l}%)`;
}

export function resultLayers(r: CleanResult, hiddenFixTypes: string[], ind?: Indicators | null): MapLayer[] {
  const maxLevels = ind ? Math.max(1, ...[...ind.buildings.values()].map((b) => b.levels)) : 1;
  const islands: MapFeature[] = r.islands.map((s) => ({
    key: s.id,
    kind: 'poly',
    parts: s.geom,
    tip: () => {
      const i = ind?.islands.get(s.id);
      return [
        `${t('entity.island')} ${s.id}`,
        `${t('tip.area')}: ${fmt(s.area, 1)} m²`,
        `${t('entity.lots')}: ${s.lotIds.length} · ${t('entity.buildings')}: ${s.buildingIds.length}`,
        ...indLines(i),
        ...(i && i.T !== null ? [`T ${fmt(i.T, 3)}`] : []),
      ];
    },
  }));
  const lots: MapFeature[] = r.lots.map((l) => ({
    key: l.id,
    kind: 'poly',
    parts: l.geom,
    tip: () => [
      `${t('entity.lot')} ${l.id}`,
      `${t('tip.area')}: ${fmt(l.area, 1)} m²`,
      `${t('entity.island')}: ${l.islandId ?? '—'} · ${t('entity.buildings')}: ${l.buildingIds.length}`,
      ...indLines(ind?.lots.get(l.id)),
      ...l.flags.map((f) => t(`flag.${f}`)),
    ],
  }));
  const buildings: MapFeature[] = r.buildings.map((b) => {
    const lv = ind?.buildings.get(b.id);
    return {
      key: b.id,
      kind: 'poly',
      parts: b.geom,
      fill: lv ? greyFor(lv.levels, maxLevels) : undefined,
      tip: () => [
        `${t('entity.building')} ${b.id}`,
        `${t('tip.footprint')}: ${fmt(b.footprint, 1)} m²`,
        ...(lv
          ? [
              `${t('tip.levels')}: ${fmt(lv.levels, 0)} · ${t('tip.height')}: ${fmt(lv.height, 1)} m · F ${fmt(lv.gfa, 1)} m²`,
              ...(lv.set ? [] : [t('flag.heightNotProvided')]),
              ...(lv.belowFloor ? [t('flag.belowFloor')] : []),
            ]
          : []),
        `${t('entity.lot')}: ${b.lotId ?? '—'} · ${t('entity.island')}: ${b.islandId ?? '—'}`,
        ...b.flags.filter((f) => f !== 'heightNotProvided').map((f) => t(`flag.${f}`)),
      ],
    };
  });
  const network: MapFeature[] = r.network.map((e, i) => ({
    key: `N${i}`,
    kind: 'line',
    parts: [[e.pts]],
    stroke: NET_COLOR[e.kind],
    // external network dashed, as in the book's figures (it is shared with the neighbouring fabrics)
    dash: e.kind === 'external' ? [10, 6] : undefined,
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
