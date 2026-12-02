// Step 2: correction report (PROMPT §4.9) — summary, parameters, fixes list, Problems map, downloads.
import { useMemo, useState } from 'preact/hooks';
import { fixesToCsv, summarize, type Fix, type FixType } from '../clean/report';
import { fmt, t } from '../i18n';
import type { CleanResult } from '../model/types';
import { applyPendingHeights } from '../store/analysis';
import { dataset, hiddenFixTypes, selectedFix, step, visibleLayers } from '../store/app';
import { resultLayers } from '../views/layers';
import { MapView } from '../views/MapView';
import { LayerToggles, ParamsForm } from './Controls';
import { downloadText } from './download';
import { InputFiles } from './InputFiles';
import { fixText, qty, SEVERITY_COLOR } from './fixText';
import { InfoButton } from './Info';

export function FabricSummary({ r }: { r: CleanResult }) {
  const sumIslands = r.islands.reduce((a, s) => a + s.area, 0);
  return (
    <dl class="kv small">
      <dt>{t('summary.fabricArea')}</dt>
      <dd>{fmt(r.fabric.area, 1)} m²</dd>
      <dt>Σ l_i</dt>
      <dd>{fmt(r.fabric.lInternal, 1)} m</dd>
      <dt>Σ l_e</dt>
      <dd>{fmt(r.fabric.lExternal, 1)} m</dd>
      <dt>{t('entity.islands')}</dt>
      <dd>
        {fmt(r.islands.length, 0)} · Σ {fmt(sumIslands, 1)} m²
      </dd>
      <dt>{t('entity.lots')}</dt>
      <dd>{fmt(r.lots.length, 0)}</dd>
      <dt>{t('entity.buildings')}</dt>
      <dd>{fmt(r.buildings.filter((b) => !b.flags.includes('insideBuilding')).length, 0)}</dd>
    </dl>
  );
}

function toggleType(type: string) {
  const h = hiddenFixTypes.value;
  hiddenFixTypes.value = h.includes(type) ? h.filter((x) => x !== type) : [...h, type];
}

export function ReportScreen({ r }: { r: CleanResult }) {
  const [focus, setFocus] = useState<{ at: [number, number]; seq: number } | null>(null);
  const summary = useMemo(() => summarize(r.fixes), [r]);
  const types = Object.keys(summary) as FixType[];
  const hidden = hiddenFixTypes.value;
  const shown = r.fixes.filter((f) => !hidden.includes(f.type));
  const layers = useMemo(() => resultLayers(r, hidden), [r, hidden]);
  const unitOf = (type: FixType) => r.fixes.find((f) => f.type === type)!.unit;

  const select = (f: Fix) => {
    selectedFix.value = f.id;
    if (f.at) setFocus({ at: f.at, seq: (focus?.seq ?? 0) + 1 });
  };

  const exportJson = () => {
    const world = r.fixes.map((f) => ({
      ...f,
      at: f.at ? [f.at[0] + r.origin[0], f.at[1] + r.origin[1]] : null,
    }));
    downloadText(
      'correcoes.json',
      JSON.stringify({ origin: r.origin, params: r.params, summary, fixes: world }, null, 2),
      'application/json',
    );
  };

  return (
    <main class="workspace" id="main">
      <aside class="sidebar report" aria-label={t('report.title')}>
        <h1 class="h2">
          {t('report.title')} <InfoButton topic="cleaning" />
        </h1>
        <p class="small muted">{t('report.intro')}</p>
        <section class="card">
          <h2 class="h3">{t('summary.title')}</h2>
          <FabricSummary r={r} />
        </section>
        {dataset.value && <InputFiles ds={dataset.value} />}
        <section class="card">
          <h2 class="h3">{t('report.byType')}</h2>
          <table class="types small">
            <thead>
              <tr>
                <th scope="col">{t('report.show')}</th>
                <th scope="col">{t('report.type')}</th>
                <th scope="col" class="num">
                  n
                </th>
                <th scope="col" class="num">
                  {t('report.total')}
                </th>
              </tr>
            </thead>
            <tbody>
              {types.map((type) => {
                const sev = r.fixes.find((f) => f.type === type)!.severity;
                return (
                  <tr key={type} title={t(`fixdesc.${type}`)}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={t(`fix.${type}`)}
                        checked={!hidden.includes(type)}
                        onChange={() => toggleType(type)}
                      />
                    </td>
                    <td>
                      <span class="dot" style={{ background: SEVERITY_COLOR[sev] }} aria-hidden="true" />{' '}
                      {t(`fix.${type}`)}
                    </td>
                    <td class="num">{fmt(summary[type]!.n, 0)}</td>
                    <td class="num">
                      {unitOf(type) === 'm' || unitOf(type) === 'm2'
                        ? qty(summary[type]!.total, unitOf(type))
                        : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <details class="card">
          <summary>
            <strong>{t('report.params')}</strong>
          </summary>
          <ParamsForm />
        </details>
        <section class="card">
          <h2 class="h3">
            {t('report.entries')} ({fmt(shown.length, 0)})
          </h2>
          <ol class="fixes small">
            {shown.map((f) => (
              <li key={f.id}>
                <button
                  class={`fix-row ${selectedFix.value === f.id ? 'selected' : ''}`}
                  onClick={() => select(f)}
                  disabled={!f.at}
                >
                  <span class="dot" style={{ background: SEVERITY_COLOR[f.severity] }} aria-hidden="true" />
                  <span class="fix-id">{f.id}</span> {fixText(f)}
                </button>
              </li>
            ))}
          </ol>
        </section>
        <div class="row sticky-actions">
          <button class="btn" onClick={exportJson}>
            {t('report.downloadJson')}
          </button>
          <button
            class="btn"
            onClick={() => downloadText('correcoes.csv', fixesToCsv(r.fixes, r.origin), 'text/csv')}
          >
            {t('report.downloadCsv')}
          </button>
          <button
            class="btn primary"
            onClick={() => {
              applyPendingHeights();
              step.value = 'main';
            }}
          >
            {t('report.accept')}
          </button>
        </div>
      </aside>
      <section class="map-col">
        <LayerToggles vis={visibleLayers} swatches />
        <MapView
          layers={layers}
          bbox={bboxOf(r)}
          visible={visibleLayers.value}
          highlight={selectedFix.value}
          focus={focus}
          onPick={(k) => {
            if (k && k.startsWith('F')) selectedFix.value = k;
          }}
        />
      </section>
    </main>
  );
}

export function bboxOf(r: CleanResult) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of r.fabric.geom[0]?.[0] ?? []) {
    minX = Math.min(minX, p[0]);
    minY = Math.min(minY, p[1]);
    maxX = Math.max(maxX, p[0]);
    maxY = Math.max(maxY, p[1]);
  }
  return { minX, minY, maxX, maxY };
}
