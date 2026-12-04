// Data table (PROMPT §10): lots / islands / fabric, sortable, CSV export. Selection is two-way: a row
// click selects on the maps, and the map selection highlights (and scrolls to) the matching rows.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fmt, lang, t } from '../i18n';
import { lotLabel } from '../design/params';
import type { Indicators } from '../indicators/compute';
import type { CleanResult } from '../model/types';
import { focused, selectedBuildings, setSelection } from '../store/analysis';
import { clusterColor, clusters } from '../store/clusters';
import { tableHidden } from '../store/mapStyle';
import { downloadText } from './download';
import { InfoButton } from './Info';

type Tab = 'lots' | 'islands' | 'fabric';
type Val = string | number | null;
interface Col {
  key: string;
  label: string;
  digits?: number;
  title?: string;
  /** Cluster column: shown with its colour swatch. */
  cluster?: boolean;
}
interface Row {
  id: string;
  cells: Record<string, Val>;
}

const COLS_COMMON: Col[] = [
  { key: 'A', label: 'A (m²)', digits: 1 },
  { key: 'B', label: 'B (m²)', digits: 1 },
  { key: 'F', label: 'F (m²)', digits: 1 },
  { key: 'GSI', label: 'GSI', digits: 3 },
  { key: 'FSI', label: 'FSI', digits: 3 },
  { key: 'L', label: 'L', digits: 2 },
  { key: 'OSR', label: 'OSR', digits: 3 },
  { key: 'n', label: 'n', digits: 0 },
];

type Clusters = NonNullable<typeof clusters.value>;
const cl = (set: Clusters['lots'] | undefined, id: string | null): number | null => {
  const v = id ? set?.labels.get(id) : undefined;
  return v === undefined ? null : v + 1;
};

function rowsFor(
  tab: Tab,
  r: CleanResult,
  ind: Indicators,
  c: Clusters | null,
): { cols: Col[]; rows: Row[] } {
  if (tab === 'lots') {
    return {
      cols: [
        { key: 'id', label: 'ID' },
        { key: 'island', label: t('entity.island') },
        ...COLS_COMMON,
        {
          key: 'clLot',
          label: t('table.clusterLot'),
          digits: 0,
          cluster: true,
          title: t('table.clusterHelp'),
        },
        {
          key: 'clIsland',
          label: t('table.clusterIsland'),
          digits: 0,
          cluster: true,
          title: t('table.clusterHelp'),
        },
        { key: 'flags', label: t('table.flags') },
      ],
      rows: r.lots.map((l) => {
        const i = ind.lots.get(l.id)!;
        return {
          id: l.id,
          cells: {
            id: l.id,
            island: l.islandId,
            ...i,
            clLot: cl(c?.lots, l.id),
            clIsland: cl(c?.islands, l.islandId),
            flags: l.flags.map((f) => t(`flag.${f}`)).join('; '),
          },
        };
      }),
    };
  }
  if (tab === 'islands') {
    return {
      cols: [
        { key: 'id', label: 'ID' },
        ...COLS_COMMON.slice(0, 1),
        { key: 'lotsArea', label: 'ΣA_lotes (m²)', digits: 1 },
        { key: 'T', label: 'T', digits: 3, title: t('ind.t') },
        ...COLS_COMMON.slice(1),
        { key: 'nLots', label: t('table.nLots'), digits: 0 },
        { key: 'cl', label: t('table.cluster'), digits: 0, cluster: true, title: t('table.clusterHelp') },
      ],
      rows: r.islands.map((s) => {
        const i = ind.islands.get(s.id)!;
        return { id: s.id, cells: { id: s.id, ...i, nLots: s.lotIds.length, cl: cl(c?.islands, s.id) } };
      }),
    };
  }
  const f = ind.fabric;
  return {
    cols: [
      { key: 'id', label: '' },
      ...COLS_COMMON.slice(0, 1),
      { key: 'lI', label: 'Σl_i (m)', digits: 1 },
      { key: 'lE', label: 'Σl_e (m)', digits: 1 },
      { key: 'N', label: 'N (m/m²)', digits: 4 },
      { key: 'Nha', label: 'N (m/ha)', digits: 0 },
      ...COLS_COMMON.slice(1),
      { key: 'nIslands', label: t('entity.islands'), digits: 0 },
      { key: 'nLots', label: t('entity.lots'), digits: 0 },
    ],
    rows: [
      {
        id: 'fabric',
        cells: {
          id: t('entity.fabric'),
          ...f,
          Nha: f.N === null ? null : f.N * 10000,
          nIslands: r.islands.length,
          nLots: r.lots.length,
        },
      },
    ],
  };
}

function toCsv(cols: Col[], rows: Row[]): string {
  const esc = (v: Val) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : v;
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    cols.map((c) => esc(c.key)).join(','),
    ...rows.map((r) => cols.map((c) => esc(r.cells[c.key] ?? null)).join(',')),
  ].join('\n');
}

