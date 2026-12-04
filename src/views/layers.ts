// Map layers for a cleaning result: geometry, indicator colours, building greys, Problems layer.
import { fmt, t } from '../i18n';
import type { Ind, Indicators } from '../indicators/compute';
import type { CleanResult } from '../model/types';
import { fixText, SEVERITY_COLOR } from '../ui/fixText';
import type { MapFeature, MapLayer } from './MapView';
import { greyFor } from './scales';
import { lotLabel } from '../design/params';

export const NET_DASH = '10 6';
export const NET_COLOR = { internal: '#d0621b', external: '#b3261e', dangle: '#7b3fa0' } as const;

/** Styling of the analysis map (main screen); absent on the report screen. */
export interface MapStyle {
  indicator: 'FSI' | 'GSI';
  agg: 'lot' | 'island';
  /** Colour by indicator (scale) or by k-means cluster. */
  mode: 'indicator' | 'cluster';
  /** Fill of a lot or island in the current mode (shared by 2D and 3D). */
  fillFor: (kind: 'lot' | 'island', id: string) => string;
  greyBy: 'levels' | 'height';
  greyMax: number;
}

/** Indicator lines for a tooltip; L and OSR show "—" when undefined. */
export function indLines(i: Ind | undefined): string[] {
  if (!i) return [];
  const v = (x: number | null, d: number) => (x === null ? '—' : fmt(x, d));
  return [`GSI ${v(i.GSI, 3)} · FSI ${v(i.FSI, 3)}`, `L ${v(i.L, 2)} · OSR ${v(i.OSR, 3)}`];
}

export function islandTip(r: CleanResult, ind: Indicators | null | undefined, id: string): string[] {
  const s = r.islands.find((x) => x.id === id);
  if (!s) return [];
  const i = ind?.islands.get(id);
  return [
    `${t('entity.island')} ${s.id}`,
    `${t('tip.area')}: ${fmt(s.area, 1)} m²`,
    `${t('entity.lots')}: ${s.lotIds.length} · ${t('entity.buildings')}: ${i?.n ?? s.buildingIds.length}`,
    ...indLines(i),
    ...(i && i.T !== null ? [`T ${fmt(i.T, 3)}`] : []),
  ];
}

export function lotTip(r: CleanResult, ind: Indicators | null | undefined, id: string): string[] {
  const l = r.lots.find((x) => x.id === id);
  if (!l) return [];
  return [
    `${t('entity.lot')} ${lotLabel(l.id)}`,
    `${t('tip.area')}: ${fmt(l.area, 1)} m²`,
    `${t('entity.island')}: ${l.islandId ?? '—'} · ${t('entity.buildings')}: ${ind?.lots.get(id)?.n ?? l.buildingIds.length}`,
    ...indLines(ind?.lots.get(l.id)),
    ...l.flags.map((f) => t(`flag.${f}`)),
  ];
}

export function buildingTip(r: CleanResult, ind: Indicators | null | undefined, id: string): string[] {
  const b = r.buildings.find((x) => x.id === id);
  if (!b) return [];
  const lv = ind?.buildings.get(id);
  if (lv?.courtyard)
    return [
      `${t('entity.courtyard')} ${b.id}`,
      `${t('tip.area')}: ${fmt(b.footprint, 1)} m²`,
      `${t('entity.lot')}: ${b.lotId ?? '—'} · ${t('entity.island')}: ${b.islandId ?? '—'}`,
    ];
  return [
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
  ];
}

/** Tooltip for any feature key (shared by the 2D and 3D maps). */
export function tipFor(r: CleanResult, ind: Indicators | null | undefined, key: string): string[] {
  if (key.startsWith('B')) return buildingTip(r, ind, key);
  if (key.startsWith('L')) return lotTip(r, ind, key);
  if (key.startsWith('I')) return islandTip(r, ind, key);
  return [];
}

export function resultLayers(
  r: CleanResult,
  hiddenFixTypes: string[],
  ind?: Indicators | null,
  style?: MapStyle,
): MapLayer[] {
  const colorIslands = !!style && !!ind && style.agg === 'island';
  const colorLots = !!style && !!ind && style.agg === 'lot';
  const islands: MapFeature[] = r.islands.map((s) => ({
    key: s.id,
    kind: 'poly',
    parts: s.geom,
    fill: colorIslands ? style!.fillFor('island', s.id) : undefined,
    tip: () => islandTip(r, ind, s.id),
  }));
  const lots: MapFeature[] = r.lots.map((l) => ({
    key: l.id,
    kind: 'poly',
    parts: l.geom,
    fill: colorLots ? style!.fillFor('lot', l.id) : undefined,
    tip: () => lotTip(r, ind, l.id),
  }));
  const buildings: MapFeature[] = r.buildings.map((b) => {
    const lv = ind?.buildings.get(b.id);
    const g =
      lv && style ? greyFor(style.greyBy === 'levels' ? lv.levels : lv.height, style.greyMax) : undefined;
    // proposal buildings (design tool) get a green outline
    const proposal = b.flags.includes('proposal');
    // (the report has no heights yet: every inner outline is a courtyard there)
    // a courtyard shows what is under it, but can still be selected (to change its height)
    if (lv ? lv.courtyard : b.flags.includes('insideBuilding'))
      return {
        key: b.id,
        kind: 'poly',
        parts: b.geom,
        fill: 'rgba(0,0,0,0)',
        tip: () => buildingTip(r, ind, b.id),
      };
    return {
      key: b.id,
      kind: 'poly',
      parts: b.geom,
      fill: g,
      stroke: proposal ? '#0b7a3e' : undefined,
      tip: () => buildingTip(r, ind, b.id),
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
  if (!style) {
    // report screen: neutral geometry
    return [
      { id: 'islands', features: islands, style: { fill: '#f3f1ea', stroke: '#8c8571', width: 0 } },
      { id: 'lots', features: lots, style: { fill: '#e6dfcc', stroke: '#7d7563', width: 0.8 } },
      { id: 'buildings', features: buildings, style: { fill: '#4b5060', stroke: '#2b2f38', width: 0.4 } },
      { id: 'network', features: network, style: { stroke: NET_COLOR.internal, width: 2 } },
      { id: 'problems', features: problems, style: { stroke: '#ffffff', width: 1.5, radius: 5 } },
    ];
  }
  // Analysis map: the selected aggregation is filled with the indicator colour. Islands are fill-only
  // (their edges are the network lines, which stay visible); lots always keep a visible outline.
  return [
    {
      id: 'islands',
      features: islands,
      style: { fill: colorIslands ? undefined : '#f3f1ea', stroke: '#8c8571', width: 0 },
    },
    {
      id: 'lots',
      features: lots,
      style: { fill: colorLots ? undefined : 'rgba(0,0,0,0)', stroke: '#4a463b', width: 0.8 },
    },
    { id: 'buildings', features: buildings, style: { fill: '#4b5060', stroke: '#ffffff', width: 0.7 } },
    { id: 'network', features: network, style: { stroke: NET_COLOR.internal, width: 2 } },
    { id: 'problems', features: problems, style: { stroke: '#ffffff', width: 1.5, radius: 5 } },
  ];
}
