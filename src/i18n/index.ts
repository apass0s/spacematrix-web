import { signal } from '@preact/signals';
import ptBR from './pt-BR.json';
import en from './en.json';

export type Lang = 'pt-BR' | 'en';
export type Dict = Record<string, string>;
export const DICTS: Record<Lang, Dict> = { 'pt-BR': ptBR, en };
export const LANGS: Lang[] = ['pt-BR', 'en'];

function initialLang(): Lang {
  try {
    const s = localStorage.getItem('smw.lang');
    if (s === 'pt-BR' || s === 'en') return s;
  } catch {
    /* storage unavailable (private mode, tests) */
  }
  return 'pt-BR';
}

export const lang = signal<Lang>(typeof window === 'undefined' ? 'pt-BR' : initialLang());

export function setLang(l: Lang) {
  lang.value = l;
  try {
    localStorage.setItem('smw.lang', l);
  } catch {
    /* ignore */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = l;
}

const nfCache = new Map<string, Intl.NumberFormat>();
export function formatNumber(l: Lang, x: number, digits = 2): string {
  if (!Number.isFinite(x)) return '—';
  const k = `${l}|${digits}`;
  let f = nfCache.get(k);
  if (!f) {
    f = new Intl.NumberFormat(l, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    nfCache.set(k, f);
  }
  return f.format(x);
}

/** Translate a key; `{name}` placeholders are replaced by params (numbers are locale-formatted). */
export function translate(l: Lang, key: string, params?: Record<string, string | number>): string {
  const s = DICTS[l][key] ?? DICTS['pt-BR'][key] ?? key;
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = params[k];
    if (v === undefined) return `{${k}}`;
    return typeof v === 'number' ? formatNumber(l, v, Number.isInteger(v) ? 0 : 2) : v;
  });
}

/** Translate in the current language. Reading `lang.value` makes components re-render on change. */
export function t(key: string, params?: Record<string, string | number>): string {
  return translate(lang.value, key, params);
}

/** Locale-aware number formatting in the current language. */
export const fmt = (x: number, digits = 2) => formatNumber(lang.value, x, digits);
