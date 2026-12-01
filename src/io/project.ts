// Project file (PROMPT §6): input geometry, parameters, heights, settings (and proposals, Phase 6).
// The cleaned result is NOT stored: the pipeline is deterministic, so it is rebuilt on load and the
// building ids that key the heights come out the same.
import type { CleanParams } from '../clean/params';
import { normalizeParams } from '../design/params';
import type { RawDataset, Role } from '../dxf/dataset';
import type { Heights, HeightSettings } from '../indicators/compute';
import type { Proposal } from '../design/scenario';

export const PROJECT_FORMAT = 'spacematrix-web/project';
export const PROJECT_VERSION = 1;

export interface Project {
  format: typeof PROJECT_FORMAT;
  version: number;
  name: string;
  savedAt: string;
  raw: RawDataset;
  params: CleanParams;
  excludedLayers: Partial<Record<Role, string[]>>;
  heights: Heights;
  heightSettings: HeightSettings;
  /** Design-tool proposals and the one shown per island. */
  proposals: Proposal[];
  activeProposals: Record<string, string>;
}

export function makeProject(p: Omit<Project, 'format' | 'version' | 'savedAt'>): Project {
  return { format: PROJECT_FORMAT, version: PROJECT_VERSION, savedAt: new Date().toISOString(), ...p };
}

export class ProjectError extends Error {}

export function parseProject(text: string): Project {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw new ProjectError('error.projectJson');
  }
  const p = o as Partial<Project>;
  if (p?.format !== PROJECT_FORMAT) throw new ProjectError('error.projectFormat');
  if ((p.version ?? 0) > PROJECT_VERSION) throw new ProjectError('error.projectVersion');
  if (!p.raw?.roles || !p.params || !p.heightSettings) throw new ProjectError('error.projectFormat');
  const out = { proposals: [], activeProposals: {}, excludedLayers: {}, heights: {}, ...p } as Project;
  // proposals saved by earlier versions (randomiser, per-lot slicing) → current parameters
  out.proposals = out.proposals.map((x) => ({ ...x, params: normalizeParams(x.params) }));
  return out;
}
