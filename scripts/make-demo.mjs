// Example data: four DXF files (R12) and a heights CSV, inspired by Benfica (Fortaleza, Brazil), around the
// UFC architecture institute. Streets simplified from OpenStreetMap (© OpenStreetMap contributors, ODbL);
// lots, buildings and heights are invented, with proportions close to the area's (no survey data).
// Deterministic: the same script always writes the same files. Usage: node scripts/make-demo.mjs [folder]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

const OUT = process.argv[2] ?? 'public/demo';
let seed = 20261202;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a, b) => a + (b - a) * rnd();
const int = (a, b) => Math.floor(between(a, b + 1));
const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const len = (p) => Math.hypot(p[0], p[1]);
const unit = (p) => [p[0] / len(p), p[1] / len(p)];
const lerp = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];

// ---------------------------------------------------------------- streets (centrelines)
// Junctions in metres from 38.539° W, 3.742° S; written in SIRGAS 2000 / UTM 24S (EPSG:31984).
const ORIGIN = [551188, 9586390];
const J = Object.fromEntries(
  Object.entries({
    A: [-324, 25], // Carapinima × Pe. Francisco Pinto
    B: [-138, 215], // Carapinima × 13 de Maio
    C: [-21, 329], // Carapinima × Juvenal Galeno
    D: [93, 232], // Universidade × Juvenal Galeno
    E: [338, 29], // Juvenal Galeno × Mal. Deodoro
    F: [267, -124], // 13 de Maio × Mal. Deodoro
    G: [246, -167],
    H: [198, -271], // Paulino Nogueira × Mal. Deodoro
    I: [177, -318],
    J: [141, -396], // Pe. Francisco Pinto × Mal. Deodoro
    K: [22, -289],
    L: [-16, -254],
    M: [-60, -214],
    N: [-199, -89], // Universidade × Pe. Francisco Pinto
    O: [-119, 0], // Universidade × Paulino Nogueira
    P: [-14, 114], // Universidade × 13 de Maio
    Q: [25, -123],
    R: [70, -162],
    S: [108, -193],
    T: [140, -221],
    U: [214, -139], // Praça da Gentilândia
    V: [127, -9],
    W: [174, -46],
    X: [214, -82],
    Y: [250, -111],
    U2: [185, -112],
    W2: [280, 77],
    W1: [224, 12],
    Z1: [-16, -87],
    Z2: [-96, -181],
    Z: [-77, -159],
    J1: [65, -242],
    J2: [102, -267],
    AA: [-285, -183], // Universidade × Adolfo Herbster
    AB: [-212, -249],
    AC: [-105, -347],
    AD: [-65, -385],
    AE: [-11, -433],
    AF: [85, -522], // Adolfo Herbster × Mal. Deodoro
    AG: [114, -457],
    AH: [-169, -200],
    AI: [-59, -301],
    AJ: [-21, -336],
    AK: [77, -337],
    AL: [-127, -154],
  }).map(([k, p]) => [k, add(p, ORIGIN)]),
);
const line = (names) => names.split(' ').map((n) => [...J[n]]);
const external = line('A N AA AB AC AD AE AF AG J I H G F E D C B A'); // first vertex repeated, not "closed"
const internal = [
  line('B P V W X Y F'), // Av. 13 de Maio
  line('D P O N'), // Av. da Universidade
  line('N AL Z2 M L K AK J'), // R. Pe. Francisco Pinto
  line('O Z1 Q R S T H'), // R. Paulino Nogueira
  line('M Q V'), // R. N. Sra. dos Remédios
  line('AC AI L R W W1'), // R. Waldery Uchôa, ends in a cul-de-sac
  line('AD AJ K S X'), // R. João Gentil
  line('T U Y'), // R. Santo Antônio
  line('U G'), // Praça da Gentilândia
  line('AB AH AL'), // R. Redenção
  line('AH AI AJ'), // R. Costa Sousa
  line('AE AK'), // R. Júlio César
  line('Z1 Z'), // Vila Santa Cecília (cul-de-sac)
  line('I J2'), // R. Prof. José Mendes (cul-de-sac)
];

// ---------------------------------------------------------------- lots and buildings
const lots = [];
const buildings = []; // { ring, levels }; levels null = no height

