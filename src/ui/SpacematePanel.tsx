// Spacemate panel: diagram, display options, exports, and k-means clustering controls.
import { useMemo, useRef, useState } from 'preact/hooks';
import { fmt, t } from '../i18n';
import type { CleanResult } from '../model/types';
import {
  activeList,
  baseIndicators,
  focused,
  indicators,
  selectedBuildings,
  setSelection,
} from '../store/analysis';
import {
  clusterColor,
  clusters,
  clusterSettings,
  suggestFor,
  type ClusterRow,
  type ClusterSettings,
} from '../store/clusters';
import { mapColorMode } from '../store/mapStyle';
import { niceMax, Spacemate, type SmPoint } from '../views/Spacemate';
import { downloadBlob, downloadText } from './download';
import { InfoButton } from './Info';

// Okabe–Ito hues far apart: orange (lots), blue (islands), vermillion (fabric)
const TYPE_COLOR = { lot: '#E69F00', island: '#0072B2', fabric: '#D55E00' };
/** In cluster mode vermillion is a cluster colour, so the fabric ▲ is black. */
const FABRIC_IN_CLUSTER_MODE = '#111111';

function SuggestChart({
  rows,
  best,
  onUse,
}: {
  rows: { k: number; silhouette: number; inertia: number }[];
  best: number;
  onUse: (k: number) => void;
}) {
  const W = 260;
  const H = 90;
  const maxI = Math.max(...rows.map((r) => r.inertia), 1e-9);
  const x = (i: number) => 24 + (i / Math.max(1, rows.length - 1)) * (W - 40);
  const ys = (s: number) => H - 16 - Math.max(0, s) * (H - 28);
  const yi = (v: number) => H - 16 - (v / maxI) * (H - 28);
  return (
    <div class="suggest">
      <svg
        width={W}
        height={H}
        role="img"
        aria-label={t('sm.suggestChart')}
        font-size="10"
        font-family="system-ui, sans-serif"
      >
        <polyline
          points={rows.map((r, i) => `${x(i)},${yi(r.inertia)}`).join(' ')}
          fill="none"
          stroke="#c7a27a"
          stroke-width={1.5}
        />
        <polyline
          points={rows.map((r, i) => `${x(i)},${ys(r.silhouette)}`).join(' ')}
          fill="none"
          stroke="#1f6fb2"
          stroke-width={2}
        />
        {rows.map((r, i) => (
          <g key={r.k}>
            <circle
              cx={x(i)}
              cy={ys(r.silhouette)}
              r={r.k === best ? 5 : 3}
              fill={r.k === best ? '#1f6fb2' : '#fff'}
              stroke="#1f6fb2"
            />
            <text x={x(i)} y={H - 3} text-anchor="middle">
              {r.k}
            </text>
          </g>
        ))}
      </svg>
      <p class="small">
        <span style={{ color: '#1f6fb2' }}>●</span> {t('sm.silhouette')}{' '}
        <span style={{ color: '#c7a27a' }}>━</span> {t('sm.inertia')} —{' '}
        {t('sm.best', { k: best, s: fmt(rows.find((r) => r.k === best)?.silhouette ?? 0, 2) })}{' '}
        <button class="btn small" onClick={() => onUse(best)}>
          {t('sm.useK', { k: best })}
        </button>
      </p>
    </div>
  );
}

