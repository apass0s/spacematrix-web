/// <reference lib="webworker" />
import { expose } from 'comlink';
import { buildDataset, type FileInput, type RawDataset } from '../dxf/dataset';
import { DxfError } from '../dxf/reader';
import type { Msg } from '../dxf/types';

export type Result<T> = { ok: true; data: T } | { ok: false; error: Msg };

function toMsg(e: unknown): Msg {
  if (e instanceof DxfError) return { code: e.code, params: e.params };
  return { code: 'error.generic', params: { detail: e instanceof Error ? e.message : String(e) } };
}

const api = {
  /** Parse the role files into a raw dataset in local metric coordinates. */
  parse(files: FileInput[]): Result<RawDataset> {
    try {
      return { ok: true, data: buildDataset(files) };
    } catch (e) {
      return { ok: false, error: toMsg(e) };
    }
  },
};

export type PipelineApi = typeof api;
expose(api);
