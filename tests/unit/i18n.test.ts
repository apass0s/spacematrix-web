import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DICTS, formatNumber, translate } from '../../src/i18n';
import { SEVERITY } from '../../src/clean/report';

describe('i18n', () => {
  it('pt-BR and en have exactly the same keys', () => {
    const a = Object.keys(DICTS['pt-BR']).sort();
    const b = Object.keys(DICTS.en).sort();
    expect(a.filter((k) => !b.includes(k))).toEqual([]);
    expect(b.filter((k) => !a.includes(k))).toEqual([]);
  });

  it('placeholders match between languages', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(DICTS.en)) expect(ph(DICTS['pt-BR'][k]!), k).toEqual(ph(DICTS.en[k]!));
  });

  it('every message code used in the source exists in the dictionaries', () => {
    const root = join(__dirname, '../../src');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
    const used = new Set<string>();
    for (const f of files) {
      const src = readFileSync(join(root, f), 'utf8');
      for (const m of src.matchAll(
        /['"`]((?:warn|error|upload|raw|map|tip|header|role|status|app|report|summary|entity|net|layers|main|input|clean|a11y|param|heights|ind|table|tools|project|settings|modal|legend|style|map3d|sm|design|info|about|ref|severity|newAnalysis|slicing)\.[\w.]+)['"`]/g,
      ))
        used.add(m[1]!);
    }
    const missing = [...used].filter((k) => !(k in DICTS['pt-BR']));
    expect(missing).toEqual([]);
  });

  it('every fix type and flag has its texts', () => {
    const types = Object.keys(SEVERITY);
    for (const ty of types)
      for (const pre of ['fix', 'fixdesc', 'fixmsg'])
        expect(DICTS['pt-BR'][`${pre}.${ty}`], `${pre}.${ty}`).toBeTruthy();
    for (const f of [
      'heightNotProvided',
      'straddlesLots',
      'nearestLot',
      'noLot',
      'splitAcrossIslands',
      'splitPart',
      'partlyOutsideFabric',
      'proposal',
      'limitedByLmax',
      'footprintApprox',
    ])
      expect(DICTS.en[`flag.${f}`], f).toBeTruthy();
  });

  it('no stray escape characters in any text (e.g. a backslash before an apostrophe)', () => {
    const backslash = String.fromCharCode(92);
    for (const d of Object.values(DICTS))
      for (const [k, v] of Object.entries(d)) expect(v.includes(backslash), k).toBe(false);
  });

  it('formats numbers by language', () => {
    expect(formatNumber('pt-BR', 1234.5, 2)).toBe('1.234,50');
    expect(formatNumber('en', 1234.5, 2)).toBe('1,234.50');
    expect(translate('pt-BR', 'warn.polygonsFromPolylines', { count: 3 })).toBe(
      '3 polilinhas fechadas usadas como polígonos.',
    );
  });
});
