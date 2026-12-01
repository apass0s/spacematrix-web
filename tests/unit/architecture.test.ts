// JSTS and polygon-clipping must stay in the Web Worker (DECISOES D6/D18): UI code may only
// import types from the geometry wrapper or the cleaning pipeline.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('UI code does not pull the geometry engine into the main bundle', () => {
  const root = join(__dirname, '../../src');
  const uiDirs = ['ui', 'views', 'store', 'io', 'indicators', 'edit', 'i18n'];
  const offenders: string[] = [];
  for (const d of uiDirs) {
    for (const f of readdirSync(join(root, d), { recursive: true, encoding: 'utf8' }).filter((x) =>
      /\.tsx?$/.test(x),
    )) {
      const src = readFileSync(join(root, d, f), 'utf8');
      for (const m of src.matchAll(
        /^import (?!type )[^;]*from '(\.\.\/)+(geom\/jsts|design\/generate|clean\/(pipeline|polygons|network|islands|containment))'/gm,
      ))
        offenders.push(`${d}/${f}: ${m[0]}`);
    }
  }
  expect(offenders).toEqual([]);
});
