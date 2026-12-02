// Legends (PROMPT §7.1): fabric line (FSI or GSI + N), colour bar for the indicator, grey bar for
// building heights/levels. Shared by the 2D and 3D maps.
import { fmt, t } from '../i18n';
import { indicators } from '../store/analysis';
import { clusterColor, clusters } from '../store/clusters';
import { domain, greyBy, greyMax, mapAgg, mapColorMode, mapIndicator, userDomain } from '../store/mapStyle';
import { gradientCss, greyFor, greyGradientCss, legendTicks, NO_DATA, viridisStops } from '../views/scales';
import type { LegendSpec } from './exportImage';

/** One per viewport (2D or 3D), at the lower right like in the exported PNG. */
export function Legend({ view3d }: { view3d: boolean }) {
  const ind = indicators.value;
  if (!ind) return null;
  const f = ind.fabric;
  const k = mapIndicator.value;
  const v = f[k];
  const [a, b] = domain.value;
  const ticks = legendTicks([a, b]);
  const gm = greyMax.value;
  return (
    <div class="legend" aria-label={t('legend.title')}>
      <p class="legend-fabric">
        <strong>{t('entity.fabric')}</strong> — {k}: {v === null ? '—' : fmt(v, 2)} · N:{' '}
        {f.N === null ? '—' : fmt(f.N, 3)} m/m²
      </p>
      {mapColorMode.value === 'cluster' ? (
        <div class="legend-item">
          <span class="legend-label">
            {t('legend.clusters', { agg: t(mapAgg.value === 'lot' ? 'legend.byLot' : 'legend.byIsland') })}
          </span>
          <span class="swatches">
            {(mapAgg.value === 'lot' ? clusters.value?.lots : clusters.value?.islands)?.rows.map((r) => (
              <span key={r.label} class="inline">
                <span class="swatch" style={{ background: clusterColor(r.label) }} /> {r.label + 1}
              </span>
            ))}
            <span class="inline muted">
              <span class="swatch" style={{ background: clusterColor(undefined) }} />{' '}
              {t('legend.unclustered')}
            </span>
          </span>
        </div>
      ) : (
        <div class="legend-item">
          <span class="legend-head">
            <span class="legend-label">
              {k} — {t(mapAgg.value === 'lot' ? 'legend.byLot' : 'legend.byIsland')}
              {userDomain.value && ` (${t('legend.fixed')})`}
            </span>
            <span class="nodata">
              <span class="swatch" style={{ background: NO_DATA }} /> {t('legend.noData')}
            </span>
          </span>
          <span class="bar" style={{ background: gradientCss() }} />
          <span class="ticks">
            {ticks.map((x, i) => (
              <span key={i}>{fmt(x, 2)}</span>
            ))}
          </span>
        </div>
      )}
      {/* buildings are one neutral colour in 3D: the grey key only applies to the 2D map */}
      {!view3d && (
        <div class="legend-item">
          <span class="legend-label">
            {t(greyBy.value === 'levels' ? 'legend.greyLevels' : 'legend.greyHeight')}
          </span>
          <span class="bar" style={{ background: greyGradientCss() }} />
          <span class="ticks">
            <span>0</span>
            <span>{fmt(gm / 2, greyBy.value === 'levels' ? 1 : 1)}</span>
            <span>{fmt(gm, greyBy.value === 'levels' ? 0 : 1)}</span>
          </span>
        </div>
      )}
    </div>
  );
}

/** The legend as data, for drawing it into exported images (same content as <Legend />). */
export function legendSpec(view3d: boolean): LegendSpec | null {
  const ind = indicators.value;
  if (!ind) return null;
  const f = ind.fabric;
  const k = mapIndicator.value;
  const v = f[k];
  const agg = t(mapAgg.value === 'lot' ? 'legend.byLot' : 'legend.byIsland');
  const title = `${t('entity.fabric')} — ${k}: ${v === null ? '—' : fmt(v, 2)} · N: ${f.N === null ? '—' : fmt(f.N, 3)} m/m²`;
  const rows = (mapAgg.value === 'lot' ? clusters.value?.lots : clusters.value?.islands)?.rows ?? [];
  const color: LegendSpec['color'] =
    mapColorMode.value === 'cluster'
      ? {
          kind: 'swatches',
          label: t('legend.clusters', { agg }),
          items: [
            ...rows.map((r) => ({ color: clusterColor(r.label), label: String(r.label + 1) })),
            { color: clusterColor(undefined), label: t('legend.unclustered') },
          ],
        }
      : {
          kind: 'bar',
          label: `${k} — ${agg}${userDomain.value ? ` (${t('legend.fixed')})` : ''}`,
          stops: viridisStops(),
          ticks: legendTicks(domain.value).map((x) => fmt(x, 2)),
          noData: { color: NO_DATA, label: t('legend.noData') },
        };
  const gm = greyMax.value;
  const grey = view3d
    ? undefined
    : {
        label: t(greyBy.value === 'levels' ? 'legend.greyLevels' : 'legend.greyHeight'),
        from: greyFor(0, 1),
        to: greyFor(1, 1),
        ticks: ['0', fmt(gm / 2, 1), fmt(gm, greyBy.value === 'levels' ? 0 : 1)],
      };
  return { title, color, grey };
}