/** Four-sided block with its own coordinates in (approximate) metres; x runs along its first side. */
function block(q) {
  const W = (len(sub(q[1], q[0])) + len(sub(q[2], q[3]))) / 2;
  const H = (len(sub(q[3], q[0])) + len(sub(q[2], q[1]))) / 2;
  const at = (x, y) => lerp(lerp(q[0], q[1], x / W), lerp(q[3], q[2], x / W), y / H);
  const rect = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
  return { W, H, at, rect, sides: [0, 1] };
}
/** Block at the street edge: the quadrilateral of the axes, each side moved in by half a street. */
function inset(q, half) {
  const lines = q.map((a, i) => {
    const d = unit(sub(q[(i + 1) % 4], a));
    return { p: add(a, [-d[1], d[0]], half[i]), d };
  });
  return lines.map((l, i) => {
    const k = lines[(i + 3) % 4];
    const w = sub(l.p, k.p);
    const t = (w[0] * l.d[1] - w[1] * l.d[0]) / (k.d[0] * l.d[1] - k.d[1] * l.d[0]);
    return add(k.p, k.d, t);
  });
}
/** Space between neighbouring lots that do not share vertices: rounding must not make them overlap. */
const GAP = 0.002;
/** Largest true rectangle along the base of a slightly skewed quadrilateral. */
function square([a, b, c, d]) {
  const m = lerp(lerp(a, b, 0.5), lerp(d, c, 0.5), 0.5);
  const u = unit(add(sub(b, a), sub(c, d)));
  const n = [-u[1], u[0]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
  const w = Math.min(...[b, c].map((p) => dot(sub(p, m), u)), ...[a, d].map((p) => -dot(sub(p, m), u)));
  const h = Math.min(...[c, d].map((p) => dot(sub(p, m), n)), ...[a, b].map((p) => -dot(sub(p, m), n)));
  const at = (i, j) => add(add(m, u, i * w), n, j * h);
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}
const build = (levels, ring) => buildings.push({ ring, levels });
const pick = (...w) => {
  // index drawn with these weights
  let r = rnd() * w.reduce((a, x) => a + x, 0);
  return w.findIndex((x) => (r -= x) < 0);
};
/** Levels of ordinary buildings, as in the area: mostly 1, then 2, few with 3. */
const low = () => 1 + pick(0.6, 0.32, 0.08);

/** Rows of lots along the first and third sides (back to back when both). */
function rows(b, wMin, wMax, draw) {
  const D = b.sides.length === 2 ? b.H / 2 : b.H;
  for (const side of b.sides) {
    const n = Math.max(1, Math.round(b.W / between(wMin, wMax)));
    const w = Array.from({ length: n }, () => between(0.8, 1.2));
    const sum = w.reduce((a, x) => a + x, 0);
    const rect = (xa, ya, xb, yb) => (side ? b.rect(xa, b.H - yb, xb, b.H - ya) : b.rect(xa, ya, xb, yb));
    let x0 = 0;
    w.forEach((k, i) => {
      const x1 = i === n - 1 ? b.W : x0 + (k / sum) * b.W;
      lots.push(rect(x0, 0, x1, D - GAP));
      draw({ x0, x1, w: x1 - x0, D, rect });
      x0 = x1;
    });
  }
}
/** Deep blocks: lots face all four streets. */
function around(b, type) {
  if (b.H < 95) return type(b);
  const d = Math.min(38, b.H * 0.3);
  const strip = (y0, y1, side) => type({ ...block(b.rect(0, y0, b.W, y1)), sides: [side] });
  strip(0, d, 0);
  strip(b.H - d, b.H, 1);
  const [p, q, r, s] = b.rect(0, d + GAP, b.W, b.H - d - GAP);
  type(block([s, p, q, r]));
}

/** Space between party walls, so that neighbours do not overlap by rounding. */
const WALL = 0.05;

const TYPES = {
  /** Narrow, deep lots; houses between party walls or with a side passage, and a back yard. */
  casas: (B) =>
    around(B, (b) =>
      rows(b, 6.5, 10, ({ x0, x1, w, D, rect }) => {
        if (rnd() < 0.05) return; // vacant lot or parking
        const front = rnd() < 0.45 ? 0.2 : between(2, 4.5);
        const depth = Math.min(D - front - 1.5, Math.max(10, D * between(0.45, 0.85)), 30);
        const side = w > 7.5 && rnd() < 0.5 ? 1.5 : WALL;
        build(low(), rect(x0 + WALL, front, x1 - side, front + depth));
      }),
    ),
  /** "Vila": very small lots, almost fully built. */
  vila: (b) =>
    rows(b, 4.6, 6, ({ x0, x1, D, rect }) =>
      build(1 + pick(0.55, 0.4, 0.05), rect(x0 + WALL, 0.2, x1 - WALL, D * between(0.8, 0.96))),
    ),
  /** Houses, shops and small apartment buildings, some of them tall. */
  misto: (B) =>
    around(B, (b) =>
      rows(b, 10, 16, ({ x0, x1, w, D, rect }) => {
        const k = pick(0.08, 0.5, 0.32, 0.1);
        if (k === 1) build(low(), rect(x0 + WALL, between(0.2, 4), x1 - 1.5, D * between(0.6, 0.85)));
        if (k === 2) build(int(3, 4), rect(x0 + 1.5, 3, x1 - 1.5, Math.min(D - 3, 28)));
        if (k === 3) build(w > 11 ? int(7, 11) : 3, square(rect(x0 + 1.5, 5, x1 - 1.5, Math.min(D - 3, 27))));
      }),
    ),
  /** Walk-up apartment buildings. */
  predios: (b) =>
    rows(b, 17, 24, ({ x0, x1, D, rect }) =>
      build(int(3, 5), square(rect(x0 + 2, 3.5, x1 - 2, Math.min(D - 2, 24)))),
    ),
  /** Taller apartment buildings on ordinary lots. */
  altos: (b) =>
    rows(b, 20, 27, ({ x0, x1, D, rect }) =>
      build(int(7, 12), square(rect(x0 + 3, 4, x1 - 3, Math.min(D - 3, 26)))),
    ),
  /** Residential towers. */
  torres: (b) =>
    rows(b, 38, 55, ({ x0, x1, D, rect }) => {
      const [cx, cy] = [(x0 + x1) / 2, D * between(0.42, 0.5)];
      const [w, d] = [between(8.5, 11), between(8.5, 12)];
      build(int(15, 24), square(rect(cx - w, cy - d, cx + w, cy + d)));
    }),
  /** University: one large lot, pavilions among trees, some around a courtyard (a closed inner outline). */
  campus: (b) => {
    lots.push(b.rect(0, 0, b.W, b.H));
    const [nx, ny] = [b.W, b.H].map((v) => Math.max(1, Math.round(v / 52)));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const [cx, cy] = [((i + 0.5) * b.W) / nx, ((j + 0.5) * b.H) / ny];
        const box = (w, h) => square(b.rect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2));
        const k = (i + 2 * j) % 4;
        if (k === 0) {
          const [w, h] = [between(34, 39), between(32, 37)];
          build(int(1, 2), box(w, h));
          // courtyard: height 0, or simply no height
          build(buildings.filter((x) => !x.levels).length % 2 ? 0 : null, box(w - 18, h - 18));
        } else if (k === 1) build(int(2, 4), box(between(36, 42), between(12, 15)));
        else if (k === 2) build(int(1, 3), box(between(13, 16), between(30, 38)));
        else if (rnd() < 0.5) build(1, box(between(14, 24), between(12, 18)));
      }
  },
  /** School / shops in one large building, with parking. */
  grande: (b) => {
    lots.push(b.rect(0, 0, b.W, b.H));
    build(2, square(b.rect(b.W * 0.1, b.H * 0.12, b.W * 0.9, b.H * 0.6)));
    build(1, square(b.rect(b.W * 0.2, b.H * 0.7, b.W * 0.75, b.H * 0.92)));
  },
  /** Square (Praça da Gentilândia). */
  praca: (b) => {
    lots.push(b.rect(0, 0, b.W, b.H));
    build(1, square(b.rect(b.W * 0.45, b.H * 0.4, b.W * 0.45 + 9, b.H * 0.4 + 7)));
  },
};

