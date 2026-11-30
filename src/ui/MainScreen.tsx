// Main screen (Phase 2 version): cleaned geometry with the Problems layer. Indicators come in Phase 3.
import { useMemo, useState } from 'preact/hooks';
import { t } from '../i18n';
import type { CleanResult } from '../model/types';
import { hiddenFixTypes, step, visibleLayers } from '../store/app';
import { resultLayers } from '../views/layers';
import { MapView } from '../views/MapView';
import { LayerToggles } from './Controls';
import { bboxOf, FabricSummary } from './ReportScreen';

export function MainScreen({ r }: { r: CleanResult }) {
  const [picked, setPicked] = useState<string | null>(null);
  const layers = useMemo(() => resultLayers(r, hiddenFixTypes.value), [r, hiddenFixTypes.value]);
  const bbox = useMemo(() => bboxOf(r), [r]);
  return (
    <main class="workspace" id="main">
      <aside class="sidebar" aria-label={t('summary.title')}>
        <h1 class="h2">{t('summary.title')}</h1>
        <p class="note small">{t('main.phaseNote')}</p>
        <section class="card">
          <FabricSummary r={r} />
        </section>
        <button class="btn" onClick={() => (step.value = 'report')}>
          {t('main.openReport')}
        </button>
      </aside>
      <section class="map-col">
        <LayerToggles />
        <MapView layers={layers} bbox={bbox} visible={visibleLayers.value} highlight={picked} onPick={setPicked} />
      </section>
    </main>
  );
}
