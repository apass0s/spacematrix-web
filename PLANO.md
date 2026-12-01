# Spacematrix Web — Phase 0 plan

## 1. Findings from `./dados/`

Measured independently with a scratch Python/Shapely script, which mirrors `scripts/inspect-dxf.mjs`. The Node script itself waits on Node.js being installed (see §6).

| File            | Result                                                                                                                                                                                                                                                     | vs PROMPT §1 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| edificacoes.dxf | AC1018, $INSUNITS=1, 354 HATCH, layer `0`, SOLID, 1 PolylinePath each, **no bulges**, no edge paths, all valid. Footprint **42,377.7 m²**. Overlaps **24.9 m²** over 19 pairs. **4** buildings outside every lot, at distances 0.69 / 1.56 / 2.56 / 4.86 m | ✔            |
| lotes.dxf       | 296 HATCH, same conventions, all valid. Area **209,842.7 m²**. Overlaps **114.5 m²** over 101 pairs. Every lot lies ≥ 97% inside one island                                                                                                                | ✔            |
| externas.dxf    | 1 LWPOLYLINE, 73 vertices, `closed=False`, first == last. Area **325,979.2 m²**, perimeter **3,321.3 m**                                                                                                                                                   | ✔            |
| internas.dxf    | 17 LWPOLYLINE, **3,809.3 m**. Endpoint gaps 0.345, 0.002, 0.462, 0.103, 0.181 m. Buffer(0.5) ∩ lots = **66.1 m²**                                                                                                                                          | ✔            |
| Containment     | 73 buildings have < 95% of their area in a single lot (they straddle lot lines). Σ lots / A_f = 0.644                                                                                                                                                      | info         |

### ⚠ Discrepancy: 24 islands, not 21

- Line 0 of `internas.dxf` is **one self-intersecting polyline** (6 vertices, 663 m). Its last segment (76 m) **crosses its own segment 1 and overshoots it by 0.535 m**. It is not a dead end.
- A check that measures endpoint gaps only against _other_ lines reports this end as 76 m from the network. That is probably where the "≈ 76 m dangle" came from.
- With correct noding, every cleaning variant I tried gives **24 faces**:
  - extend undershoots ≤ 0.5 m;
  - node, including self-intersections;
  - prune dangles < 1 m.
- In that result, Σ areas = A_f exactly, all faces are ≥ 1,542 m² with compactness > 0.5 (no slivers), and l_i ≈ 3,810 m.
- `shapely.snap` alone gives 23, because line 13 fails to attach.
- Plot of the 24 faces: see the image referenced in the chat summary.

## 2. Book notes (printed pages; PDF page ≈ ⌊printed/2⌋ + 3, two-page spreads)

| Concept                                                                        | Printed page |
| ------------------------------------------------------------------------------ | ------------ |
| Network density (concept)                                                      | 86–88        |
| Four variables; base land area A; lot / island / fabric / district definitions | 89–93        |
| Network length l (internal vs external, half of the external)                  | 94           |
| Gross floor area F                                                             | 94           |
| Footprint B                                                                    | 95           |
| N, FSI, GSI (formulas 1–3)                                                     | 96           |
| L, OSR, Tare (formulas 4–6)                                                    | 97           |
| Spacematrix representation                                                     | 99           |
| Scale and variation                                                            | 101          |
| Intrinsic properties of the island                                             | 113          |
| Intrinsic properties of the urban fabric                                       | 127          |
| Urban fabric types                                                             | 133          |
| Derivation of formulae                                                         | 231          |

**Note:** the book draws island borders at the edge of the public street (p. 93), so the network area is tare between island and fabric. The spec (§1, §12) uses **centreline faces** instead, so Σ A_island = A_f. Consequences:

- the fabric-level tare is always 0;
- island GSI/FSI come out lower than the book's.

I'll implement the spec as written and document it in the "Aggregation" info dialog.

## 3. Architecture

```
UI thread (Preact + signals)                    Worker (Comlink)
───────────────────────────                     ────────────────────────────
Upload / Report / Main screen                   parseDxf(files)      → raw geometry
2D: Canvas2D + d3-zoom + Flatbush picking       clean(raw, params)   → Fabric, Islands, Lots, Buildings, log
3D: three.js (merged ExtrudeGeometry)           [JSTS + Flatbush]
Spacemate: D3 SVG                               design(island, params, seed) → proposal footprints
State store (signals): fabric, heights,
  selection, scenario, undo stack
Indicators + k-means (main thread: cheap, incremental)
Persistence: IndexedDB (idb-keyval) + JSON download
```

- **Geometry crosses the worker boundary as flat `Float64Array` rings** (transferable), already shifted to the local origin. JSTS lives only in the worker, which keeps the main bundle small.
- **Indicators run on the main thread.** They are sums over precomputed `footprint`, `lotId` and `islandId`, so editing heights never reruns the cleaning (§5).
- **Determinism:**
  - IDs come from sorting by rounded centroid (X, then Y): `I01…`, `L001…`, `B0001…`;
  - seeded PRNG (mulberry32);
  - no `Math.random`.

### Network cleaning algorithm (validated in Phase 0)

1. Close almost-closed rings.
2. **Extend undershoots:** each endpoint within `tol` of another line (or of a non-adjacent part of its own line) is extended along its own direction by 2·tol.
3. Node everything with JSTS `UnaryUnionOp`. This also splits self-intersections.
4. Iteratively prune dangles shorter than `maxDangle`. This removes the overshoots created in step 2 and the real 0.535 m overshoot.
5. Clip to the fabric and polygonize.
6. Merge faces smaller than `minArea` into the neighbour with the longest shared edge.
7. l_i = length of the remaining internal edges, including kept long dangles.