// Blocks: corners (counter-clockwise; lots face the first and third sides), half width of the street on each
// side, and the uses along the first side [from, to, type].
const AV = 14; // Av. 13 de Maio and Av. Carapinima
const UN = 9; // Av. da Universidade
const ST = 6;
const BLOCKS = [
  ['N P B A', [UN, AV, AV, ST], [0, 0.32, 'casas'], [0.32, 1, 'campus']], // Arquitetura, Museu de Arte
  ['P D C B', [UN, ST, AV, AV], [0, 0.62, 'campus'], [0.62, 1, 'misto']],
  ['P W W2 D', [AV, ST, ST, UN], [0, 0.36, 'misto'], [0.36, 0.7, 'casas'], [0.7, 1, 'torres']],
  ['W F E W2', [AV, ST, ST, ST], [0, 1, 'grande']],
  ['N Z2 Z1 O', [ST, 4, ST, UN], [0, 1, 'casas']],
  ['M Q Z1 Z2', [ST, ST, 4, ST], [0, 1, 'vila']],
  ['L R Q M', [ST, ST, ST, ST], [0, 1, 'casas']],
  ['K S R L', [ST, ST, ST, ST], [0, 0.6, 'vila'], [0.6, 1, 'predios']],
  ['J1 I H S', [5, ST, ST, ST], [0, 1, 'casas']],
  ['K J I J1', [ST, ST, 5, ST], [0, 0.6, 'altos'], [0.6, 1, 'misto']],
  ['O Q V P', [ST, ST, AV, UN], [0, 1, 'campus']], // Reitoria
  ['R W V Q', [ST, AV, ST, ST], [0, 0.7, 'casas'], [0.7, 1, 'predios']],
  ['S X W R', [ST, AV, ST, ST], [0, 0.65, 'casas'], [0.65, 1, 'misto']],
  ['T U U2 S', [ST, 0, ST, ST], [0, 1, 'casas']],
  ['U Y X U2', [ST, AV, ST, 0], [0, 1, 'casas']],
  ['T H G U', [ST, ST, ST, ST], [0, 1, 'praca']],
  ['U G F Y', [ST, ST, AV, ST], [0, 1, 'predios']],
  ['AB AL N AA', [ST, ST, UN, ST], [0, 1, 'misto']],
  ['AH AI L AL', [ST, ST, ST, ST], [0, 1, 'casas']],
  ['AB AC AI AH', [ST, ST, ST, ST], [0, 0.55, 'casas'], [0.55, 1, 'vila']],
  ['AI AJ K L', [ST, ST, ST, ST], [0, 1, 'altos']],
  ['AC AD AJ AI', [ST, ST, ST, ST], [0, 1, 'casas']],
  ['AE AK K AD', [ST, ST, ST, ST], [0, 0.6, 'casas'], [0.6, 1, 'misto']],
  ['AE AF J AK', [ST, ST, ST, ST], [0, 0.6, 'torres'], [0.6, 1, 'casas']],
];
const firstOf = {};
for (const [names, half, ...parts] of BLOCKS) {
  const b = block(inset(line(names), half));
  for (const [from, to, type] of parts) {
    firstOf[`${names} ${type}`] = { lot: lots.length, building: buildings.length };
    TYPES[type](block(b.rect(from * b.W + (from ? GAP : 0), 0, to * b.W, b.H)));
  }
}

