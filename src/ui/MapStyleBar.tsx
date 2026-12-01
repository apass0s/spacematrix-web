// Map selectors shared by 2D and 3D (PROMPT §7.1–7.2): indicator, aggregation, colour domain,
// building greys, and the 2D / 3D / split view switch.
import { useState } from 'preact/hooks';
import { fmt, t } from '../i18n';
import {
  greyBy,
  mapAgg,
  mapColorMode,
  mapIndicator,
  mapViewMode,
  observedDomain,
  spacemateBeside,
  userDomain,
  type MapAgg,
  type MapIndicator,
  type MapView3,
} from '../store/mapStyle';
import { InfoButton } from './Info';

function Seg<T extends string>({
  label,
  value,
  options,
  onChange,
  text,
}: {
  label: string;
  value: T;
  options: T[];
  onChange: (v: T) => void;
  text: (v: T) => string;
}) {
  return (
    <div class="seg" role="radiogroup" aria-label={label}>
      <span class="seg-label">{label}</span>
      {options.map((o) => (
        <button
          key={o}
          role="radio"
          aria-checked={value === o}
          class={`btn small ${value === o ? 'active' : 'ghost'}`}
          onClick={() => onChange(o)}
        >
          {text(o)}
        </button>
      ))}
    </div>
  );
}

export function MapStyleBar() {
  const [open, setOpen] = useState(false);
  const obs = observedDomain.value;
  const ud = userDomain.value;
  const [lo, hi] = ud ?? obs;
  const setLo = (x: number) => (userDomain.value = [x, Math.max(x + 1e-6, hi)]);
  const setHi = (x: number) => (userDomain.value = [Math.min(lo, x - 1e-6), x]);
  return (
    <div class="style-bar">
      <Seg<MapView3>
        label={t('style.view')}
        value={mapViewMode.value}
        options={['2d', '3d', 'split', 'spacemate']}
        onChange={(v) => (mapViewMode.value = v)}
        text={(v) => t(`style.view.${v}`)}
      />
      <label class="inline small" hidden={mapViewMode.value === 'spacemate'}>
        <input
          type="checkbox"
          checked={spacemateBeside.value}
          onChange={() => (spacemateBeside.value = !spacemateBeside.value)}
        />
        {t('style.smBeside')}
      </label>
      <Seg<'indicator' | 'cluster'>
        label={t('style.color')}
        value={mapColorMode.value}
        options={['indicator', 'cluster']}
        onChange={(v) => (mapColorMode.value = v)}
        text={(v) => t(`style.color.${v}`)}
      />
      <Seg<MapIndicator>
        label={t('style.indicator')}
        value={mapIndicator.value}
        options={['FSI', 'GSI']}
        onChange={(v) => (mapIndicator.value = v)}
        text={(v) => v}
      />
      <Seg<MapAgg>
        label={t('style.aggregation')}
        value={mapAgg.value}
        options={['lot', 'island']}
        onChange={(v) => (mapAgg.value = v)}
        text={(v) => t(v === 'lot' ? 'entity.lot' : 'entity.island')}
      />
      <InfoButton topic="aggregation" />
      <button
        class={`btn small ${open ? 'active' : 'ghost'}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t('style.more')}
      </button>
      {open && (
        <div class="style-more">
          <fieldset class="domain">
            <legend>{t('style.domain')}</legend>
            <label class="inline small">
              <input type="radio" name="dom" checked={!ud} onChange={() => (userDomain.value = null)} />
              {t('style.domainAuto', { min: fmt(obs[0], 3), max: fmt(obs[1], 3) })}
            </label>
            <label class="inline small">
              <input
                type="radio"
                name="dom"
                checked={!!ud}
                onChange={() => (userDomain.value = [obs[0], obs[1]])}
              />
              {t('style.domainUser')}
            </label>
            <label class="inline small">
              min{' '}
              <input
                type="number"
                step="0.05"
                value={Math.round(lo * 1000) / 1000}
                disabled={!ud}
                onInput={(e) => setLo(parseFloat((e.currentTarget as HTMLInputElement).value) || 0)}
              />
            </label>
            <label class="inline small">
              max{' '}
              <input
                type="number"
                step="0.05"
                value={Math.round(hi * 1000) / 1000}
                disabled={!ud}
                onInput={(e) => setHi(parseFloat((e.currentTarget as HTMLInputElement).value) || 0)}
              />
            </label>
          </fieldset>
          <Seg<'levels' | 'height'>
            label={t('style.greyBy')}
            value={greyBy.value}
            options={['levels', 'height']}
            onChange={(v) => (greyBy.value = v)}
            text={(v) => t(v === 'levels' ? 'heights.modeLevels' : 'heights.modeHeight')}
          />
        </div>
      )}
    </div>
  );
}
