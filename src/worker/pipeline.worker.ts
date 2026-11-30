/// <reference lib="webworker" />
import { expose } from 'comlink';
import { clean } from '../clean/pipeline';
import type { CleanParams } from '../clean/params';
import { buildDataset, type FileInput, type RawDataset, type Role } from '../dxf/dataset';
import { DxfError } from '../dxf/reader';
import type { Msg } from '../dxf/types';
import type { CleanResult } from '../model/types';

export type Result<T> = { ok: true; data: T } | { ok: false; error: Msg };

function toMsg(e: unknown): Msg {
  if (e instanceof DxfError) return { code: e.code, params: e.params };
  return { code: 'error.generic', params: { detail: e instanceof Error ? e.message : String(e) } };
}

/** Last parsed input, kept here so that re-running the cleaning does not re-parse the files. */
let lastRaw: RawDataset | null = null;

/** Drop features on excluded layers (layer filter). */
function withoutLayers(raw: RawDataset, excl: Partial<Record<Role, string[]>>): RawDataset {
  const roles = { ...raw.roles };
  for (const [role, layers] of Object.entries(excl) as [Role, string[]][]) {
    const r = roles[role];
    if (!r || !layers.length) continue;
    roles[role] = { ...r, polygons: r.polygons.filter((f) => !layers.includes(f.layer)), lines: r.lines.filter((f) => !layers.includes(f.layer)) };
  }
  return { ...raw, roles };
}

const api = {
  /** Parse the role files into a raw dataset in local metric coordinates. */
  parse(files: FileInput[]): Result<RawDataset> {
    try {
      lastRaw = buildDataset(files);
      return { ok: true, data: lastRaw };
    } catch (e) {
      return { ok: false, error: toMsg(e) };
    }
  },
  /** Use an already-parsed dataset (project load). */
  load(raw: RawDataset): Result<true> {
    lastRaw = raw;
    return { ok: true, data: true };
  },
  /** Run the cleaning pipeline on the last parsed dataset. */
  clean(params: CleanParams, excludedLayers: Partial<Record<Role, string[]>> = {}): Result<CleanResult> {
    if (!lastRaw) return { ok: false, error: { code: 'error.noData' } };
    try {
      return { ok: true, data: clean(withoutLayers(lastRaw, excludedLayers), params) };
    } catch (e) {
      return { ok: false, error: toMsg(e) };
    }
  },
};

export type PipelineApi = typeof api;
expose(api);
