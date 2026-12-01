#!/usr/bin/env node
// Phase 0 inspection script — dependency-free.
// Lists header info, entity types, layers and bounding box of every DXF in a folder,
// and checks the measurements given in PROMPT.md §1 (areas, lengths, closure).
// Overlap / topology checks need a geometry engine and are done in Phase 2 tests.
//
// Usage: node scripts/inspect-dxf.mjs [folder=dados]

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'dados';

/** Read a DXF file as a list of [code, value] pairs. */
function readPairs(path) {
  const lines = readFileSync(path, 'latin1').split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    pairs.push([parseInt(lines[i].trim(), 10), lines[i + 1].trim()]);
  }
  return pairs;
}

function sections(pairs) {
  const out = {};
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'SECTION' && pairs[i + 1]?.[0] === 2) {
      const name = pairs[i + 1][1];
      const start = i + 2;
      let j = start;
      while (j < pairs.length && !(pairs[j][0] === 0 && pairs[j][1] === 'ENDSEC')) j++;
      out[name] = pairs.slice(start, j);
      i = j;
    }
  }
  return out;
}

function header(sec) {
  const h = {};
  let key = null;
  for (const [c, v] of sec ?? []) {
    if (c === 9) {
      key = v;
      h[key] = [];
    } else if (key) h[key].push(v);
  }
  return h;
}

/** Split ENTITIES section into entities: { type, codes: [[c,v],...] } */
function entities(sec) {
  const out = [];
  let cur = null;
  for (const p of sec ?? []) {
    if (p[0] === 0) {
      cur = { type: p[1], codes: [] };
      out.push(cur);
    } else cur?.codes.push(p);
  }
  return out;
}

const layerOf = (e) => e.codes.find(([c]) => c === 8)?.[1] ?? '?';

/** Vertices [{x,y,b}] for an LWPOLYLINE. Bulge (42) belongs to the preceding vertex. */
function lwpoly(e) {
  const v = [];
  let flags = 0;
  for (let i = 0; i < e.codes.length; i++) {
    const [c, val] = e.codes[i];
    if (c === 70) flags = +val;
    else if (c === 10) v.push({ x: +val, y: NaN, b: 0 });
    else if (c === 20 && v.length) v[v.length - 1].y = +val;
    else if (c === 42 && v.length) v[v.length - 1].b = +val;
  }
  return { v, closed: (flags & 1) === 1 };
}

/** HATCH boundary paths. Polyline paths → vertices; edge paths are counted only. */
function hatchPaths(e) {
  const cs = e.codes;
  const paths = [];
  let edgePaths = 0;
  let pattern = '';
  let i = cs.findIndex(([c]) => c === 91);
  for (const [c, v] of cs)
    if (c === 2) {
      pattern = v;
      break;
    }
  if (i < 0) return { paths, edgePaths, pattern };
  const nPaths = +cs[i][1];
  i++;
  for (let p = 0; p < nPaths; p++) {
    while (i < cs.length && cs[i][0] !== 92) i++;
    const flags = +cs[i][1];
    i++;
    if (flags & 2) {
      let hasBulge = false;
      while (cs[i][0] !== 93) {
        if (cs[i][0] === 72) hasBulge = cs[i][1] !== '0';
        i++;
      }
      const n = +cs[i][1];
      i++;
      const v = [];
      for (let k = 0; k < n; k++) {
        const x = +cs[i][1];
        const y = +cs[i + 1][1];
        i += 2;
        let b = 0;
        if (hasBulge && cs[i]?.[0] === 42) {
          b = +cs[i][1];
          i++;
        }
        v.push({ x, y, b });
      }
      paths.push({ v, flags });
    } else {
      edgePaths++;
      // skip until next path start (92) or end of boundary data (75/76/98)
      while (i < cs.length && ![92, 75, 76, 98].includes(cs[i][0])) i++;
    }
  }
  return { paths, edgePaths, pattern };
}

/** Arc geometry for a bulge segment. */
function bulgeArc(a, b, bulge) {
  const c = Math.hypot(b.x - a.x, b.y - a.y);
  const theta = 4 * Math.atan(bulge);
  if (Math.abs(bulge) < 1e-12 || c === 0) return { len: c, segArea: 0 };
  const r = c / (2 * Math.sin(Math.abs(theta) / 2));
  const segArea = Math.sign(bulge) * 0.5 * r * r * (Math.abs(theta) - Math.sin(Math.abs(theta)));
  return { len: r * Math.abs(theta), segArea };
}

/** Signed area and perimeter of a ring (closed implicitly). */
function ringMetrics(v, closed = true) {
  let a = 0,
    len = 0;
  const n = v.length;
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const p = v[i],
      q = v[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
    const arc = bulgeArc(p, q, p.b);
    len += arc.len;
    a += 2 * arc.segArea;
  }
  return { area: a / 2, length: len };
}

