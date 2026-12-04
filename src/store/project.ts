// Save/load projects: IndexedDB (in this browser only) and JSON files.
import { DEFAULT_PARAMS } from '../clean/params';
import { createStore, del, entries, get, set } from 'idb-keyval';
import { makeProject, parseProject, ProjectError, type Project } from '../io/project';
import { pipeline } from '../worker/client';
import {
  heightSettings,
  resetHeights,
  heights,
  pendingHeights,
  selectedBuildings,
  focused,
  setHeightSettings,
} from './analysis';
import { busy, dataset, errorMsg, excludedLayers, params, runClean, step } from './app';
import { activeProposals, proposals } from './design';

const store = () => createStore('spacematrix-web', 'projects');

export interface SavedInfo {
  name: string;
  savedAt: string;
}

export function currentProject(name: string): Project | null {
  if (!dataset.value) return null;
  return makeProject({
    name,
    raw: dataset.value,
    params: params.value,
    excludedLayers: excludedLayers.value,
    heights: heights.value,
    heightSettings: heightSettings.value,
    proposals: proposals.value,
    activeProposals: activeProposals.value,
  });
}

export async function saveToBrowser(name: string) {
  const p = currentProject(name);
  if (p) await set(name, JSON.stringify(p), store());
}

export async function listSaved(): Promise<SavedInfo[]> {
  const all = await entries<string, string>(store());
  return all
    .map(([name, json]) => {
      try {
        return { name, savedAt: (JSON.parse(json) as Project).savedAt };
      } catch {
        return { name, savedAt: '' };
      }
    })
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function deleteSaved(name: string) {
  await del(name, store());
}

export async function openProjectText(text: string) {
  let p: Project;
  try {
    p = parseProject(text);
  } catch (e) {
    errorMsg.value = { code: e instanceof ProjectError ? e.message : 'error.projectJson' };
    return;
  }
  busy.value = 'project.loading';
  try {
    await pipeline().load(p.raw);
    dataset.value = p.raw;
    params.value = { ...DEFAULT_PARAMS, ...p.params };
    excludedLayers.value = p.excludedLayers;
    setHeightSettings(p.heightSettings);
    resetHeights(p.heights);
    pendingHeights.value = null;
    proposals.value = p.proposals;
    activeProposals.value = p.activeProposals;
    selectedBuildings.value = [];
    focused.value = null;
  } finally {
    busy.value = null;
  }
  step.value = 'upload'; // runClean moves on to the report
  await runClean();
  step.value = 'main';
}

export async function openFromBrowser(name: string) {
  const json = await get<string>(name, store());
  if (json) await openProjectText(json);
}
