// Design tool state (PROMPT §8): parameters, proposals (several per island), active proposal per island.
import { signal } from '@preact/signals';
import { DEFAULT_DESIGN, type DesignParams, type Slicing } from '../design/params';
import type { Proposal } from '../design/scenario';
import { translate, lang } from '../i18n';
import { pipeline } from '../worker/client';
import { busy, errorMsg, scenario } from './app';

export const designParams = signal<DesignParams>({ ...DEFAULT_DESIGN });
/** GSI_min follows 0.1 × GSI_max until the user edits it. */
export const gsiMinAuto = signal(true);
export const proposals = signal<Proposal[]>([]);
/** islandId → proposalId shown in the proposal scenario (missing = existing). */
export const activeProposals = signal<Record<string, string>>({});
/** EPSG code written in the GeoJSON export. */
export const exportEpsg = signal(31984);

/** Per-lot slicing override: set, or remove with null (the lot follows the island again). */
export function setLotSlicing(lotId: string, s: Slicing | null) {
  const m = { ...designParams.value.lotSlicing };
  if (s) m[lotId] = s;
  else delete m[lotId];
  designParams.value = { ...designParams.value, lotSlicing: m };
}

export function setDesignParams(p: Partial<DesignParams>) {
  const next = { ...designParams.value, ...p };
  if (gsiMinAuto.value) next.gsiMin = Math.round(next.gsiMax * 0.1 * 1000) / 1000;
  designParams.value = next;
}

/** Generate a new proposal for the island, or (with `replaceId`) update that proposal in place. */
export async function generateProposal(islandId: string, replaceId?: string) {
  busy.value = 'design.running';
  try {
    const r = await pipeline().design(islandId, designParams.value);
    if (!r.ok) {
      errorMsg.value = r.error;
      return;
    }
    if (replaceId) {
      proposals.value = proposals.value.map((x) =>
        x.id === replaceId
          ? {
              ...x,
              params: { ...designParams.value },
              buildings: r.data,
              createdAt: new Date().toISOString(),
            }
          : x,
      );
      activeProposals.value = { ...activeProposals.value, [islandId]: replaceId };
      scenario.value = 'proposal';
      return;
    }
    const n = proposals.value.filter((p) => p.islandId === islandId).length + 1;
    const p: Proposal = {
      id: `${islandId}-${Date.now().toString(36)}`,
      name: translate(lang.value, 'design.proposalN', { island: islandId, n }),
      islandId,
      params: { ...designParams.value },
      buildings: r.data,
      createdAt: new Date().toISOString(),
    };
    proposals.value = [...proposals.value, p];
    activeProposals.value = { ...activeProposals.value, [islandId]: p.id };
    scenario.value = 'proposal';
  } finally {
    busy.value = null;
  }
}

export function setActive(islandId: string, proposalId: string | null) {
  const a = { ...activeProposals.value };
  if (proposalId) a[islandId] = proposalId;
  else delete a[islandId];
  activeProposals.value = a;
}

export function deleteProposal(id: string) {
  const p = proposals.value.find((x) => x.id === id);
  proposals.value = proposals.value.filter((x) => x.id !== id);
  if (p && activeProposals.value[p.islandId] === id) setActive(p.islandId, null);
}

export function resetDesign() {
  proposals.value = [];
  activeProposals.value = {};
}
