// Main screen (Phase 3): fabric indicators, height editing, map with selection, data table.
import type { ComponentType } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { centroid, pointInRing } from '../geom/ring';
import { t } from '../i18n';
import type { CleanResult } from '../model/types';
import { focused, indicators, redo, selectedBuildings, setSelection, undo } from '../store/analysis';
import { hiddenFixTypes, visibleLayersMain } from '../store/app';
import { resultLayers, type MapStyle } from '../views/layers';
import type { Map3DProps } from '../views/Map3D';
import { greyBy, greyMax, mapAgg, mapIndicator, mapViewMode, scale } from '../store/mapStyle';
import { Legend } from './Legend';
import { MapStyleBar } from './MapStyleBar';
import { MapView } from '../views/MapView';
import { LayerToggles } from './Controls';
import { DataTable } from './DataTable';
import { FabricPanel } from './FabricPanel';
import { HeightEditor } from './HeightEditor';
import { bboxOf } from './ReportScreen';

type Tool = 'pan' | 'box' | 'lasso';

/** three.js is loaded only when the 3D view is first shown. */
function Lazy3D(props: Map3DProps) {
  const [C, setC] = useState<ComponentType<Map3DProps> | null>(null);
  useEffect(() => {
    let live = true;
    void import('../views/Map3D').then((m) => live && setC(() => m.Map3D));
    return () => {
      live = false;
    };
  }, []);
  return C ? <C {...props} /> : <div class="map-wrap map3d-loading">{t('map3d.loading')}</div>;
}

export function MainScreen({ r }: { r: CleanResult }) {
  const ind = indicators.value;
  const [tool, setTool] = useState<Tool>('pan');
  const style = useMemo<MapStyle>(
    () => ({ indicator: mapIndicator.value, agg: mapAgg.value, color: scale.value, greyBy: greyBy.value, greyMax: greyMax.value }),
    [mapIndicator.value, mapAgg.value, scale.value, greyBy.value, greyMax.value],
  );
  const layers = useMemo(() => resultLayers(r, hiddenFixTypes.value, ind, style), [r, hiddenFixTypes.value, ind, style]);
  const view = mapViewMode.value;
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
        <MapStyleBar />
        <div class="map-bar">
          <LayerToggles vis={visibleLayersMain} />
          <div class="tools" role="radiogroup" aria-label={t('tools.title')} hidden={view === '3d'}>
            {(['pan', 'box', 'lasso'] as Tool[]).map((k) => (
              <button key={k} role="radio" aria-checked={tool === k} class={`btn small ${tool === k ? 'active' : 'ghost'}`} onClick={() => setTool(k)} title={t(`tools.${k}.help`)}>
                {t(`tools.${k}`)}
              </button>
            ))}
          </div>
        </div>
        <div class={`views ${view}`}>
          {view !== '3d' && <MapView layers={layers} bbox={bbox} visible={visibleLayersMain.value} highlight={highlight} onPick={onPick} tool={tool} onArea={onArea} />}
          {view !== '2d' && ind && <Lazy3D r={r} ind={ind} style={style} visible={visibleLayersMain.value} highlight={highlight} bbox={bbox} onPick={onPick} />}
          <Legend />
        </div>
        {ind && <DataTable r={r} ind={ind} />}
      </section>
    </main>
  );
}
