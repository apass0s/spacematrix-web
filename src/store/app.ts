import { signal } from '@preact/signals';
import { DEFAULT_PARAMS, type CleanParams } from '../clean/params';
import type { RawDataset, Role } from '../dxf/dataset';
import type { Msg } from '../dxf/types';
import type { CleanResult } from '../model/types';
import { pipeline } from '../worker/client';

export type Scenario = 'existing' | 'proposal';
/** upload → report (step 2: corrections) → main. */
export type Step = 'upload' | 'report' | 'main';

export const step = signal<Step>('upload');
export const dataset = signal<RawDataset | null>(null);
export const result = signal<CleanResult | null>(null);
export const params = signal<CleanParams>({ ...DEFAULT_PARAMS });
export const busy = signal<string | null>(null); // i18n key of the running task
export const errorMsg = signal<Msg | null>(null);
export const scenario = signal<Scenario>('existing');

/** Map layer visibility (by layer id). */
export const visibleLayers = signal<Record<string, boolean>>({
  islands: true,
  lots: true,
  buildings: true,
  network: true,
  problems: true,
});
/** Layer visibility on the main screen: Problems markers off (they belong to the report). */
export const visibleLayersMain = signal<Record<string, boolean>>({
  islands: true,
  lots: true,
  buildings: true,
  network: true,
  problems: false,
});
/** Fix types hidden from the Problems layer and the report list. */
export const hiddenFixTypes = signal<string[]>(['verticesRemoved', 'buildingsTouching']);
/** DXF layers excluded from the cleaning, per role (layer filter). */
export const excludedLayers = signal<Partial<Record<Role, string[]>>>({});
/** Fix selected in the report (highlighted on the map). */
export const selectedFix = signal<string | null>(null);

export function resetAnalysis() {
  dataset.value = null;
  result.value = null;
  excludedLayers.value = {};
  selectedFix.value = null;
  errorMsg.value = null;
  step.value = 'upload';
}

/** Run the cleaning in the worker with the current parameters. */
export async function runClean() {
  busy.value = 'clean.running';
  errorMsg.value = null;
  try {
    const r = await pipeline().clean(params.value, excludedLayers.value);
    if (r.ok) {
      result.value = r.data;
      selectedFix.value = null;
      if (step.value === 'upload') step.value = 'report';
    } else errorMsg.value = r.error;
  } catch (e) {
    errorMsg.value = { code: 'error.generic', params: { detail: String(e) } };
  } finally {
    busy.value = null;
  }
}
