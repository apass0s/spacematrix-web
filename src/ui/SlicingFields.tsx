// Slicing controls (design tool): island setting and per-lot override.
import { fmt, t } from '../i18n';
import type { Slicing } from '../design/params';
import { NumberField } from './NumberField';

export function SlicingFields({
  value,
  onChange,
  idPrefix,
}: {
  value: Slicing;
  onChange: (s: Slicing) => void;
  idPrefix: string;
}) {
  return (
    <div class="slicing">
      <label class="inline small">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={() => onChange({ ...value, enabled: !value.enabled })}
        />
        {t('slicing.enable')}
      </label>
      {value.enabled && (
        <>
          <label class="param" for={`${idPrefix}-area`}>
            <span>{t('slicing.maxArea')}</span>
            <span class="inline">
              <NumberField
                id={`${idPrefix}-area`}
                class="num-in"
                min={10}
                step={10}
                value={value.maxArea}
                onChange={(v) => v !== null && onChange({ ...value, maxArea: v })}
              />
              <span class="unit">m²</span>
            </span>
          </label>
          <label class="param" for={`${idPrefix}-gap`}>
            <span>{t('slicing.gap')}</span>
            <span class="inline">
              <NumberField
                id={`${idPrefix}-gap`}
                class="num-in"
                min={0}
                step={0.5}
                value={value.gap}
                onChange={(v) => v !== null && onChange({ ...value, gap: v })}
              />
              <span class="unit">m</span>
            </span>
          </label>
        </>
      )}
    </div>
  );
}

export function slicingShort(s: Slicing | undefined): string {
  if (!s?.enabled) return t('slicing.off');
  return t('slicing.short', { a: fmt(s.maxArea, 0), g: fmt(s.gap, 1) });
}