// ---------------------------------------------------------------- heights (before the errors are added)
const centroid = (ring) => {
  let a = 0,
    x = 0,
    y = 0;
  const o = ring[0];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const [px, py, qx, qy] = [p[0] - o[0], p[1] - o[1], q[0] - o[0], q[1] - o[1]];
    const k = px * qy - qx * py;
    a += k;
    x += (px + qx) * k;
    y += (py + qy) * k;
  });
  return [o[0] + x / (3 * a), o[1] + y / (3 * a)];
};
const heights = ['id,cx,cy,altura,pavimentos'];
for (const b of buildings) {
  if (b.levels === null) continue;
  const c = centroid(b.ring);
  heights.push(`,${c[0].toFixed(3)},${c[1].toFixed(3)},${b.levels ? '' : 0},${b.levels}`);
}

// ---------------------------------------------------------------- deliberate drawing errors
const pull = (line, i, j, d) => (line[i] = add(line[i], unit(sub(line[j], line[i])), d));
pull(internal[0], 0, 1, 0.3); // street ends 0.30 m before the boundary (gap)
pull(internal[4], 2, 1, 0.25); // another gap
pull(internal[2], 7, 6, -0.4); // overshoot outside the boundary
pull(internal[11], 1, 0, -0.45); // overshoot past a T-junction
const casas = firstOf['AH AI L AL casas'];
const vila = firstOf['M Q Z1 Z2 vila'];
buildings.push({ ring: buildings[casas.building + 2].ring }); // duplicated building
const lot1 = lots[casas.lot + 1];
lot1[1] = add(lot1[1], unit(sub(lot1[1], lot1[0])), 0.35); // lots overlapping
const wide = buildings[vila.building + 3].ring;
buildings[vila.building + 3].ring = [
  wide[0],
  add(wide[1], unit(sub(wide[1], wide[0])), 0.25),
  add(wide[2], unit(sub(wide[2], wide[3])), 0.25),
  wide[3],
]; // building overlapping its neighbour
const at = (p, w, h) => [p, add(p, [w, 0]), add(p, [w, h]), add(p, [0, h])];
buildings.push({ ring: at(add(J.T, [40, -15]), 0.6, 0.6) }); // 0.36 m² leftover
buildings.push({ ring: at(add(lerp(J.W, J.W2, 0.8), [-2, -1.5]), 4, 3) }); // kiosk outside every lot

