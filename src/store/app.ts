import { signal } from '@preact/signals';
import type { RawDataset, Role } from '../dxf/dataset';
import type { Msg } from '../dxf/types';

export type Scenario = 'existing' | 'proposal';

export const dataset = signal<RawDataset | null>(null);
export const busy = signal<string | null>(null); // i18n key of the running task
export const errorMsg = signal<Msg | null>(null);
export const scenario = signal<Scenario>('existing');

/** Role layers shown on the map. */
export const visibleRoles = signal<Record<Role, boolean>>({ lots: true, buildings: true, external: true, internal: true });
/** Hidden DXF layers per role (layer filter, shown only when a file has more than one layer). */
export const hiddenLayers = signal<Partial<Record<Role, string[]>>>({});

export function resetAnalysis() {
  dataset.value = null;
  hiddenLayers.value = {};
  errorMsg.value = null;
}
