// Main screen (Phase 3): fabric indicators, height editing, map with selection, data table.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { centroid, pointInRing } from '../geom/ring';
import { t } from '../i18n';
import type { CleanResult } from '../model/types';
import { focused, indicators, redo, selectedBuildings, setSelection, undo } from '../store/analysis';
import { hiddenFixTypes, visibleLayersMain } from '../store/app';
import { resultLayers } from '../views/layers';
import { MapView } from '../views/MapView';
import { LayerToggles } from './Controls';
import { DataTable } from './DataTable';
import { FabricPanel } from './FabricPanel';
import { HeightEditor } from './HeightEditor';
import { bboxOf } from './ReportScreen';

type Tool = 'pan' | 'box' | 'lasso';

export function MainScreen({ r }: { r: CleanResult }) {
  const ind = indicators.value;
  const [tool, setTool] = useState<Tool>('pan');
  const layers = useMemo(() => resultLayers(r, hiddenFixTypes.value, ind), [r, hiddenFixTypes.value, ind]);
  const bbox = useMemo(() => bboxOf(r), [r]);
  const centroids = useMemo(() => r.buildings.map((b) => [b.id, centroid(b.geom)] as const), [r]);
  const highlight = useMemo(() => [...selectedBuildings.value, ...(focused.value ? [focused.value] : [])], [selectedBuildings.value, focused.value]);

  // Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) for heights, except while typing in a field
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select')) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        undo();
        e.preventDefault();
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        redo();
        e.preventDefault();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const onPick = (key: string | null, add: boolean) => {
    if (!key) {
      if (!add) {
        setSelection([]);
        focused.value = null;
      }
      return;
    }
    if (key.startsWith('B')) setSelection([key], add ? 'toggle' : 'replace');
    else if (key.startsWith('L') || key.startsWith('I')) {
      focused.value = key;
      if (!add) setSelection([]);
    }
  };

  const onArea = (poly: [number, number][], add: boolean) => {
    const ids = centroids.filter(([, c]) => pointInRing(c[0], c[1], poly)).map(([id]) => id);
    setSelection(ids, add ? 'add' : 'replace');
  };

  return (
    <main class="workspace main" id="main">
      <aside class="sidebar" aria-label={t('ind.fabricTitle')}>
        {ind && <FabricPanel f={ind.fabric} />}
        <HeightEditor r={r} />
      </aside>
      <section class="map-col">
        <div class="map-bar">
          <LayerToggles vis={visibleLayersMain} />
          <div class="tools" role="radiogroup" aria-label={t('tools.title')}>
            {(['pan', 'box', 'lasso'] as Tool[]).map((k) => (
              <button key={k} role="radio" aria-checked={tool === k} class={`btn small ${tool === k ? 'active' : 'ghost'}`} onClick={() => setTool(k)} title={t(`tools.${k}.help`)}>
                {t(`tools.${k}`)}
              </button>
            ))}
          </div>
        </div>
        <MapView layers={layers} bbox={bbox} visible={visibleLayersMain.value} highlight={highlight} onPick={onPick} tool={tool} onArea={onArea} />
        {ind && <DataTable r={r} ind={ind} />}
      </section>
    </main>
  );
}
