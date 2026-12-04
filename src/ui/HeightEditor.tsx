// Height editing (PROMPT §6): single/multiple selection, one value for all, undo/redo, CSV in/out.
import { useMemo, useState } from 'preact/hooks';
import { fmt, t } from '../i18n';
import { exportHeightsCsv, importHeightsCsv } from '../io/heightsCsv';
import { GeoHeightsError, isGeoFile, readGeoFile, type GeoFeature } from '../io/heightsGeo';
import { GeoHeightsDialog } from './GeoHeightsDialog';
import type { CleanResult } from '../model/types';
import {
  applyHeight,
  applyMany,
  canRedo,
  canUndo,
  focused,
  heights,
  heightSettings,
  indicators,
  inputMode,
  redo,
  selectedBuildings,
  setSelection,
  undo,
} from '../store/analysis';
import { downloadText } from './download';
import { InfoButton } from './Info';

export function HeightEditor({ r }: { r: CleanResult }) {
  const sel = selectedBuildings.value;
  const ind = indicators.value;
  const mode = inputMode.value;
  const s = heightSettings.value;
  const [msg, setMsg] = useState<string | null>(null);
  const [geo, setGeo] = useState<{ name: string; feats: GeoFeature[] } | null>(null);
  // The field shows what the user typed for the current selection+mode, else the selection's
  // common value. Derived during render (no effect), so typing is never overwritten.
  const key = `${mode}|${sel.join(',')}`;
  const [draft, setDraft] = useState<{ key: string; text: string } | null>(null);
  const prefill = useMemo(() => {
    if (!ind || !sel.length) return '';
    const vals = new Set(
      sel.map((id) => (mode === 'levels' ? ind.buildings.get(id)?.levels : ind.buildings.get(id)?.height)),
    );
    return vals.size === 1 ? String([...vals][0] ?? '') : '';
  }, [key, ind]);
  const value = draft?.key === key ? draft.text : prefill;
  const setValue = (text: string) => setDraft({ key, text });

  const num = parseFloat(value.replace(',', '.'));
  const valid = Number.isFinite(num) && num >= 0;
  const belowFloor = mode === 'height' && valid && num > 0 && num < s.floorToFloor;
  const byId = useMemo(() => new Map(r.buildings.map((b) => [b.id, b])), [r]);
  // courtyards need no height: giving them one would turn them into buildings
  const unset = r.buildings
    .filter((b) => !heights.value[b.id] && !ind?.buildings.get(b.id)?.courtyard)
    .map((b) => b.id);

  // lots / islands of the current context: the focused one, else those of the selection
  const lotIds = focused.value?.startsWith('L')
    ? [focused.value]
    : [...new Set(sel.map((id) => byId.get(id)?.lotId).filter((x): x is string => !!x))];
  const islandIds = focused.value?.startsWith('I')
    ? [focused.value]
    : [...new Set(sel.map((id) => byId.get(id)?.islandId).filter((x): x is string => !!x))];
  const inLots = r.buildings.filter((b) => b.lotId && lotIds.includes(b.lotId)).map((b) => b.id);
  const inIslands = r.buildings.filter((b) => b.islandId && islandIds.includes(b.islandId)).map((b) => b.id);

  const apply = () => {
    if (!valid || !sel.length) return;
    applyHeight(sel, { mode, value: mode === 'levels' ? Math.floor(num) : num });
    setDraft(null);
    setMsg(t('heights.applied', { n: sel.length }));
  };

  const single = sel.length === 1 ? ind?.buildings.get(sel[0]!) : undefined;

  return (
    <section class="card" aria-labelledby="heights-title">
      <h2 class="h3" id="heights-title">
        {t('heights.title')} <InfoButton topic="heights" />
      </h2>
      <p class="small" aria-live="polite">
        {sel.length ? t('heights.selected', { n: sel.length }) : t('heights.none')}
        {sel.length > 0 && (
          <button class="btn ghost small" onClick={() => setSelection([])}>
            {t('heights.clear')}
          </button>
        )}
      </p>
      <div class="row small">
        <button
          class="btn small"
          disabled={!inLots.length}
          onClick={() => setSelection(inLots)}
          title={lotIds.join(', ')}
        >
          {t('heights.allInLot')}
        </button>
        <button
          class="btn small"
          disabled={!inIslands.length}
          onClick={() => setSelection(inIslands)}
          title={islandIds.join(', ')}
        >
          {t('heights.allInIsland')}
        </button>
        <button class="btn small" disabled={!unset.length} onClick={() => setSelection(unset)}>
          {t('heights.unset', { n: unset.length })}
        </button>
        <button class="btn small" onClick={() => setSelection(r.buildings.map((b) => b.id))}>
          {t('heights.all')}
        </button>
      </div>
      <fieldset class="mode small">
        <legend class="visually-hidden">{t('heights.mode')}</legend>
        <label class="inline">
          <input
            type="radio"
            name="hmode"
            checked={mode === 'height'}
            onChange={() => (inputMode.value = 'height')}
          />
          {t('heights.modeHeight')}
        </label>
        <label class="inline">
          <input
            type="radio"
            name="hmode"
            checked={mode === 'levels'}
            onChange={() => (inputMode.value = 'levels')}
          />
          {t('heights.modeLevels')}
        </label>
      </fieldset>
      <form
        class="row"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <label class="visually-hidden" for="height-value">
          {mode === 'height' ? t('heights.modeHeight') : t('heights.modeLevels')}
        </label>
        <input
          id="height-value"
          class="value"
          type="number"
          min={0}
          step={mode === 'height' ? 0.1 : 1}
          value={value}
          disabled={!sel.length}
          onInput={(e) => setValue((e.currentTarget as HTMLInputElement).value)}
        />
        <button type="submit" class="btn primary" disabled={!sel.length || !valid}>
          {t('heights.apply')}
        </button>
        <button
          type="button"
          class="btn ghost"
          disabled={!sel.length}
          onClick={() => applyHeight(sel, undefined)}
          title={t('heights.resetHelp')}
        >
          {t('heights.reset')}
        </button>
      </form>
      {belowFloor && (
        <p class="small warn-text" role="alert">
          {t(s.subFloorAsOne ? 'heights.belowFloorAsOne' : 'heights.belowFloor', {
            ftf: fmt(s.floorToFloor, 1),
          })}
        </p>
      )}
      {single?.courtyard && (
        <p class="small muted">
          {sel[0]}: {t('heights.courtyard')}
        </p>
      )}
      {single && !single.courtyard && (
        <p class="small muted">
          {sel[0]}: {fmt(single.levels, 0)} {t('heights.levelsShort')} · {fmt(single.height, 1)} m · F{' '}
          {fmt(single.gfa, 1)} m²{!single.set && ` · ${t('flag.heightNotProvided')}`}
        </p>
      )}
      <div class="row">
        <button class="btn small" disabled={!canUndo.value} onClick={undo} title="Ctrl+Z">
          ↶ {t('heights.undo')}
        </button>
        <button class="btn small" disabled={!canRedo.value} onClick={redo} title="Ctrl+Y">
          ↷ {t('heights.redo')}
        </button>
      </div>
      <div class="row small">
        <button
          class="btn small"
          disabled={!ind}
          onClick={() => ind && downloadText('alturas.csv', exportHeightsCsv(r, ind), 'text/csv')}
        >
          {t('heights.exportCsv')}
        </button>
        <label class="btn small" for="heights-csv">
          {t('heights.importCsv')}
        </label>
        <input
          id="heights-csv"
          class="visually-hidden"
          type="file"
          accept=".csv,.geojson,.json,text/csv,application/geo+json,application/json"
          onChange={async (e) => {
            // read the input before awaiting: currentTarget is null afterwards
            const input = e.currentTarget as HTMLInputElement;
            const f = input.files?.[0];
            if (!f) return;
            const text = await f.text();
            input.value = '';
            // a GIS export of the buildings: match by location (the dialog picks the field)
            if (isGeoFile(f.name, text)) {
              try {
                setGeo({ name: f.name, feats: readGeoFile(f.name, text) });
              } catch (err) {
                setMsg(t(err instanceof GeoHeightsError ? err.message : 'heightsGeo.badFile'));
              }
              return;
            }
            const res = importHeightsCsv(text, r);
            applyMany(res.items);
            setMsg(
              t('heights.imported', {
                byId: res.byId,
                byCentroid: res.byCentroid,
                unmatched: res.unmatched,
                invalid: res.invalid,
              }),
            );
            input.value = '';
          }}
        />
      </div>
      {geo && (
        <GeoHeightsDialog
          {...geo}
          r={r}
          onDone={(m) => {
            setGeo(null);
            if (m) setMsg(m);
          }}
        />
      )}
      {msg && (
        <p class="small muted" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}
