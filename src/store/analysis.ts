// Analysis state: heights (with undo/redo), height settings, selection, and live indicators.
// Indicators are recomputed from the cleaned result whenever heights or settings change —
// the cleaning itself is never re-run for that (PROMPT §5).
import { computed, signal } from '@preact/signals';
import { HeightHistory } from '../edit/history';
import {
  computeIndicators,
  DEFAULT_HEIGHT_SETTINGS,
  type HeightEntry,
  type Heights,
  type HeightSettings,
} from '../indicators/compute';
import { applyProposals } from '../design/scenario';
import { importHeightsCsv } from '../io/heightsCsv';
import { result, scenario } from './app';
import { activeProposals, proposals } from './design';

function loadSettings(): HeightSettings {
  try {
    const s = localStorage.getItem('smw.heightSettings');
    if (s) return { ...DEFAULT_HEIGHT_SETTINGS, ...JSON.parse(s) };
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_HEIGHT_SETTINGS };
}

export const heightSettings = signal<HeightSettings>(
  typeof window === 'undefined' ? DEFAULT_HEIGHT_SETTINGS : loadSettings(),
);
export function setHeightSettings(s: HeightSettings) {
  heightSettings.value = s;
  try {
    localStorage.setItem('smw.heightSettings', JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/** Input mode of the height editor: metres or number of levels. */
export const inputMode = signal<'height' | 'levels'>('levels');

const history = new HeightHistory();
export const heights = signal<Heights>({});
export const canUndo = signal(false);
export const canRedo = signal(false);
function sync(h: Heights) {
  heights.value = h;
  canUndo.value = history.canUndo;
  canRedo.value = history.canRedo;
}
export const applyHeight = (ids: string[], entry: HeightEntry | undefined) => sync(history.apply(ids, entry));
export const applyMany = (items: [string, HeightEntry | undefined][]) => sync(history.applyMany(items));
export const undo = () => sync(history.undo());
export const redo = () => sync(history.redo());
export function resetHeights(h: Heights = {}) {
  history.reset(h);
  sync(history.heights);
}

/** Heights file of the example data, applied when the corrections are accepted (building ids are final then). */
export const pendingHeights = signal<string | null>(null);
export function applyPendingHeights() {
  if (pendingHeights.value && result.value)
    applyMany(importHeightsCsv(pendingHeights.value, result.value).items);
  pendingHeights.value = null;
}

/** Selected buildings (height editing). */
export const selectedBuildings = signal<string[]>([]);
/** Lot or island focused from the map or the table. */
export const focused = signal<string | null>(null);

export function setSelection(ids: string[], mode: 'replace' | 'add' | 'toggle' = 'replace') {
  const cur = new Set(selectedBuildings.value);
  if (mode === 'replace') {
    selectedBuildings.value = [...new Set(ids)];
    return;
  }
  for (const id of ids) {
    if (mode === 'toggle' && cur.has(id)) cur.delete(id);
    else cur.add(id);
  }
  selectedBuildings.value = [...cur];
}

/** Existing scenario indicators (also the "ghost" reference in the proposal scenario). */
export const baseIndicators = computed(() =>
  result.value ? computeIndicators(result.value, heights.value, heightSettings.value) : null,
);

/** Active proposals, if the proposal scenario is on. */
export const activeList = computed(() => {
  if (scenario.value !== 'proposal') return [];
  const a = activeProposals.value;
  return proposals.value.filter((p) => a[p.islandId] === p.id);
});

/** Result shown: existing, or with the active proposals replacing their islands' buildings. */
const merged = computed(() =>
  result.value ? applyProposals(result.value, activeList.value, heightSettings.value) : null,
);
export const viewResult = computed(() => merged.value?.result ?? null);

export const indicators = computed(() => {
  const m = merged.value;
  if (!m) return null;
  if (!activeList.value.length) return baseIndicators.value;
  return computeIndicators(m.result, heights.value, heightSettings.value, m.overrides);
});
