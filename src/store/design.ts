// Design tool state (PROMPT §8): settings being edited (island + specific lots), proposals (several per
// island, each with its own settings), active proposal per island.
import { signal } from '@preact/signals';
import {
  DEFAULT_DESIGN,
  forLots,
  mergeLots,
  unmergeLot,
  type DesignParams,
  type LotSettings,
} from '../design/params';
import type { Proposal } from '../design/scenario';
import { translate, lang } from '../i18n';
import { pipeline } from '../worker/client';
import { busy, errorMsg, scenario } from './app';

export const designParams = signal<DesignParams>({ ...DEFAULT_DESIGN });
export const proposals = signal<Proposal[]>([]);
/** islandId → proposalId shown in the proposal scenario (missing = existing). */
export const activeProposals = signal<Record<string, string>>({});
/** EPSG code written in the GeoJSON export. */
export const exportEpsg = signal(31984);

export function setDesignParams(p: Partial<DesignParams>) {
  designParams.value = { ...designParams.value, ...p };
}

/** Merge two lots of the design (lots or merged groups), or undo a merge. */
export function mergeDesignLots(a: string, b: string) {
  designParams.value = mergeLots(designParams.value, a, b);
}
export function unmergeDesignLot(id: string) {
  designParams.value = unmergeLot(designParams.value, id);
}

/** Specific settings of a lot: set, or remove with null (the lot follows the island again). */
export function setLotSettings(lotId: string, s: LotSettings | null) {
  const lots = { ...designParams.value.lots };
  if (s) lots[lotId] = s;
  else delete lots[lotId];
  designParams.value = { ...designParams.value, lots };
}

/**
 * Load a proposal's settings into the panel: its island settings, and its lot settings in place of
 * the panel's settings for the lots of that island (lots of other islands are kept).
 */
export function loadProposalParams(p: Proposal, islandLotIds: Iterable<string>) {
  const ids = new Set(islandLotIds);
  const lots = { ...designParams.value.lots };
  for (const id of Object.keys(lots)) if (id.split('+').some((x) => ids.has(x))) delete lots[id];
  // merges of other islands are kept; this island's come from the proposal
  const merges = designParams.value.merges.filter((g) => !g.some((x) => ids.has(x)));
  designParams.value = {
    ...p.params,
    slicing: { ...p.params.slicing },
    lots: { ...lots, ...p.params.lots },
    merges: [...merges, ...p.params.merges.map((g) => [...g])],
  };
}

/** Generate a new proposal for the island, or (with `replaceId`) update that proposal in place. */
export async function generateProposal(islandId: string, islandLotIds: string[], replaceId?: string) {
  busy.value = 'design.running';
  try {
    // the proposal keeps only the specific settings of its own lots
    const params = forLots(designParams.value, islandLotIds);
    const r = await pipeline().design(islandId, params);
    if (!r.ok) {
      errorMsg.value = r.error;
      return;
    }
    if (replaceId) {
      proposals.value = proposals.value.map((x) =>
        x.id === replaceId
          ? {
              ...x,
              params,
              buildings: r.data.buildings,
              lots: r.data.lots,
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
      params,
      buildings: r.data.buildings,
      lots: r.data.lots,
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
