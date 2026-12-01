import { useState } from 'preact/hooks';
import { DEFAULT_PARAMS, type CleanParams } from '../clean/params';
import { t } from '../i18n';
import type { Signal } from '@preact/signals';
import { busy, params, runClean } from '../store/app';
import { NET_COLOR, NET_DASH } from '../views/layers';
import { SEVERITY_COLOR } from './fixText';

type NumKey = { [K in keyof CleanParams]: CleanParams[K] extends number ? K : never }[keyof CleanParams];
const NUMS: { k: NumKey; unit: string; step: number; pct?: boolean }[] = [
  { k: 'snapTol', unit: 'm', step: 0.05 },
  { k: 'maxDangle', unit: 'm', step: 0.1 },
  { k: 'minArea', unit: 'm²', step: 0.5 },
  { k: 'sliverRatio', unit: 'm', step: 0.05 },
  { k: 'containTol', unit: '%', step: 1, pct: true },
  { k: 'nearestLotDist', unit: 'm', step: 0.5 },
  { k: 'simplifyTol', unit: 'm', step: 0.005 },
  { k: 'duplicateIoU', unit: '', step: 0.01 },
];
const RULES: { k: 'lotOverlapRule' | 'buildingOverlapRule' | 'lotSplitRule'; options: string[] }[] = [
  { k: 'lotOverlapRule', options: ['sharedBoundary', 'largerLot'] },
  { k: 'buildingOverlapRule', options: ['trim', 'merge'] },
  { k: 'lotSplitRule', options: ['assignWhole', 'split'] },
];

/** Cleaning parameters with "rerun" (PROMPT §4, panel "Correções"). */
export function ParamsForm() {
  const [draft, setDraft] = useState<CleanParams>(params.value);
  const dirty = JSON.stringify(draft) !== JSON.stringify(params.value);
  const rerun = async () => {
    params.value = draft;
    await runClean();
  };
  return (
    <form
      class="params"
      onSubmit={(e) => {
        e.preventDefault();
        void rerun();
      }}
    >
      {NUMS.map(({ k, unit, step, pct }) => (
        <label class="param" key={k} title={t(`param.${k}.help`)}>
          <span>{t(`param.${k}`)}</span>
          <span class="inline">
            <input
              type="number"
              min={0}
              step={step}
              value={pct ? Math.round(draft[k] * 1000) / 10 : draft[k]}
              onInput={(e) => {
                const v = parseFloat((e.currentTarget as HTMLInputElement).value);
                if (Number.isFinite(v) && v >= 0) setDraft({ ...draft, [k]: pct ? v / 100 : v });
              }}
            />
            <span class="unit">{unit}</span>
          </span>
        </label>
      ))}
      {RULES.map(({ k, options }) => (
        <label class="param" key={k} title={t(`param.${k}.help`)}>
          <span>{t(`param.${k}`)}</span>
          <select
            value={draft[k]}
            onChange={(e) =>
              setDraft({ ...draft, [k]: (e.currentTarget as HTMLSelectElement).value } as CleanParams)
            }
          >
            {options.map((o) => (
              <option value={o} key={o}>
                {t(`param.${k}.${o}`)}
              </option>
            ))}
          </select>
        </label>
      ))}
      <div class="row">
        <button type="submit" class="btn primary" disabled={!!busy.value}>
          {t('report.rerun')}
        </button>
        <button type="button" class="btn ghost" onClick={() => setDraft({ ...DEFAULT_PARAMS })}>
          {t('report.defaults')}
        </button>
        {dirty && <span class="small muted">{t('report.unsaved')}</span>}
      </div>
    </form>
  );
}

const LAYERS = ['islands', 'lots', 'buildings', 'network', 'problems'] as const;
/** Fill swatches, only meaningful on the report screen (neutral colours). Network and Problems use
 * several colours, so they are explained by the line key and the severity key instead. */
const SWATCH: Partial<Record<(typeof LAYERS)[number], string>> = {
  islands: '#f3f1ea',
  lots: '#e6dfcc',
  buildings: '#4b5060',
};
const SEVERITIES = ['fix', 'warn', 'info'] as const;

function LineSwatch({ color, dash }: { color: string; dash?: string }) {
  return (
    <svg width="22" height="8" aria-hidden="true" class="line-swatch">
      <line x1="1" y1="4" x2="21" y2="4" stroke={color} stroke-width="2.5" stroke-dasharray={dash} />
    </svg>
  );
}

export function LayerToggles({
  vis,
  swatches = false,
}: {
  vis: Signal<Record<string, boolean>>;
  swatches?: boolean;
}) {
  return (
    <fieldset class="layer-toggles">
      <legend>{t('layers.title')}</legend>
      {LAYERS.map((id) => (
        <label class="inline" key={id}>
          <input
            type="checkbox"
            checked={vis.value[id]}
            onChange={() => (vis.value = { ...vis.value, [id]: !vis.value[id] })}
          />
          {swatches && SWATCH[id] && (
            <span class="swatch" style={{ background: SWATCH[id] }} aria-hidden="true" />
          )}
          {t(`layers.${id}`)}
        </label>
      ))}
      <p class="small muted legend-net">
        <LineSwatch color={NET_COLOR.internal} /> {t('net.internal')}{' '}
        <LineSwatch color={NET_COLOR.external} dash={NET_DASH} /> {t('net.external')}{' '}
        <LineSwatch color={NET_COLOR.dangle} /> {t('net.dangle')}
        {swatches && vis.value.problems && (
          <>
            {' · '}
            {SEVERITIES.map((s) => (
              <span key={s} class="inline sev">
                <span class="dot" style={{ background: SEVERITY_COLOR[s] }} aria-hidden="true" />{' '}
                {t(`severity.${s}`)}
              </span>
            ))}
          </>
        )}
      </p>
    </fieldset>
  );
}