function ClusterTable({ rows, excluded }: { rows: ClusterRow[]; excluded: number }) {
  const v = (x: number | null, d: number) => (x === null || !Number.isFinite(x) ? '—' : fmt(x, d));
  return (
    <table class="types small">
      <thead>
        <tr>
          <th scope="col">{t('sm.clusterCol')}</th>
          <th scope="col" class="num">
            n
          </th>
          <th scope="col" class="num" title={t('sm.centroid')}>
            c(GSI, FSI)
          </th>
          <th scope="col" class="num">
            GSI
          </th>
          <th scope="col" class="num">
            FSI
          </th>
          <th scope="col" class="num">
            L
          </th>
          <th scope="col" class="num">
            OSR
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <td>
              <span class="dot" style={{ background: clusterColor(r.label) }} /> {r.label + 1}
            </td>
            <td class="num">{r.n}</td>
            <td class="num">
              {v(r.centroid.GSI, 2)}; {v(r.centroid.FSI, 2)}
            </td>
            <td class="num">{v(r.mean.GSI, 3)}</td>
            <td class="num">{v(r.mean.FSI, 3)}</td>
            <td class="num">{v(r.mean.L, 2)}</td>
            <td class="num">{v(r.mean.OSR, 3)}</td>
          </tr>
        ))}
        {excluded > 0 && (
          <tr>
            <td colSpan={7} class="muted">
              {t('sm.excluded', { n: excluded })}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** Cluster summary as CSV: one row per cluster and population. Membership is in the data table CSV. */
function clustersCsv(cl: NonNullable<typeof clusters.value>): string {
  const n = (x: number | null) =>
    x === null || !Number.isFinite(x) ? '' : String(Math.round(x * 1e6) / 1e6);
  const s = clusterSettings.value;
  const head =
    'population,cluster,n,centroid_gsi,centroid_fsi,mean_gsi,mean_fsi,mean_l,mean_osr,k,seed,normalisation,space';
  const space = ['GSI', 'FSI', ...(s.useL ? ['L'] : []), ...(s.useOSR ? ['OSR'] : [])].join('+');
  const rows = (pop: string, set: (typeof cl)['lots']) =>
    set.rows.map((r) =>
      [
        pop,
        r.label + 1,
        r.n,
        n(r.centroid.GSI),
        n(r.centroid.FSI),
        n(r.mean.GSI),
        n(r.mean.FSI),
        n(r.mean.L),
        n(r.mean.OSR),
        set.rows.length,
        s.seed,
        s.norm,
        space,
      ].join(','),
    );
  return [
    head,
    ...(cl.together
      ? rows('lots+islands', cl.lots)
      : [...rows('lots', cl.lots), ...rows('islands', cl.islands)]),
  ].join('\n');
}

export function SpacematePanel({ r }: { r: CleanResult }) {
  const ind = indicators.value;
  const cl = clusters.value;
  const s = clusterSettings.value;
  const [showLots, setShowLots] = useState(true);
  const [showIslands, setShowIslands] = useState(true);
  const [isolines, setIsolines] = useState(false);
  const [colorBy, setColorBy] = useState<'cluster' | 'type'>('cluster');
  const [userYMax, setUserYMax] = useState<number | null>(null);
  const [suggest, setSuggest] = useState<Record<string, ReturnType<typeof suggestFor>>>({});
  const svgRef = useRef<SVGSVGElement | null>(null);
  const set = (p: Partial<ClusterSettings>) => (clusterSettings.value = { ...clusterSettings.value, ...p });

  const points = useMemo<SmPoint[]>(() => {
    if (!ind) return [];
    const out: SmPoint[] = [];
    const add = (
      kind: 'lot' | 'island',
      id: string,
      i: { GSI: number | null; FSI: number | null; L: number | null; OSR: number | null },
    ) => {
      if (i.GSI === null || i.FSI === null) return;
      const c = (kind === 'lot' ? cl?.lots : cl?.islands)?.labels.get(id);
      out.push({
        id,
        kind,
        GSI: i.GSI,
        FSI: i.FSI,
        L: i.L,
        OSR: i.OSR,
        cluster: c,
        color: colorBy === 'cluster' ? clusterColor(c) : TYPE_COLOR[kind],
      });
    };
    if (showLots) for (const [id, i] of ind.lots) add('lot', id, i);
    if (showIslands) for (const [id, i] of ind.islands) add('island', id, i);
    const f = ind.fabric;
    if (f.GSI !== null && f.FSI !== null)
      out.push({
        id: 'fabric',
        kind: 'fabric',
        GSI: f.GSI,
        FSI: f.FSI,
        L: f.L,
        OSR: f.OSR,
        color: colorBy === 'type' ? TYPE_COLOR.fabric : FABRIC_IN_CLUSTER_MODE,
      });
    return out;
  }, [ind, cl, showLots, showIslands, colorBy]);

  // proposal comparison: existing values of the affected lots/islands and of the fabric as ghosts
  const { ghosts, arrows } = useMemo(() => {
    const act = activeList.value;
    const b = baseIndicators.value;
    if (!act.length || !b || !ind)
      return { ghosts: [] as SmPoint[], arrows: [] as { from: [number, number]; to: [number, number] }[] };
    const isl = new Set(act.map((p) => p.islandId));
    const g: SmPoint[] = [];
    const ar: { from: [number, number]; to: [number, number] }[] = [];
    const push = (
      kind: 'lot' | 'island' | 'fabric',
      id: string,
      i: { GSI: number | null; FSI: number | null; L: number | null; OSR: number | null } | undefined,
    ) => {
      if (!i || i.GSI === null || i.FSI === null) return;
      g.push({
        id,
        kind,
        GSI: i.GSI,
        FSI: i.FSI,
        L: i.L,
        OSR: i.OSR,
        color: kind === 'fabric' ? '#111111' : TYPE_COLOR[kind],
      });
    };
    if (showLots)
      for (const l of r.lots) if (l.islandId && isl.has(l.islandId)) push('lot', l.id, b.lots.get(l.id));
    for (const id of isl) {
      push('island', id, b.islands.get(id));
      const from = b.islands.get(id);
      const to = ind.islands.get(id);
      if (from?.GSI != null && from.FSI != null && to?.GSI != null && to.FSI != null)
        ar.push({ from: [from.GSI, from.FSI], to: [to.GSI, to.FSI] });
    }
    push('fabric', 'fabric', b.fabric);
    if (b.fabric.GSI != null && b.fabric.FSI != null && ind.fabric.GSI != null && ind.fabric.FSI != null)
      ar.push({ from: [b.fabric.GSI, b.fabric.FSI], to: [ind.fabric.GSI, ind.fabric.FSI] });
    return { ghosts: g, arrows: ar };
  }, [activeList.value, baseIndicators.value, ind, r, showLots]);

  const observedMax = useMemo(
    () => Math.max(0.1, ...points.map((p) => p.FSI), ...ghosts.map((p) => p.FSI)),
    [points, ghosts],
  );
  const yMax = userYMax ?? niceMax(observedMax * 1.05);

  // active chain: focused lot/island, or the lot of the selected buildings when they share one
  const active = useMemo(() => {
    const f = focused.value;
    let lot: string | null = null;
    let island: string | null = null;
    if (f?.startsWith('L')) lot = f;
    else if (f?.startsWith('I')) island = f;
    else if (selectedBuildings.value.length) {
      const lots = new Set(
        selectedBuildings.value.map((id) => r.buildings.find((b) => b.id === id)?.lotId ?? null),
      );
      if (lots.size === 1) lot = [...lots][0] ?? null;
    }
    if (lot) island = r.lots.find((l) => l.id === lot)?.islandId ?? null;
    return lot || island ? { lot, island } : null;
  }, [focused.value, selectedBuildings.value, r]);

  const onPick = (p: SmPoint | null) => {
    if (!p || p.kind === 'fabric') {
      focused.value = null;
      setSelection([]);
      return;
    }
    focused.value = p.id;
    setSelection(
      p.kind === 'lot'
        ? (r.lots.find((l) => l.id === p.id)?.buildingIds ?? [])
        : (r.islands.find((i) => i.id === p.id)?.buildingIds ?? []),
    );
  };

  const svgText = () => {
    const el = svgRef.current;
    if (!el) return '';
    const clone = el.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return new XMLSerializer().serializeToString(clone);
  };
  const exportPng = () => {
    const el = svgRef.current;
    if (!el) return;
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svgText()], { type: 'image/svg+xml' }));
    img.onload = () => {
      const scale = 2;
      const c = document.createElement('canvas');
      c.width = el.width.baseVal.value * scale;
      c.height = el.height.baseVal.value * scale;
      const ctx = c.getContext('2d')!;
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      c.toBlob((b) => b && downloadBlob('spacemate.png', b));
    };
    img.src = url;
  };
  const exportCsv = () => {
    const rows = points.map((p) =>
      [
        p.kind,
        p.kind === 'fabric' ? '' : p.id,
        p.GSI,
        p.FSI,
        p.L ?? '',
        p.OSR ?? '',
        p.cluster === undefined ? '' : p.cluster + 1,
      ].join(','),
    );
    downloadText('spacemate.csv', ['type,id,GSI,FSI,L,OSR,cluster', ...rows].join('\n'), 'text/csv');
  };
  const runSuggest = (pop: 'lots' | 'islands' | 'all') => setSuggest({ ...suggest, [pop]: suggestFor(pop) });

  const kSlider = (label: string, key: 'kLots' | 'kIslands' | 'kAll', pop: 'lots' | 'islands' | 'all') => (
    <div class="k-row">
      <label class="inline small">
        {label}: <strong>{s[key]}</strong>
        <input
          type="range"
          min={2}
          max={8}
          step={1}
          value={s[key]}
          onInput={(e) => set({ [key]: parseInt((e.currentTarget as HTMLInputElement).value, 10) })}
          aria-label={`${label} k`}
        />
      </label>
      <button class="btn small" onClick={() => runSuggest(pop)}>
        {t('sm.suggest')}
      </button>
      {suggest[pop] && (
        <SuggestChart rows={suggest[pop]!.rows} best={suggest[pop]!.best} onUse={(k) => set({ [key]: k })} />
      )}
    </div>
  );

  return (
    <section class="sm-panel" aria-label="Spacemate">
      <div class="sm-bar small">
        <strong>Spacemate</strong> <InfoButton topic="spacemate" />
        <label class="inline">
          <input type="checkbox" checked={showLots} onChange={() => setShowLots(!showLots)} />{' '}
          <span style={{ color: colorBy === 'type' ? TYPE_COLOR.lot : undefined }}>●</span> {t('entity.lots')}
        </label>
        <label class="inline">
          <input type="checkbox" checked={showIslands} onChange={() => setShowIslands(!showIslands)} />{' '}
          <span style={{ color: colorBy === 'type' ? TYPE_COLOR.island : undefined }}>■</span>{' '}
          {t('entity.islands')}
        </label>
        <span>
          <span style={{ color: colorBy === 'type' ? TYPE_COLOR.fabric : FABRIC_IN_CLUSTER_MODE }}>▲</span>{' '}
          {t('entity.fabric')}
        </span>
        <label class="inline">
          <input type="checkbox" checked={isolines} onChange={() => setIsolines(!isolines)} />{' '}
          {t('sm.isolines')}
        </label>
        <label class="inline">
          {t('sm.colorBy')}
          <select
            value={colorBy}
            onChange={(e) => setColorBy((e.currentTarget as HTMLSelectElement).value as 'cluster' | 'type')}
          >
            <option value="cluster">{t('sm.byCluster')}</option>
            <option value="type">{t('sm.byType')}</option>
          </select>
        </label>
        <label class="inline">
          FSI max
          <input
            class="num-in"
            type="number"
            min={0.1}
            step={0.5}
            placeholder={fmt(yMax, 1)}
            value={userYMax ?? ''}
            onInput={(e) => setUserYMax(parseFloat((e.currentTarget as HTMLInputElement).value) || null)}
          />
        </label>
      </div>
      <Spacemate
        points={points}
        yMax={yMax}
        isolines={isolines}
        active={active}
        onPick={onPick}
        svgRef={svgRef}
        ghosts={ghosts}
        arrows={arrows}
      />
      {ghosts.length > 0 && <p class="small muted sm-note">{t('sm.ghostNote')}</p>}
      <div class="sm-bar small">
        <button class="btn small" onClick={() => downloadText('spacemate.svg', svgText(), 'image/svg+xml')}>
          SVG
        </button>
        <button class="btn small" onClick={exportPng}>
          PNG
        </button>
        <button class="btn small" onClick={exportCsv}>
          CSV
        </button>
        {active && (
          <span class="muted">{t('sm.chain', { lot: active.lot ?? '—', island: active.island ?? '—' })}</span>
        )}
      </div>
      <details class="card cluster-card">
        <summary>
          <strong>{t('sm.clustering')}</strong> <span class="small muted">{t('sm.clusteringNote')}</span>
        </summary>
        {/* outside <summary>: interactive content must not be nested in it */}
        <p class="small">
          <InfoButton topic="clustering" /> {t('info.clustering.title')}
        </p>
        <div class="row small">
          <label class="inline">
            <input
              type="radio"
              name="pop"
              checked={s.population === 'separate'}
              onChange={() => set({ population: 'separate' })}
            />{' '}
            {t('sm.separate')}
          </label>
          <label class="inline">
            <input
              type="radio"
              name="pop"
              checked={s.population === 'together'}
              onChange={() => set({ population: 'together' })}
            />{' '}
            {t('sm.together')}
          </label>
        </div>
        {s.population === 'separate' ? (
          <>
            {kSlider(t('entity.lots'), 'kLots', 'lots')}
            {kSlider(t('entity.islands'), 'kIslands', 'islands')}
          </>
        ) : (
          kSlider(t('sm.all'), 'kAll', 'all')
        )}
        <div class="row small">
          <label class="inline">
            {t('sm.seed')}{' '}
            <input
              class="num-in"
              type="number"
              step={1}
              value={s.seed}
              onInput={(e) => set({ seed: parseInt((e.currentTarget as HTMLInputElement).value, 10) || 0 })}
            />
          </label>
          <label class="inline">
            {t('sm.restarts')}{' '}
            <input
              class="num-in"
              type="number"
              min={1}
              max={50}
              step={1}
              value={s.restarts}
              onInput={(e) =>
                set({ restarts: Math.max(1, parseInt((e.currentTarget as HTMLInputElement).value, 10) || 1) })
              }
            />
          </label>
          <label class="inline">
            {t('sm.norm')}
            <select
              value={s.norm}
              onChange={(e) =>
                set({ norm: (e.currentTarget as HTMLSelectElement).value as 'zscore' | 'minmax' })
              }
            >
              <option value="zscore">z-score</option>
              <option value="minmax">min–max</option>
            </select>
          </label>
        </div>
        <div class="row small">
          <span>{t('sm.space')}: GSI, FSI</span>
          <label class="inline">
            <input type="checkbox" checked={s.useL} onChange={() => set({ useL: !s.useL })} /> + L
          </label>
          <label class="inline">
            <input type="checkbox" checked={s.useOSR} onChange={() => set({ useOSR: !s.useOSR })} /> + OSR
          </label>
          <label class="inline">
            <input
              type="checkbox"
              checked={mapColorMode.value === 'cluster'}
              onChange={() =>
                (mapColorMode.value = mapColorMode.value === 'cluster' ? 'indicator' : 'cluster')
              }
            />{' '}
            {t('sm.colorMaps')}
          </label>
        </div>
        {cl && (
          <>
            <div class="row small">
              <button
                class="btn small"
                onClick={() => downloadText('clusters.csv', clustersCsv(cl), 'text/csv')}
              >
                {t('sm.exportClusters')}
              </button>
              <span class="muted">{t('sm.exportClustersNote')}</span>
            </div>
            <h4 class="small">{cl.together ? t('sm.all') : t('entity.lots')}</h4>
            <ClusterTable rows={cl.lots.rows} excluded={cl.lots.excluded} />
            {!cl.together && (
              <>
                <h4 class="small">{t('entity.islands')}</h4>
                <ClusterTable rows={cl.islands.rows} excluded={cl.islands.excluded} />
              </>
            )}
          </>
        )}
      </details>
    </section>
  );
}