## 4. Stack and why

| Concern       | Choice                                                        | Why                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build         | Vite 5 + TypeScript strict                                    | As specified; fast; `base: '/spacematrix-web/'`                                                                                                                                                   |
| UI            | **Preact 10 + @preact/signals** (~5 kB)                       | Components and JSX for panels, tables and modals, without Svelte's compiler or React's weight. Signals give fine-grained updates when a height changes                                            |
| DXF           | **Own parser** (`src/dxf/`)                                   | Data uses only HATCH/PolylinePath + LWPOLYLINE. `dxf-parser` has weak or no HATCH boundary support (to confirm in Phase 1 with a test). A group-code parser is about 400 lines and fully testable |
| Geometry      | **jsts** 2.x                                                  | Polygonizer, noding, buffer, overlay, `GeometryFixer`                                                                                                                                             |
| Spatial index | **flatbush**                                                  | Static, fast, tiny; rebuilt when the geometry changes                                                                                                                                             |
| 2D            | Canvas2D + **d3-zoom**                                        | As specified                                                                                                                                                                                      |
| 3D            | **three** + OrbitControls                                     | Merged `BufferGeometry` per layer; picking via `faceIndex → id` map                                                                                                                               |
| Charts        | **d3-selection/scale/axis/scale-chromatic** (modular imports) | Spacemate, legends, silhouette chart                                                                                                                                                              |
| Worker RPC    | **comlink**                                                   | Typed, tiny                                                                                                                                                                                       |
| Storage       | **idb-keyval**                                                | IndexedDB in one line                                                                                                                                                                             |
| Tests         | Vitest (+ jsdom where needed), Playwright (1 E2E)             | As specified                                                                                                                                                                                      |
| Lint          | ESLint (typescript-eslint) + Prettier                         | As specified                                                                                                                                                                                      |

## 5. File tree (target)

```
spacematrix-web/
├─ .github/workflows/deploy.yml
├─ index.html  vite.config.ts  tsconfig.json  package.json  .gitignore  LICENSE (MIT)
├─ README.md  README.en.md  DECISOES.md  PLANO.md  PROMPT.md
├─ scripts/inspect-dxf.mjs
├─ dados/                    (dev only; *.pdf git-ignored; DXF bundling pending approval)
├─ src/
│  ├─ main.tsx  app.tsx  store/ (signals: data, selection, scenario, undo)
│  ├─ i18n/ pt-BR.json  en.json  index.ts (t(), Intl formatters)
│  ├─ dxf/ reader.ts (group codes) entities.ts (HATCH, LWPOLYLINE, POLYLINE, LINE, ARC, SPLINE, INSERT) bulge.ts units.ts
│  ├─ geom/ jsts.ts (wrappers) ring.ts (orient, simplify) index.ts (flatbush helpers)
│  ├─ clean/ normalize.ts polygons.ts overlaps.ts network.ts islands.ts containment.ts report.ts params.ts
│  ├─ indicators/ compute.ts (lot/island/fabric, N, L, OSR, T)
│  ├─ cluster/ kmeans.ts silhouette.ts
│  ├─ design/ generate.ts (GSI/L/FSI rule, offset bisection, courtyard)
│  ├─ io/ project.ts heightsCsv.ts exportDxf.ts exportGeoJson.ts
│  ├─ worker/ pipeline.worker.ts
│  ├─ ui/ Upload, Report, Sidebar, HeightEditor, DataTable, InfoButton, Legend, Header…
│  └─ views/ Map2D.tsx Map3D.tsx Spacemate.tsx
└─ tests/ unit/*.test.ts  fixtures/ (synthetic DXF strings)  real-data.test.ts (skips if dados/ absent)  e2e/
```

## 6. Risks and mitigations

| Risk                                                                                                                           | Mitigation                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| **Node.js is not installed on this machine**, so I can't scaffold or run anything                                              | Needs your go-ahead: `winget install OpenJS.NodeJS.LTS` (or you install it)                           |
| **Project lives in OneDrive**: `node_modules` (~200 MB, tens of thousands of files) will sync and may lock files during builds | Move to e.g. `C:\dev\spacematrix-web`, or pause sync / mark `node_modules` "free up space". Your call |
| JSTS: large (~400 kB), no official TS types, deep import paths                                                                 | Worker-only; thin typed wrapper `geom/jsts.ts`; local `.d.ts`                                         |
| Robustness of JSTS noding with near-collinear segments                                                                         | Local origin + snap-rounding `PrecisionModel` (1 mm grid) before noding                               |
| Self-intersecting network polylines (line 0)                                                                                   | Explicitly tested; noding splits them                                                                 |
| 73 buildings straddle lot lines                                                                                                | Majority-share assignment (§4.8) + flag; optionally "split by lot" later                              |
| Spec's 21-island count vs 24 measured                                                                                          | **Question 1 below**                                                                                  |
| Performance at 5k buildings: pairwise overlaps                                                                                 | Flatbush candidate pairs only; O(n log n)                                                             |
| Bundled example DXFs are your data                                                                                             | Not bundled unless you approve (Phase 1 question)                                                     |

## 7. Phase deliverables

As in PROMPT §13. Each phase ends with `npm test`, `npm run build` and a `npm run dev` recipe.
