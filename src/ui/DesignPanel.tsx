// Design tool panel (PROMPT §8): choose an island, set GSI_max / randomiser / L_max / FSI_max,
// generate proposals, switch between them, compare with the existing scenario, export.
import { fmt, t } from '../i18n';
import type { Ind } from '../indicators/compute';
import { proposalToDxf, proposalToGeoJson } from '../io/exportProposal';
import type { CleanResult } from '../model/types';
import { baseIndicators, focused, heightSettings, indicators } from '../store/analysis';
import { busy, scenario } from '../store/app';
import {
  activeProposals,
  deleteProposal,
  designParams,
  exportEpsg,
  generateProposal,
  gsiMinAuto,
  proposals,
  setActive,
  setDesignParams,
  setLotSlicing,
} from '../store/design';
import { downloadText } from './download';
import { SlicingFields, slicingShort } from './SlicingFields';
import { InfoButton } from './Info';

const v = (x: number | null | undefined, d = 3) => (x === null || x === undefined ? '—' : fmt(x, d));
const dv = (a: number | null | undefined, b: number | null | undefined, d = 3) =>
  a === null || a === undefined || b === null || b === undefined
    ? '—'
    : `${b - a >= 0 ? '+' : ''}${fmt(b - a, d)}`;

/** Existing → proposal, with the difference on a second line (fits the sidebar). */
function Cell({ a, b, d }: { a: number | null | undefined; b: number | null | undefined; d: number }) {
  return (
    <td class="num">
      {v(a, d)} → {v(b, d)}
      <br />
      <span class="delta">({dv(a, b, d)})</span>
    </td>
  );
}

function Compare({
  island,
  a,
  b,
  fa,
  fb,
}: {
  island: string;
  a: Ind | undefined;
  b: Ind | undefined;
  fa: Ind;
  fb: Ind;
}) {
  return (
    <table class="types small compare">
      <thead>
        <tr>
          <th />
          <th scope="col" class="num">
            {island}
          </th>
          <th scope="col" class="num">
            {t('entity.fabric')}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">GSI</th>
          <Cell a={a?.GSI} b={b?.GSI} d={3} />
          <Cell a={fa.GSI} b={fb.GSI} d={3} />
        </tr>
        <tr>
          <th scope="row">FSI</th>
          <Cell a={a?.FSI} b={b?.FSI} d={3} />
          <Cell a={fa.FSI} b={fb.FSI} d={3} />
        </tr>
        <tr>
          <th scope="row" title={t('design.fHelp')}>
            F (m²)
          </th>
          <Cell a={a?.F} b={b?.F} d={0} />
          <Cell a={fa.F} b={fb.F} d={0} />
        </tr>
      </tbody>
    </table>
  );
}

