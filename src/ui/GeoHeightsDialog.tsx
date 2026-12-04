// Heights from a GIS export (GeoJSON or CSV with WKT): choose the field and its unit, see how many
// buildings it reaches, apply as one undoable step.
import { useMemo, useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  GeoHeightsError,
  looksLikeLevels,
  matchGeoHeights,
  numericFields,
  type GeoFeature,
} from '../io/heightsGeo';
import type { CleanResult } from '../model/types';
import { applyMany } from '../store/analysis';
import { Modal } from './Modal';

export function GeoHeightsDialog({
  feats,
  name,
  r,
  onDone,
}: {
  feats: GeoFeature[];
  name: string;
  r: CleanResult;
  onDone: (msg: string | null) => void;
}) {
  const fields = useMemo(() => numericFields(feats), [feats]);
  const [field, setField] = useState(fields[0] ?? '');
  const [mode, setMode] = useState<'height' | 'levels'>(
    looksLikeLevels(fields[0] ?? '') ? 'levels' : 'height',
  );
  const res = useMemo(() => {
    if (!field) return null;
    try {
      return matchGeoHeights(feats, field, mode, r);
    } catch (e) {
      return e instanceof GeoHeightsError ? e.message : String(e);
    }
  }, [feats, field, mode, r]);
  const ok = res && typeof res !== 'string' && res.matched > 0;
  return (
    <Modal title={t('heightsGeo.title')} onClose={() => onDone(null)}>
      <p class="small">{t('heightsGeo.intro', { file: name, n: feats.length })}</p>
      {!fields.length ? (
        <p class="small warn-text" role="alert">
          {t(feats.length ? 'heightsGeo.noFields' : 'heightsGeo.noPolygons')}
        </p>
      ) : (
        <>
          <label class="param">
            <span>{t('heightsGeo.field')}</span>
            <select
              value={field}
              onChange={(e) => {
                const f = (e.currentTarget as HTMLSelectElement).value;
                setField(f);
                setMode(looksLikeLevels(f) ? 'levels' : 'height');
              }}
            >
              {fields.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <fieldset class="mode small">
            <legend>{t('heightsGeo.unit')}</legend>
            <label class="inline">
              <input
                type="radio"
                name="geo-mode"
                checked={mode === 'height'}
                onChange={() => setMode('height')}
              />
              {t('heights.modeHeight')}
            </label>
            <label class="inline">
              <input
                type="radio"
                name="geo-mode"
                checked={mode === 'levels'}
                onChange={() => setMode('levels')}
              />
              {t('heights.modeLevels')}
            </label>
          </fieldset>
          {typeof res === 'string' && (
            <p class="small warn-text" role="alert">
              {t(res)}
            </p>
          )}
          {res && typeof res !== 'string' && (
            <p class="small" role="status">
              {t('heightsGeo.preview', {
                matched: res.matched,
                total: r.buildings.length,
                empty: res.empty,
                unmatched: res.unmatched,
                unused: res.unused,
              })}
            </p>
          )}
        </>
      )}
      <div class="row">
        <button
          class="btn primary"
          disabled={!ok}
          onClick={() => {
            if (!res || typeof res === 'string') return;
            applyMany(res.items);
            onDone(t('heightsGeo.applied', { n: res.matched, field }));
          }}
        >
          {t('heights.apply')}
        </button>
        <button class="btn ghost" onClick={() => onDone(null)}>
          {t('heightsGeo.cancel')}
        </button>
      </div>
      <p class="small muted">{t('heightsGeo.help')}</p>
    </Modal>
  );
}
