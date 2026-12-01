// Map style shared by 2D and 3D: indicator, aggregation, colour domain, view mode.
import { computed, signal } from '@preact/signals';
import { colorScale, observedRange, type Domain } from '../views/scales';
import { indicators } from './analysis';

export type MapIndicator = 'FSI' | 'GSI';
export type MapAgg = 'lot' | 'island';
export type MapView3 = '2d' | '3d' | 'split' | 'spacemate';

export const mapIndicator = signal<MapIndicator>('FSI');
export const mapAgg = signal<MapAgg>('lot');
export const mapViewMode = signal<MapView3>('2d');
/** Map colours: by indicator (default) or by k-means cluster. */
export const mapColorMode = signal<'indicator' | 'cluster'>('indicator');
/** Spacemate beside the map (default on wide screens). */
export const spacemateBeside = signal<boolean>(typeof window !== 'undefined' && window.innerWidth >= 1400);
function stored(key: string, dflt: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? dflt : v === '1';
  } catch {
    return dflt;
  }
}
/** Lower data table collapsed (more room for the maps and the Spacemate). */
export const tableHidden = signal<boolean>(typeof window !== 'undefined' && stored('smw.tableHidden', false));
tableHidden.subscribe((v) => {
  try {
    localStorage.setItem('smw.tableHidden', v ? '1' : '0');
  } catch {
    /* ignore */
  }
});
/** User-set colour domain; null = observed range. */
export const userDomain = signal<Domain | null>(null);
/** Buildings shaded by levels or by height (m). */
export const greyBy = signal<'levels' | 'height'>('levels');

/** Observed range of the selected indicator at the selected aggregation. */
export const observedDomain = computed<Domain>(() => {
  const ind = indicators.value;
  if (!ind) return [0, 1];
  const src = mapAgg.value === 'lot' ? ind.lots : ind.islands;
  return observedRange([...src.values()].map((i) => i[mapIndicator.value]));
});

export const domain = computed<Domain>(() => userDomain.value ?? observedDomain.value);
export const scale = computed(() => colorScale(domain.value));

/** Maximum of the grey scale (levels or metres). */
export const greyMax = computed(() => {
  const ind = indicators.value;
  if (!ind) return 1;
  let m = 0;
  for (const b of ind.buildings.values()) m = Math.max(m, greyBy.value === 'levels' ? b.levels : b.height);
  return Math.max(1, m);
});