export function DesignPanel({ r }: { r: CleanResult }) {
  const p = designParams.value;
  const f = focused.value;
  const islandId = f?.startsWith('I')
    ? f
    : f?.startsWith('L')
      ? (r.lots.find((l) => l.id === f)?.islandId ?? null)
      : null;
  const props = proposals.value.filter((x) => x.islandId === islandId);
  const activeId = islandId ? (activeProposals.value[islandId] ?? null) : null;
  const active = props.find((x) => x.id === activeId) ?? null;
  const base = baseIndicators.value;
  const cur = indicators.value;
  const nLots = islandId ? r.lots.filter((l) => l.islandId === islandId).length : 0;
  const num = (s: string, d: number) => {
    const x = parseFloat(s.replace(',', '.'));
    return Number.isFinite(x) ? x : d;
  };
  const ftf = heightSettings.value.floorToFloor;
  const lotId = f?.startsWith('L') && r.lots.find((l) => l.id === f)?.islandId === islandId ? f : null;
  const lotOwn = lotId ? (p.lotSlicing[lotId] ?? null) : null;
  const islandLots = new Set(r.lots.filter((l) => l.islandId === islandId).map((l) => l.id));
  const overrides = Object.entries(p.lotSlicing).filter(([id]) => islandLots.has(id));

  return (
    <>
      <section class="card design" aria-labelledby="design-title">
        <h2 class="h3" id="design-title">
          {t('design.title')} <InfoButton topic="design" />
        </h2>
        <label class="param">
          <span>{t('entity.island')}</span>
          <select
            value={islandId ?? ''}
            onChange={(e) => (focused.value = (e.currentTarget as HTMLSelectElement).value || null)}
          >
            <option value="">{t('design.pickIsland')}</option>
            {r.islands.map((i) => (
              <option key={i.id} value={i.id}>
                {i.id} ({r.lots.filter((l) => l.islandId === i.id).length} {t('entity.lots').toLowerCase()})
              </option>
            ))}
          </select>
        </label>
        <label class="param">
          <span>
            GSI_max <strong>{fmt(p.gsiMax, 2)}</strong>
          </span>
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.01}
            value={p.gsiMax}
            onInput={(e) =>
              setDesignParams({ gsiMax: num((e.currentTarget as HTMLInputElement).value, p.gsiMax) })
            }
          />
        </label>
        <label class="inline small">
          <input
            type="checkbox"
            checked={p.randomize}
            onChange={() => setDesignParams({ randomize: !p.randomize })}
          />{' '}
          {t('design.randomize')}
        </label>
        {p.randomize && (
          <div class="indent">
            <label class="param">
              <span>{t('sm.seed')}</span>
              <input
                class="num-in"
                type="number"
                step={1}
                value={p.seed}
                onInput={(e) =>
                  setDesignParams({
                    seed: Math.floor(num((e.currentTarget as HTMLInputElement).value, p.seed)),
                  })
                }
              />
            </label>
            <label class="param" title={t('design.gsiMinHelp')}>
              <span>GSI_min {gsiMinAuto.value && <span class="muted">({t('design.auto')})</span>}</span>
              <input
                class="num-in"
                type="number"
                min={0}
                max={p.gsiMax}
                step={0.01}
                value={p.gsiMin}
                onInput={(e) => {
                  gsiMinAuto.value = false;
                  setDesignParams({
                    gsiMin: Math.min(
                      p.gsiMax,
                      Math.max(0, num((e.currentTarget as HTMLInputElement).value, p.gsiMin)),
                    ),
                  });
                }}
              />
            </label>
            {!gsiMinAuto.value && (
              <button
                class="btn small ghost"
                onClick={() => {
                  gsiMinAuto.value = true;
                  setDesignParams({});
                }}
              >
                {t('design.gsiMinReset')}
              </button>
            )}
            <label class="inline small" title={t('design.reachHelp')}>
              <input
                type="checkbox"
                checked={p.gsiMinReachFsi}
                onChange={() => setDesignParams({ gsiMinReachFsi: !p.gsiMinReachFsi })}
              />{' '}
              {t('design.reach', { v: fmt(p.fsiMax / Math.max(1, p.lMax), 3) })}
            </label>
          </div>
        )}
        <label class="param">
          <span>L_max</span>
          <input
            class="num-in"
            type="number"
            min={1}
            step={1}
            value={p.lMax}
            onInput={(e) =>
              setDesignParams({
                lMax: Math.max(1, Math.floor(num((e.currentTarget as HTMLInputElement).value, p.lMax))),
              })
            }
          />
        </label>
        <label class="param">
          <span>FSI_max</span>
          <input
            class="num-in"
            type="number"
            min={0.05}
            step={0.1}
            value={p.fsiMax}
            onInput={(e) =>
              setDesignParams({
                fsiMax: Math.max(0.01, num((e.currentTarget as HTMLInputElement).value, p.fsiMax)),
              })
            }
          />
        </label>
        <label class="param">
          <span>{t('design.setback')}</span>
          <span class="inline">
            <input
              class="num-in"
              type="number"
              min={0}
              step={0.5}
              value={p.frontSetback}
              onInput={(e) =>
                setDesignParams({
                  frontSetback: Math.max(0, num((e.currentTarget as HTMLInputElement).value, p.frontSetback)),
                })
              }
            />
            <span class="unit">m</span>
          </span>
        </label>
        <fieldset class="slicing-set">
          <legend>
            {t('slicing.title')} <InfoButton topic="design" />
          </legend>
          <p class="small muted">{t('slicing.islandNote')}</p>
          <SlicingFields
            value={p.slicing}
            onChange={(s) => setDesignParams({ slicing: s })}
            idPrefix="sl-island"
          />
          {lotId && islandId && (
            <div class="lot-override">
              <p class="small">
                <strong>{t('slicing.lotTitle', { lot: lotId })}</strong>
              </p>
              <label class="inline small">
                <input
                  type="radio"
                  name="lotsl"
                  checked={!lotOwn}
                  onChange={() => setLotSlicing(lotId, null)}
                />
                {t('slicing.useIsland')}
              </label>
              <label class="inline small">
                <input
                  type="radio"
                  name="lotsl"
                  checked={!!lotOwn}
                  onChange={() => setLotSlicing(lotId, { ...p.slicing })}
                />
                {t('slicing.useOwn')}
              </label>
              {lotOwn && (
                <SlicingFields value={lotOwn} onChange={(s) => setLotSlicing(lotId, s)} idPrefix="sl-lot" />
              )}
            </div>
          )}
          {!lotId && islandId && <p class="small muted">{t('slicing.pickLot')}</p>}
          {overrides.length > 0 && (
            <ul class="overrides small">
              {overrides.map(([id, s]) => (
                <li key={id}>
                  <button class="btn small ghost" onClick={() => (focused.value = id)}>
                    {id}
                  </button>{' '}
                  {slicingShort(s)}
                  <button
                    class="btn small ghost"
                    onClick={() => setLotSlicing(id, null)}
                    aria-label={t('slicing.removeOwn', { lot: id })}
                    title={t('slicing.removeOwn', { lot: id })}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
        <div class="row">
          <button
            class="btn primary"
            disabled={!islandId || !nLots || !!busy.value}
            onClick={() => islandId && generateProposal(islandId)}
          >
            {t('design.generate')}
          </button>
          {active && (
            <button
              class="btn"
              disabled={!!busy.value}
              onClick={() => islandId && generateProposal(islandId, active.id)}
              title={t('design.updateHelp')}
            >
              {t('design.update', { name: active.name })}
            </button>
          )}
        </div>
        {islandId && !nLots && <p class="small muted">{t('design.noLots')}</p>}

        {scenario.value !== 'proposal' && proposals.value.length > 0 && (
          <p class="small muted">{t('design.switchHint')}</p>
        )}
      </section>

      {islandId && props.length > 0 && (
        <section class="card" aria-labelledby="proposals-title">
          <h2 class="h3" id="proposals-title">
            {t('design.proposalsOf', { island: islandId })}
          </h2>
          <ul class="proposal-list small" role="radiogroup" aria-labelledby="proposals-title">
            <li>
              <label class="inline">
                <input
                  type="radio"
                  name="prop"
                  checked={!activeId}
                  onChange={() => setActive(islandId, null)}
                />{' '}
                <strong>{t('header.scenario.existing')}</strong>
              </label>
            </li>
            {props.map((x) => (
              <li key={x.id} class={activeId === x.id ? 'active' : ''}>
                <div class="proposal-head">
                  <label class="inline">
                    <input
                      type="radio"
                      name="prop"
                      checked={activeId === x.id}
                      onChange={() => setActive(islandId, x.id)}
                    />{' '}
                    <strong>{x.name}</strong>
                  </label>
                  <button
                    class="btn small ghost"
                    onClick={() => deleteProposal(x.id)}
                    aria-label={t('design.delete', { name: x.name })}
                    title={t('design.delete', { name: x.name })}
                  >
                    ✕
                  </button>
                </div>
                <div class="muted">
                  GSI_max {fmt(x.params.gsiMax, 2)} · L_max {x.params.lMax} · FSI_max{' '}
                  {fmt(x.params.fsiMax, 2)}
                  {x.params.randomize && ` · ${t('design.randomShort', { seed: x.params.seed })}`}
                  {x.params.frontSetback > 0 &&
                    ` · ${t('design.setbackShort', { m: fmt(x.params.frontSetback, 1) })}`}
                  {` · ${slicingShort(x.params.slicing)}`}
                  {Object.keys(x.params.lotSlicing ?? {}).length > 0 &&
                    ` · ${t('slicing.ownCount', { n: Object.keys(x.params.lotSlicing ?? {}).length })}`}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {active && scenario.value === 'proposal' && base && cur && (
        <section class="card" aria-labelledby="compare-title">
          <h2 class="h3" id="compare-title">
            {t('design.compareTitle', { name: active.name })}
          </h2>
          <Compare
            island={active.islandId}
            a={base.islands.get(active.islandId)}
            b={cur.islands.get(active.islandId)}
            fa={base.fabric}
            fb={cur.fabric}
          />
          <p class="small muted">{t('design.compareNote')}</p>
          <p class="small">
            {t('design.lotsSummary', {
              n: active.buildings.length,
              lim: active.buildings.filter((b) => b.plan.limitedByLmax).length,
            })}
            {active.params.frontSetback > 0 &&
              ` ${t('design.setbackSummary', { n: active.buildings.filter((b) => b.front).length })}`}
          </p>
          {active.buildings.some((b) => !b.ok) && (
            <p class="small warn-text">
              {t('design.approxList', { n: active.buildings.filter((b) => !b.ok).length })}:{' '}
              {active.buildings
                .filter((b) => !b.ok)
                .map((b) => b.lotId)
                .join(', ')}
            </p>
          )}
          {active.buildings.some((b) => b.plan.limitedByLmax) && (
            <p class="small muted">
              {t('design.limitedList')}:{' '}
              {active.buildings
                .filter((b) => b.plan.limitedByLmax)
                .map((b) => `${b.lotId} (FSI ${fmt(b.plan.fsi, 2)})`)
                .join(', ')}
            </p>
          )}
          <div class="row small">
            <button
              class="btn small"
              onClick={() =>
                downloadText(
                  `${active.name.replace(/\W+/g, '_')}.dxf`,
                  proposalToDxf(active, r.origin, ftf),
                  'application/dxf',
                )
              }
            >
              {t('design.exportDxf')}
            </button>
            <button
              class="btn small"
              onClick={() =>
                downloadText(
                  `${active.name.replace(/\W+/g, '_')}.geojson`,
                  proposalToGeoJson(active, r.origin, ftf, exportEpsg.value),
                  'application/geo+json',
                )
              }
            >
              {t('design.exportGeojson')}
            </button>
            <label class="inline">
              EPSG{' '}
              <input
                class="num-in"
                type="number"
                step={1}
                value={exportEpsg.value}
                onInput={(e) =>
                  (exportEpsg.value = Math.floor(num((e.currentTarget as HTMLInputElement).value, 31984)))
                }
              />
            </label>
          </div>
        </section>
      )}
    </>
  );
}