const fmt = (x, d = 1) => x.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const checks = [];
function check(label, got, expected, tol) {
  const ok = Math.abs(got - expected) <= tol;
  checks.push(ok);
  console.log(`   ${ok ? 'PASS' : 'FAIL'}  ${label}: ${fmt(got)} (expected ${fmt(expected)} ± ${tol})`);
}

const files = readdirSync(dir)
  .filter((f) => f.toLowerCase().endsWith('.dxf'))
  .sort();
const results = {};
for (const f of files) {
  const pairs = readPairs(join(dir, f));
  const s = sections(pairs);
  const h = header(s.HEADER);
  const ents = entities(s.ENTITIES);
  const types = {},
    layers = {};
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const polys = [];
  const lines = [];
  let bulges = 0,
    edgePaths = 0,
    multiPath = 0;
  const patterns = {};
  for (const e of ents) {
    if (e.type === 'ENDSEC') continue;
    types[e.type] = (types[e.type] ?? 0) + 1;
    layers[layerOf(e)] = (layers[layerOf(e)] ?? 0) + 1;
    let verts = [];
    if (e.type === 'HATCH') {
      const hp = hatchPaths(e);
      patterns[hp.pattern] = (patterns[hp.pattern] ?? 0) + 1;
      edgePaths += hp.edgePaths;
      if (hp.paths.length > 1) multiPath++;
      // outer ring = largest |area|; holes = others (containment checked in the app)
      const rings = hp.paths.map((p) => ({ ...ringMetrics(p.v), v: p.v }));
      rings.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
      if (rings.length)
        polys.push(Math.abs(rings[0].area) - rings.slice(1).reduce((s, r) => s + Math.abs(r.area), 0));
      verts = hp.paths.flatMap((p) => p.v);
    } else if (e.type === 'LWPOLYLINE') {
      const { v, closed } = lwpoly(e);
      const first = v[0],
        last = v[v.length - 1];
      const firstEqLast = Math.hypot(first.x - last.x, first.y - last.y) < 1e-6;
      lines.push({ v, closed, firstEqLast, ...ringMetrics(v, closed) });
      verts = v;
    }
    for (const p of verts) {
      if (p.b) bulges++;
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  results[f] = { polys, lines };
  console.log(`\n== ${f}`);
  console.log(`   version=${h.$ACADVER?.[0]}  $INSUNITS=${h.$INSUNITS?.[0] ?? '(missing)'}`);
  console.log(`   entities=${JSON.stringify(types)}  layers=${JSON.stringify(layers)}`);
  if (Object.keys(patterns).length)
    console.log(
      `   hatch patterns=${JSON.stringify(patterns)}  multi-path hatches=${multiPath}  edge paths=${edgePaths}`,
    );
  console.log(`   bulged vertices=${bulges}`);
  console.log(
    `   bbox X ${fmt(minX, 2)} – ${fmt(maxX, 2)}   Y ${fmt(minY, 2)} – ${fmt(maxY, 2)}   (${fmt(maxX - minX)} × ${fmt(maxY - minY)} m)`,
  );
  const looksUTM = minX > 1e5 && minY > 1e6;
  if (looksUTM && h.$INSUNITS?.[0] !== '6')
    console.log(
      `   WARNING: coordinates look like UTM metres but $INSUNITS=${h.$INSUNITS?.[0]} (1=inches). Treat as metres.`,
    );
  if (lines.length) {
    lines.forEach((l, k) => {
      if (!l.closed && l.firstEqLast)
        console.log(`   line ${k}: not flagged closed but first vertex == last (n=${l.v.length})`);
    });
  }
}

console.log('\n== Checks against PROMPT.md §1');
const B = results['edificacoes.dxf'],
  L = results['lotes.dxf'],
  E = results['externas.dxf'],
  I = results['internas.dxf'];
if (B) {
  check('buildings count', B.polys.length, 354, 0);
  check(
    'total footprint m²',
    B.polys.reduce((a, b) => a + b, 0),
    42378,
    5,
  );
}
if (L) {
  check('lots count', L.polys.length, 296, 0);
  check(
    'total lot area m²',
    L.polys.reduce((a, b) => a + b, 0),
    209843,
    5,
  );
}
if (E) {
  const r = ringMetrics(E.lines[0].v, true);
  check('external vertices', E.lines[0].v.length, 73, 0);
  check('external area m²', Math.abs(r.area), 325979, 1);
  check('external perimeter m', r.length, 3321, 1);
}
if (I) {
  check('internal lines', I.lines.length, 17, 0);
  check(
    'internal length m',
    I.lines.reduce((a, l) => a + l.length, 0),
    3809,
    1,
  );
}
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed.`);
process.exitCode = checks.every(Boolean) ? 0 : 1;