export function DataTable({ r, ind }: { r: CleanResult; ind: Indicators }) {
  const [tab, setTab] = useState<Tab>('lots');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'id', dir: 1 });
  const scrollRef = useRef<HTMLDivElement>(null);
  const c = clusters.value;
  // labels and warning texts are translated here, so the language is a dependency too
  const language = lang.value;
  const { cols, rows } = useMemo(() => rowsFor(tab, r, ind, c), [tab, r, ind, c, language]);
  const sorted = useMemo(() => {
    const k = sort.key;
    return [...rows].sort((a, b) => {
      const x = a.cells[k];
      const y = b.cells[k];
      if (x === y) return 0;
      if (x === null || x === undefined) return 1; // empty values last
      if (y === null || y === undefined) return -1;
      return (
        (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) *
        sort.dir
      );
    });
  }, [rows, sort]);

  // map → table: rows of the focused lot/island and of the lots/islands of the selected buildings
  const f = focused.value;
  const sel = selectedBuildings.value;
  const where = useMemo(() => new Map(r.buildings.map((b) => [b.id, [b.lotId, b.islandId] as const])), [r]);
  const highlighted = useMemo(() => {
    const lots = new Set<string>();
    const islands = new Set<string>();
    if (f?.startsWith('L')) {
      lots.add(f);
      const isl = r.lots.find((l) => l.id === f)?.islandId;
      if (isl) islands.add(isl);
    } else if (f?.startsWith('I')) islands.add(f);
    for (const id of sel) {
      const w = where.get(id);
      if (w?.[0]) lots.add(w[0]);
      if (w?.[1]) islands.add(w[1]);
    }
    return { lots, islands };
  }, [f, sel, where, r]);
  const hl = tab === 'lots' ? highlighted.lots : tab === 'islands' ? highlighted.islands : new Set<string>();

  // a lot or island picked on the map (or in the Spacemate) brings its tab forward
  useEffect(() => {
    if (f?.startsWith('L')) setTab('lots');
    else if (f?.startsWith('I')) setTab('islands');
  }, [f]);
  // … and the first highlighted row into view
  useEffect(() => {
    scrollRef.current?.querySelector('tr.selected')?.scrollIntoView({ block: 'nearest' });
  }, [f, sel, tab]);

  const pick = (row: Row) => {
    if (tab === 'fabric') return;
    focused.value = row.id;
    const ids =
      tab === 'lots'
        ? r.lots.find((l) => l.id === row.id)!.buildingIds
        : r.islands.find((s) => s.id === row.id)!.buildingIds;
    setSelection(ids);
  };

  const hidden = tableHidden.value;
  const toggle = () => (tableHidden.value = !hidden);

  return (
    <section class={`data-table ${hidden ? 'collapsed' : ''}`} aria-label={t('table.title')}>
      <div class="table-bar">
        {!hidden && (
          <div role="tablist" class="tabs">
            {(['lots', 'islands', 'fabric'] as Tab[]).map((k) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                class={`btn small ${tab === k ? 'active' : 'ghost'}`}
                onClick={() => setTab(k)}
              >
                {t(`table.${k}`)} {k !== 'fabric' && `(${k === 'lots' ? r.lots.length : r.islands.length})`}
              </button>
            ))}
          </div>
        )}
        {hidden && <strong class="small">{t('table.title')}</strong>}
        {!hidden && (
          <span class="table-info small">
            <InfoButton topic="aggregation" /> {tab === 'islands' && <InfoButton topic="t" />}
          </span>
        )}
        {!hidden && (
          <button
            class="btn small"
            onClick={() => downloadText(`${tab}.csv`, toCsv(cols, sorted), 'text/csv')}
          >
            {t('table.exportCsv')}
          </button>
        )}
        <button class="btn small ghost" onClick={toggle} aria-expanded={!hidden}>
          {hidden ? `▴ ${t('table.show')}` : `▾ ${t('table.hide')}`}
        </button>
      </div>
      {!hidden && (
        <div class="table-scroll" role="tabpanel" ref={scrollRef}>
          <table class="grid small">
            <thead>
              <tr>
                {cols.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    title={col.title}
                    aria-sort={
                      sort.key === col.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined
                    }
                    class={col.digits !== undefined ? 'num' : ''}
                  >
                    <button
                      class="sort"
                      onClick={() =>
                        setSort({ key: col.key, dir: sort.key === col.key ? (-sort.dir as 1 | -1) : 1 })
                      }
                    >
                      {col.label}
                      {sort.key === col.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr
                  key={row.id}
                  class={hl.has(row.id) ? 'selected' : ''}
                  aria-selected={hl.has(row.id)}
                  tabIndex={0}
                  onClick={() => pick(row)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(row))}
                >
                  {cols.map((col) => {
                    const val = row.cells[col.key];
                    return (
                      <td
                        key={col.key}
                        class={col.digits !== undefined ? 'num' : ''}
                        title={
                          col.key === 'id' && typeof val === 'string' && val.includes('+') ? val : undefined
                        }
                      >
                        {val === null || val === undefined ? (
                          '—'
                        ) : col.cluster && typeof val === 'number' ? (
                          <>
                            <span
                              class="dot"
                              style={{ background: clusterColor(val - 1) }}
                              aria-hidden="true"
                            />{' '}
                            {val}
                          </>
                        ) : typeof val === 'number' ? (
                          fmt(val, col.digits ?? 2)
                        ) : col.key === 'id' ? (
                          lotLabel(String(val))
                        ) : (
                          val
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
