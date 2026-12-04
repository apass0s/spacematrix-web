// Design tool panel (PROMPT §8): choose an island, set its general settings (GSI_max, FSI_max, L_max,
// front setback, slicing) and, optionally, specific settings for single lots (actual GSI / FSI / L,
// setback, slicing); generate proposals, switch between them (loading their settings), compare, export.
import { fmt, t } from '../i18n';
import type { Ind } from '../indicators/compute';
import { proposalToDxf, proposalToGeoJson } from '../io/exportProposal';
import type { CleanResult } from '../model/types';
import { baseIndicators, focused, heightSettings, indicators } from '../store/analysis';
import { busy, scenario } from '../store/app';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { adjacentLots, connected, designNeighbours } from '../design/adjacency';
import {
  fitLot,
  designLotIds,
  isEdited,
  lotDefaults,
  lotLabel,
  membersOf,
  mergeGroup,
  mergedId,
  lotRanges,
  planIsland,
  withFsi,
  withGsi,
  withLevels,
  type DesignParams,
  type LotSettings,
} from '../design/params';
import {
  activeProposals,
  deleteProposal,
  designParams,
  exportEpsg,
  generateProposal,
  loadProposalParams,
  mergeDesignLots,
  mergePick,
  unmergeDesignLot,
  proposals,
  setActive,
  setDesignParams,
  setLotSettings,
} from '../store/design';
import { downloadText } from './download';
import { SlicingFields, slicingShort } from './SlicingFields';
import { InfoButton } from './Info';
import { NumberField } from './NumberField';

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

/** Slider with its value shown beside the label. */
function Slider({
  label,
  value,
  shown,
  min,
  max,
  step,
  onInput,
}: {
  label: string;
  value: number;
  shown: string;
  min: number;
  max: number;
  step: number;
  onInput: (v: number) => void;
}) {
  return (
    <label class="param">
      <span>
        {label} <strong>{shown}</strong>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onInput={(e) => {
          const x = parseFloat((e.currentTarget as HTMLInputElement).value);
          if (Number.isFinite(x)) onInput(x);
        }}
      />
    </label>
  );
}

function SetbackField({
  value,
  onChange,
  id,
  min = 0,
}: {
  value: number;
  onChange: (v: number) => void;
  id: string;
  min?: number;
}) {
  return (
    <label class="param" for={id}>
      <span>{t('design.setback')}</span>
      <span class="inline">
        <NumberField
          id={id}
          class="num-in"
          min={min}
          step={0.5}
          value={value}
          onChange={(v) => v !== null && onChange(v)}
        />
        <span class="unit">m</span>
      </span>
    </label>
  );
}

const lotShort = (s: LotSettings) =>
  t('design.lotShort', { g: fmt(s.gsi, 2), l: s.L, f: fmt(s.gsi * s.L, 2) });

/** Specific settings of the selected lot (nested under the island settings). */
/** Pick lots on the map (click, rectangle, lasso) and merge them in one go. */
function MergePick({ p, adj }: { p: DesignParams; adj: Map<string, Set<string>> }) {
  const pick = mergePick.value;
  if (pick === null)
    return (
      <div class="row">
        <button class="btn small" onClick={() => (mergePick.value = [])}>
          {t('design.pickStart')}
        </button>
      </div>
    );
  const group = mergeGroup(p, pick);
  const ok = group.length >= 2 && connected(group, adj);
  return (
    <div class="merge-pick" role="group" aria-label={t('design.mergeTitle')}>
      <p class="small">
        <strong>{t('design.mergeTitle')}</strong>
      </p>
      <p class="small muted">{t('design.pickHelp')}</p>
      <p class="small" role="status">
        {pick.length
          ? t('design.pickList', { n: group.length, lots: group.join(', ') })
          : t('design.pickNone')}
      </p>
      {group.length >= 2 && !ok && <p class="small warn-text">{t('design.pickNotConnected')}</p>}
      <div class="row">
        <button
          class="btn small primary"
          disabled={!ok}
          onClick={() => {
            mergeDesignLots(group);
            mergePick.value = null;
            focused.value = mergedId(group);
          }}
        >
          {t('design.pickMerge')}
        </button>
        <button class="btn small ghost" onClick={() => (mergePick.value = null)}>
          {t('design.pickCancel')}
        </button>
      </div>
    </div>
  );
}

/** Merge the selected lot with a neighbour, or undo its merge. */
function MergePanel({ lotId, neighbours }: { lotId: string; neighbours: string[] }) {
  const merged = lotId.includes('+');
  return (
    <div class="merge-set">
      <p class="small">
        <strong>{t('design.mergeTitle')}</strong>
      </p>
      {merged && (
        <p class="small">
          {t('design.mergedOf', { lots: membersOf(lotId).join(', ') })}{' '}
          <button class="btn small ghost" onClick={() => unmergeDesignLot(lotId)}>
            {t('design.unmerge')}
          </button>
        </p>
      )}
      {neighbours.length > 0 ? (
        <div class="row small">
          {neighbours.map((n) => (
            <button
              key={n}
              class="btn small"
              onClick={() => {
                mergeDesignLots([lotId, n]);
                focused.value = mergedId([...membersOf(lotId), ...membersOf(n)]);
              }}
              title={t('design.mergeWith', { lot: n })}
            >
              + {n}
            </button>
          ))}
        </div>
      ) : (
        <p class="small muted">{t('design.noNeighbours')}</p>
      )}
      <p class="small muted">{t('design.mergeNote')}</p>
    </div>
  );
}