// ---------------------------------------------------------------- DXF R12 (opens in any CAD program)
const f3 = (x) => x.toFixed(4);
function dxf(layer, polys) {
  const g = [
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, 'AC1009'],
    [9, '$INSUNITS'],
    [70, 6],
    [0, 'ENDSEC'],
  ];
  g.push([0, 'SECTION'], [2, 'ENTITIES']);
  for (const { pts, closed } of polys) {
    g.push([0, 'POLYLINE'], [8, layer], [66, 1], [10, '0.0'], [20, '0.0'], [30, '0.0'], [70, closed ? 1 : 0]);
    for (const [x, y, k] of pts) {
      g.push([0, 'VERTEX'], [8, layer], [10, f3(x)], [20, f3(y)], [30, '0.0']);
      if (k) g.push([42, k.toFixed(8)]);
    }
    g.push([0, 'SEQEND'], [8, layer]);
  }
  g.push([0, 'ENDSEC'], [0, 'EOF']);
  return g.map(([c, v]) => `${c}\n${v}\n`).join('');
}
mkdirSync(OUT, { recursive: true });
const files = [
  [
    'edificacoes.dxf',
    dxf(
      'EDIFICACOES',
      buildings.map((b) => ({ pts: b.ring, closed: true })),
    ),
  ],
  [
    'lotes.dxf',
    dxf(
      'LOTES',
      lots.map((pts) => ({ pts, closed: true })),
    ),
  ],
  ['externas.dxf', dxf('VIAS_EXTERNAS', [{ pts: external, closed: false }])],
  [
    'internas.dxf',
    dxf(
      'VIAS_INTERNAS',
      internal.map((pts) => ({ pts, closed: false })),
    ),
  ],
  ['alturas.csv', heights.join('\n') + '\n'],
  [
    'LEIA-ME.txt',
    `Spacematrix Web: dados de exemplo / example data
https://apass0s.github.io/spacematrix-web/

PT  Amostra inspirada no Benfica (Fortaleza, CE), no entorno do instituto de arquitetura da UFC.
    Vias simplificadas do OpenStreetMap; lotes, edificações e alturas são INVENTADOS.
    Carregue os quatro DXF, aceite as correções e importe alturas.csv em "Alturas". Há erros de desenho
    propositais. Coordenadas aproximadas em SIRGAS 2000 / UTM 24S (EPSG:31984), em metros.
    Os pátios são contornos fechados dentro das edificações, sem altura ou com altura 0.
EN  Sample inspired by Benfica (Fortaleza, Brazil), around the UFC architecture institute.
    Streets simplified from OpenStreetMap; lots, buildings and heights are INVENTED.
    Load the four DXF files, accept the corrections and import alturas.csv under "Heights". It has
    deliberate drawing errors. Approximate coordinates in SIRGAS 2000 / UTM 24S (EPSG:31984), in metres.
    Courtyards are closed outlines inside the buildings, without a height or with height 0.

Vias / streets: © OpenStreetMap contributors, ODbL 1.0 - https://www.openstreetmap.org/copyright
`,
  ],
];
for (const [name, text] of files) writeFileSync(join(OUT, name), text);

// ---------------------------------------------------------------- ZIP with all the files
function zip(list) {
  const u16 = (...v) => Buffer.from(Uint16Array.from(v).buffer);
  const u32 = (...v) => Buffer.from(Uint32Array.from(v).buffer);
  const [parts, dir] = [[], []];
  let at = 0;
  for (const [name, text] of list) {
    const data = Buffer.from(text);
    const z = deflateRawSync(data);
    const n = Buffer.from(name);
    // version, flags, method (deflate), time, date (fixed, so that the file is reproducible: 2026-01-01)
    const head = Buffer.concat([
      u16(20, 0, 8, 0, 0x5c21),
      u32(crc32(data), z.length, data.length),
      u16(n.length, 0),
    ]);
    parts.push(u32(0x04034b50), head, n, z);
    dir.push(u32(0x02014b50), u16(20), head, u16(0, 0, 0), u32(0, at), n);
    at += 30 + n.length + z.length;
  }
  const d = Buffer.concat(dir);
  const end = [u32(0x06054b50), u16(0, 0, list.length, list.length), u32(d.length, at), u16(0)];
  return Buffer.concat([...parts, d, ...end]);
}
writeFileSync(join(OUT, 'spacematrix-exemplo.zip'), zip(files));
console.log(
  `${OUT}: ${buildings.length} building outlines, ${lots.length} lots, ${internal.length} internal streets`,
);
