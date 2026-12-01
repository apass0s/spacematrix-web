// Data table (PROMPT §10): lots / islands / fabric, sortable, CSV export, click a row to select it.
import { useMemo, useState } from 'preact/hooks';
import { fmt, lang, t } from '../i18n';
import type { Indicators } from '../indicators/compute';
import type { CleanResult } from '../model/types';
import { focused, setSelection } from '../store/analysis';
import { downloadText } from './download';
import { InfoButton } from './Info';

type Tab = 'lots' | 'islands' | 'fabric';
type Val = string | number | null;
interface Col {
  key: string;
  label: string;
  digits?: number;
  title?: string;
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

function rowsFor(tab: Tab, r: CleanResult, ind: Indicators): { cols: Col[]; rows: Row[] } {
  if (tab === 'lots') {
    return {
      cols: [
        { key: 'id', label: 'ID' },
        { key: 'island', label: t('entity.island') },
        ...COLS_COMMON,
        { key: 'flags', label: t('table.flags') },
      ],
      rows: r.lots.map((l) => {
        const i = ind.lots.get(l.id)!;
        return {
          id: l.id,
          cells: { id: l.id, island: l.islandId, ...i, flags: l.flags.map((f) => t(`flag.${f}`)).join('; ') },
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
      ],
      rows: r.islands.map((s) => {
        const i = ind.islands.get(s.id)!;
        return { id: s.id, cells: { id: s.id, ...i, nLots: s.lotIds.length } };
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
  // labels and warning texts are translated here, so the language is a dependency too
  const language = lang.value;
  const { cols, rows } = useMemo(() => rowsFor(tab, r, ind), [tab, r, ind, language]);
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

  const pick = (row: Row) => {
    if (tab === 'fabric') return;
    focused.value = row.id;
    const ids =
      tab === 'lots'
        ? r.lots.find((l) => l.id === row.id)!.buildingIds
        : r.islands.find((s) => s.id === row.id)!.buildingIds;
    setSelection(ids);
  };

  return (
    <section class="data-table" aria-label={t('table.title')}>
      <div class="table-bar">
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
        <span class="table-info small">
          <InfoButton topic="aggregation" /> {tab === 'islands' && <InfoButton topic="t" />}
        </span>
        <button class="btn small" onClick={() => downloadText(`${tab}.csv`, toCsv(cols, sorted), 'text/csv')}>
          {t('table.exportCsv')}
        </button>
      </div>
      <div class="table-scroll" role="tabpanel">
        <table class="grid small">
          <thead>
            <tr>
              {cols.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  title={c.title}
                  aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                  class={c.digits !== undefined ? 'num' : ''}
                >
                  <button
                    class="sort"
                    onClick={() =>
                      setSort({ key: c.key, dir: sort.key === c.key ? (-sort.dir as 1 | -1) : 1 })
                    }
                  >
                    {c.label}
                    {sort.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr
                key={row.id}
                class={focused.value === row.id ? 'selected' : ''}
                tabIndex={0}
                onClick={() => pick(row)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(row))}
              >
                {cols.map((c) => {
                  const val = row.cells[c.key];
                  return (
                    <td key={c.key} class={c.digits !== undefined ? 'num' : ''}>
                      {val === null || val === undefined
                        ? '—'
                        : typeof val === 'number'
                          ? fmt(val, c.digits ?? 2)
                          : val}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
