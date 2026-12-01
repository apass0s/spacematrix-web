// Legends (PROMPT §7.1): fabric line (FSI or GSI + N), colour bar for the indicator, grey bar for
// building heights/levels. Shared by the 2D and 3D maps.
import { fmt, t } from '../i18n';
import { indicators } from '../store/analysis';
import { domain, greyBy, greyMax, mapAgg, mapIndicator, userDomain } from '../store/mapStyle';
import { gradientCss, greyGradientCss, legendTicks, NO_DATA } from '../views/scales';

export function Legend() {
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
        <strong>{t('entity.fabric')}</strong> — {k}: {v === null ? '—' : fmt(v, 2)} · N: {f.N === null ? '—' : fmt(f.N, 3)} m/m² ({f.N === null ? '—' : fmt(f.N * 10000, 0)} m/ha)
      </p>
      <div class="legend-item">
        <span class="legend-label">
          {k} — {t(mapAgg.value === 'lot' ? 'legend.byLot' : 'legend.byIsland')}
          {userDomain.value && ` (${t('legend.fixed')})`}
        </span>
        <span class="bar" style={{ background: gradientCss() }} />
        <span class="ticks">
          {ticks.map((x, i) => (
            <span key={i}>{fmt(x, 2)}</span>
          ))}
        </span>
        <span class="nodata">
          <span class="swatch" style={{ background: NO_DATA }} /> {t('legend.noData')}
        </span>
      </div>
      <div class="legend-item">
        <span class="legend-label">{t(greyBy.value === 'levels' ? 'legend.greyLevels' : 'legend.greyHeight')}</span>
        <span class="bar" style={{ background: greyGradientCss() }} />
        <span class="ticks">
          <span>0</span>
          <span>{fmt(gm / 2, greyBy.value === 'levels' ? 1 : 1)}</span>
          <span>{fmt(gm, greyBy.value === 'levels' ? 0 : 1)}</span>
        </span>
      </div>
    </div>
  );
}
