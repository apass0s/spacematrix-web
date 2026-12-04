// Main screen (Phase 3): fabric indicators, height editing, map with selection, data table.
import type { ComponentType } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { centroid, pointInRing } from '../geom/ring';
import { t } from '../i18n';
import type { CleanResult } from '../model/types';
import {
  focused,
  indicators,
  redo,
  selectedBuildings,
  setSelection,
  undo,
  viewResult,
} from '../store/analysis';
import { scenario } from '../store/app';
import { mergePick, toggleMergePick } from '../store/design';
import { DesignPanel } from './DesignPanel';
import { hiddenFixTypes, visibleLayersMain } from '../store/app';
import { resultLayers, type MapStyle } from '../views/layers';
import type { Map3DProps } from '../views/Map3D';
import { clusterColor, clusters } from '../store/clusters';
import {
  greyBy,
  greyMax,
  mapAgg,
  mapColorMode,
  mapIndicator,
  mapViewMode,
  scale,
  spacemateBeside,
} from '../store/mapStyle';
import { SpacematePanel } from './SpacematePanel';
import { Legend, legendSpec } from './Legend';
import { exportViewPng } from './exportImage';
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

export function MainScreen({ r: base }: { r: CleanResult }) {
  // r = what is shown: existing, or with the active proposals (PROMPT §8)
  const r = viewResult.value ?? base;
  const ind = indicators.value;
  const [tool, setTool] = useState<Tool>('pan');
  const cl = clusters.value;
  const style = useMemo<MapStyle>(() => {
    const k = mapIndicator.value;
    const sc = scale.value;
    const mode = mapColorMode.value;
    const fillFor = (kind: 'lot' | 'island', id: string) => {
      if (mode === 'cluster') return clusterColor((kind === 'lot' ? cl?.lots : cl?.islands)?.labels.get(id));
      const i = kind === 'lot' ? ind?.lots.get(id) : ind?.islands.get(id);
      return sc(i?.[k] ?? null);
    };
    return { indicator: k, agg: mapAgg.value, mode, fillFor, greyBy: greyBy.value, greyMax: greyMax.value };
  }, [
    mapIndicator.value,
    mapAgg.value,
    scale.value,
    mapColorMode.value,
    cl,
    ind,
    greyBy.value,
    greyMax.value,
  ]);
  const layers = useMemo(
    () => resultLayers(r, hiddenFixTypes.value, ind, style),
    [r, hiddenFixTypes.value, ind, style],
  );
  const view = mapViewMode.value;
  const bbox = useMemo(() => bboxOf(r), [r]);
  const centroids = useMemo(() => r.buildings.map((b) => [b.id, centroid(b.geom)] as const), [r]);
  // picking lots on the map to merge them (proposal scenario)
  const picking = scenario.value === 'proposal' && mergePick.value !== null;
  const islandOf = (id: string) => base.lots.find((l) => l.id === id)?.islandId ?? null;
  const lotCentroids = useMemo(() => base.lots.map((l) => [l.id, centroid(l.geom)] as const), [base]);
  const highlight = useMemo(() => {
    if (picking) {
      // the map may show merged lots ("L003+L005"): highlight those holding a picked lot
      const set = new Set(mergePick.value);
      return r.lots.filter((l) => l.id.split('+').some((m) => set.has(m))).map((l) => l.id);
    }
    return [...selectedBuildings.value, ...(focused.value ? [focused.value] : [])];
  }, [selectedBuildings.value, focused.value, picking, mergePick.value, r]);
  const pickLots = (lotIds: string[], add: boolean) => {
    toggleMergePick(lotIds, islandOf, add);
    focused.value = null; // the design panel follows the island of the pick
  };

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
    if (picking) {
      // a lot, or the lot of a building, joins or leaves the pick
      const lotId = key?.startsWith('L')
        ? key
        : key?.startsWith('B')
          ? r.buildings.find((b) => b.id === key)?.lotId
          : null;
      if (lotId) pickLots(lotId.split('+'), false);
      return;
    }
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
    if (picking) {
      const ids = lotCentroids.filter(([, c]) => pointInRing(c[0], c[1], poly)).map(([id]) => id);
      if (ids.length) pickLots(ids, true);
      return;
    }
    const ids = centroids.filter(([, c]) => pointInRing(c[0], c[1], poly)).map(([id]) => id);
    setSelection(ids, add ? 'add' : 'replace');
  };

  return (
    <main class="workspace main" id="main">
      <aside class="sidebar" aria-label={t('ind.fabricTitle')}>
        {ind && <FabricPanel f={ind.fabric} />}
        {scenario.value === 'proposal' && <DesignPanel r={base} />}
        {scenario.value === 'proposal' ? (
          <details class="collapsible">
            <summary>{t('heights.title')}</summary>
            <HeightEditor r={base} />
          </details>
        ) : (
          <HeightEditor r={base} />
        )}
      </aside>
      <section class="map-col">
        <MapStyleBar />
        <div class="map-bar">
          <LayerToggles vis={visibleLayersMain} />
          <div class="tools" role="radiogroup" aria-label={t('tools.title')} hidden={view === '3d'}>
            {(['pan', 'box', 'lasso'] as Tool[]).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={tool === k}
                class={`btn small ${tool === k ? 'active' : 'ghost'}`}
                onClick={() => setTool(k)}
                title={t(`tools.${k}.help`)}
              >
                {t(`tools.${k}`)}
              </button>
            ))}
          </div>
        </div>
        <div class={`views ${view} ${spacemateBeside.value && view !== 'spacemate' ? 'with-sm' : ''}`}>
          {view !== '3d' && view !== 'spacemate' && (
            <MapView
              layers={layers}
              bbox={bbox}
              visible={visibleLayersMain.value}
              highlight={highlight}
              onPick={onPick}
              tool={tool}
              onArea={onArea}
              onExport={(c) => exportViewPng(c, legendSpec(false), 'mapa-2d.png')}
            >
              <Legend view3d={false} />
            </MapView>
          )}
          {(view === '3d' || view === 'split') && ind && (
            <Lazy3D
              r={r}
              ind={ind}
              style={style}
              visible={visibleLayersMain.value}
              highlight={highlight}
              bbox={bbox}
              onPick={onPick}
              hiddenFixTypes={hiddenFixTypes.value}
              onExport={(c) => exportViewPng(c, legendSpec(true), 'mapa-3d.png')}
            >
              <Legend view3d />
            </Lazy3D>
          )}
          {(view === 'spacemate' || spacemateBeside.value) && <SpacematePanel r={r} />}
        </div>
        {ind && <DataTable r={r} ind={ind} />}
      </section>
    </main>
  );
}
