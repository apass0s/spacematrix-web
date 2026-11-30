import { wrap, type Remote } from 'comlink';
import type { PipelineApi } from './pipeline.worker';

let api: Remote<PipelineApi> | null = null;

/** Lazily start the processing worker (JSTS and the parser live only there). */
export function pipeline(): Remote<PipelineApi> {
  if (!api) {
    const w = new Worker(new URL('./pipeline.worker.ts', import.meta.url), { type: 'module' });
    api = wrap<PipelineApi>(w);
  }
  return api;
}