function LotPanel({ lotId, p, neighbours }: { lotId: string; p: DesignParams; neighbours: string[] }) {
  const own = p.lots[lotId] ? fitLot(p.lots[lotId], p) : null;
  const range = lotRanges(p);
  const isl = planIsland(p);
  const set = (s: LotSettings) => setLotSettings(lotId, s);
  return (
    <fieldset class="lot-set">
      <legend>{t('design.lotTitle', { lot: lotLabel(lotId) })}</legend>
      <label class="inline small">
        <input
          type="checkbox"
          checked={!!own}
          onChange={() => setLotSettings(lotId, own ? null : lotDefaults(p))}
        />
        {t('design.lotSpecific')}
      </label>
      {!own && (
        <p class="small muted">
          {p.keepOthers && !lotId.includes('+')
            ? t('design.lotKeeps')
            : t('design.lotFollows', { g: fmt(isl.g, 2), l: isl.L, f: fmt(isl.fsi, 2) })}
        </p>
      )}
      {own && (
        <div class="lot-fields">
          <p class="small muted">{t('design.lotNote')}</p>
          <Slider
            label="GSI"
            value={own.gsi}
            shown={fmt(own.gsi, 2)}
            min={range.gsi[0]}
            max={range.gsi[1]}
            step={0.01}
            onInput={(v) => set(withGsi(own, v, p))}
          />
          <Slider
            label="FSI"
            value={own.gsi * own.L}
            shown={fmt(own.gsi * own.L, 2)}
            min={range.fsi[0]}
            max={range.fsi[1]}
            step={0.01}
            onInput={(v) => set(withFsi(own, v, p))}
          />
          <Slider
            label={t('design.levels')}
            value={own.L}
            shown={String(own.L)}
            min={range.L[0]}
            max={range.L[1]}
            step={1}
            onInput={(v) => set(withLevels(own, v, p))}
          />
          <SetbackField
            id="lot-setback"
            min={p.frontSetback}
            value={own.frontSetback}
            onChange={(v) => set({ ...own, frontSetback: v })}
          />
          <SlicingFields
            value={own.slicing}
            onChange={(sl) => set({ ...own, slicing: sl })}
            idPrefix="sl-lot"
          />
          <p class="small muted">
            {t('design.lotIsland', { g: fmt(p.gsiMax, 2), f: fmt(p.fsiMax, 2), l: p.lMax })}
          </p>
        </div>
      )}
      <MergePanel lotId={lotId} neighbours={neighbours} />
    </fieldset>
  );
}

export function DesignPanel({ r }: { r: CleanResult }) {
  const p = designParams.value;
  const f = focused.value;
  const pickIsland = mergePick.value?.length
    ? (r.lots.find((l) => l.id === mergePick.value![0])?.islandId ?? null)
    : null;
  const islandId = pickIsland
    ? pickIsland
    : f?.startsWith('I')
      ? f
      : f?.startsWith('L')
        ? (r.lots.find((l) => l.id === membersOf(f)[0])?.islandId ?? null)
        : null;
  const props = proposals.value.filter((x) => x.islandId === islandId);
  const activeId = islandId ? (activeProposals.value[islandId] ?? null) : null;
  const active = props.find((x) => x.id === activeId) ?? null;
  const base = baseIndicators.value;
  const cur = indicators.value;
  const islandLotIds = islandId ? r.lots.filter((l) => l.islandId === islandId).map((l) => l.id) : [];
  const nLots = islandLotIds.length;
  const ftf = heightSettings.value.floorToFloor;
  // the island's lots as the design sees them: merged groups in place of their members
  const designIds = designLotIds(islandLotIds, p.merges);
  const toDesignId = (id: string) => designIds.find((d) => membersOf(d).includes(id)) ?? id;
  const lotId =
    f?.startsWith('L') && islandLotIds.includes(membersOf(f)[0]!) ? toDesignId(membersOf(f)[0]!) : null;
  const specific = designIds.filter((id) => p.lots[id]);
  const adj = useMemo(() => adjacentLots(r.lots.filter((l) => l.islandId === islandId)), [r, islandId]);

  // the panel shows the settings of the island's active proposal when the island is picked
  const loaded = useRef<string | null>(null);
  useEffect(() => {
    if (!islandId || loaded.current === islandId) return;
    loaded.current = islandId;
    if (active) loadProposalParams(active, islandLotIds);
  }, [islandId]);

  const pick = (x: (typeof props)[number] | null) => {
    if (!islandId) return;
    setActive(islandId, x?.id ?? null);
    if (x) loadProposalParams(x, islandLotIds);
  };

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
        <fieldset class="island-set">
          <legend>{t('design.islandSettings')}</legend>
          <p class="small muted">{t('design.islandNote')}</p>
          <Slider
            label="GSI_max"
            value={p.gsiMax}
            shown={fmt(p.gsiMax, 2)}
            min={0.05}
            max={1}
            step={0.01}
            onInput={(v) => setDesignParams({ gsiMax: v })}
          />
          <label class="param">
            <span>FSI_max</span>
            <NumberField
              class="num-in"
              min={0.01}
              step={0.1}
              value={p.fsiMax}
              onChange={(v) => v !== null && setDesignParams({ fsiMax: v })}
            />
          </label>
          <label class="param">
            <span>L_max</span>
            <NumberField
              class="num-in"
              min={1}
              step={1}
              integer
              value={p.lMax}
              onChange={(v) => v !== null && setDesignParams({ lMax: v })}
            />
          </label>
          <SetbackField
            id="island-setback"
            value={p.frontSetback}
            onChange={(v) => setDesignParams({ frontSetback: v })}
          />
          <div class="slicing-set">
            <p class="small">
              <strong>{t('slicing.title')}</strong>
            </p>
            <SlicingFields
              value={p.slicing}
              onChange={(s) => setDesignParams({ slicing: s })}
              idPrefix="sl-island"
            />
            <p class="small muted">{t('slicing.note')}</p>
          </div>

          {lotId && <LotPanel lotId={lotId} p={p} neighbours={designNeighbours(lotId, adj, toDesignId)} />}
          {!lotId && islandId && mergePick.value === null && <p class="small muted">{t('design.pickLot')}</p>}
          {islandId && <MergePick p={p} adj={adj} />}
          {specific.length > 0 && (
            <div class="overrides">
              <p class="small">
                <strong>{t('design.lotsSpecific')}</strong>
              </p>
              <ul class="small">
                {specific.map((id) => (
                  <li key={id} class={id === lotId ? 'current' : ''}>
                    <button class="btn small ghost" onClick={() => (focused.value = id)}>
                      {lotLabel(id)}
                    </button>{' '}
                    {lotShort(fitLot(p.lots[id]!, p))}
                    <button
                      class="btn small ghost"
                      onClick={() => setLotSettings(id, null)}
                      aria-label={t('design.removeLot', { lot: id })}
                      title={t('design.removeLot', { lot: id })}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </fieldset>
        <fieldset class="mode small keep-others">
          <legend>{t('design.othersTitle')}</legend>
          <label class="inline">
            <input
              type="radio"
              name="keep-others"
              checked={!p.keepOthers}
              onChange={() => setDesignParams({ keepOthers: false })}
            />
            {t('design.othersIsland')}
          </label>
          <label class="inline">
            <input
              type="radio"
              name="keep-others"
              checked={p.keepOthers}
              onChange={() => setDesignParams({ keepOthers: true })}
            />
            {t('design.othersExisting')}
          </label>
          {p.keepOthers && islandId && (
            <p class={designIds.some((id) => isEdited(p, id)) ? 'muted' : 'warn-text'}>
              {designIds.some((id) => isEdited(p, id))
                ? t('design.othersEdited', { lots: designIds.filter((id) => isEdited(p, id)).join(', ') })
                : t('design.othersNone')}
            </p>
          )}
        </fieldset>
        <div class="row">
          <button
            class="btn primary"
            disabled={!islandId || !nLots || !!busy.value}
            onClick={() => islandId && generateProposal(islandId, islandLotIds)}
          >
            {t('design.generate')}
          </button>
          {active && (
            <button
              class="btn"
              disabled={!!busy.value}
              onClick={() => islandId && generateProposal(islandId, islandLotIds, active.id)}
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
                <input type="radio" name="prop" checked={!activeId} onChange={() => pick(null)} />{' '}
                <strong>{t('header.scenario.existing')}</strong>
              </label>
            </li>
            {props.map((x) => (
              <li key={x.id} class={activeId === x.id ? 'active' : ''}>
                <div class="proposal-head">
                  <label class="inline">
                    <input type="radio" name="prop" checked={activeId === x.id} onChange={() => pick(x)} />{' '}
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
                  {x.params.frontSetback > 0 &&
                    ` · ${t('design.setbackShort', { m: fmt(x.params.frontSetback, 1) })}`}
                  {` · ${slicingShort(x.params.slicing)}`}
                  {Object.keys(x.params.lots).length > 0 &&
                    ` · ${t('design.specificCount', { n: Object.keys(x.params.lots).length })}`}
                  {x.params.keepOthers && ` · ${t('design.othersShort')}`}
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
            {active.buildings.some((b) => b.front) &&
              ` ${t('design.setbackSummary', { n: active.buildings.filter((b) => b.front).length })}`}
            {Object.keys(active.params.lots).length > 0 &&
              ` ${t('design.specificSummary', { n: Object.keys(active.params.lots).length })}`}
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
              <NumberField
                class="num-in"
                min={1}
                step={1}
                integer
                value={exportEpsg.value}
                onChange={(v) => v !== null && (exportEpsg.value = v)}
              />
            </label>
          </div>
        </section>
      )}
    </>
  );
}
