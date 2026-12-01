# Decision log (DECISOES.md)

| # | Date | Phase | Decision | Reason |
|---|---|---|---|---|
| D1 | 2026-11-30 | 0 | UI: Preact + @preact/signals | Lightest option with components/JSX; signals give cheap incremental recompute |
| D2 | 2026-11-30 | 0 | Own DXF group-code parser instead of `dxf-parser` | Needs full HATCH boundary support (paths, bulges, edges); small and testable. Will confirm `dxf-parser`'s gap with a test in Phase 1 |
| D3 | 2026-11-30 | 0 | Network gaps closed by *extending undershoots* along the line's own direction (≤ tol), then noding, then pruning short dangles | Snapping an endpoint onto a segment leaves float residue and fails to node (validated: shapely.snap gave 23 faces with line 13 floating) |
| D4 | 2026-11-30 | 0 | Self-intersections of a single network polyline are noded | Line 0 in internas.dxf crosses itself; the "76 m dangle" is actually a 0.535 m overshoot |
| D5 | 2026-11-30 | 0 | Deterministic IDs by sorting rounded centroids (X, then Y) | Idempotence requirement in §4 |
| D6 | 2026-11-30 | 0 | JSTS only inside the Web Worker | Keeps the main bundle small |
| D7 | 2026-11-30 | 0 | Islands = centreline faces, per spec §12 (book p. 93 uses street-edge islands) | Spec is explicit; difference documented in the info dialog |
| D8 | 2026-11-30 | 1 | `dxf-parser` 1.1.2 verified to return **0 entities** for the HATCH files → own parser confirmed (D2) | Tested in a scratch folder |
| D9 | 2026-11-30 | 1 | Units: if the coordinates look like projected metres (magnitude 1e5–2e7, extent 10 m–100 km) but `$INSUNITS` says something else, use metres and warn. Missing header → metres. Per-file override in the upload screen | §1: `$INSUNITS=1` (inches) with UTM coordinates |
| D10 | 2026-11-30 | 1 | Local origin = floor of the global bbox minimum, in whole metres | Exact round-trip on export; small numbers for WebGL/JSTS |
| D11 | 2026-11-30 | 1 | Rings stored open (last ≠ first); "first == last" polylines become `closed` + `closedImplicitly` | Uniform downstream handling; the report can say what happened |
| D12 | 2026-11-30 | 1 | Hatch clockwise edge arcs: angles read as 360 − angle and swept clockwise | DXF convention for `73 = 0`; covered by a test |
| D13 | 2026-11-30 | 1 | OCS: only extrusion (0,0,±1) is handled exactly (X mirrored for −1); other extrusions are projected and warned | Covers real-world 2D drawings |
| D14 | 2026-11-30 | 1 | `dados/` is entirely git-ignored (not only the PDF). A dev-only button loads `./dados/` through the Vite dev server; it is not in the production UI | §11: data is not part of the repository; bundling the example still needs approval |
| D15 | 2026-11-30 | 1 | Deploy base path comes from the repository name (`BASE_PATH=/<repo>/`) in the Actions workflow | No repo name given yet |
| D16 | 2026-11-30 | 1 | Playwright added in Phase 1 (one smoke test, skipped when `./dados` is absent) | The browser extension wasn't available to check the UI by hand |
| D17 | 2026-11-30 | 2 | Cleaned geometry is stored as **MultiPolygon** (`geom: Pt[][][]`) instead of Polygon | Trims, fixes and splits can legitimately leave a feature in several parts; dropping parts would lose area silently |
| D18 | 2026-11-30 | 2 | Polygon booleans use **polygon-clipping** (Martinez); JSTS 2.12 is used only for noding, polygonize, buffer, Douglas–Peucker, validity and distance. Make-valid is our own (node + polygonize + even–odd), like JTS GeometryFixer | JSTS 2.12 has no OverlayNG/GeometryFixer; its old overlay threw TopologyExceptions on the real lots even with snapping; `buffer(0)` drops half of a bow-tie |
| D19 | 2026-11-30 | 2 | All coordinates snapped to a 1 mm grid (local coordinates) before cleaning | Exact node matching for the network graph; robust, reproducible results |
| D20 | 2026-11-30 | 2 | Gap closing: endpoint within `snapTol` → snap to a vertex in range, else extend along its own direction (≤ 2·snapTol), else connect to the nearest point; a 1 cm stub past the target guarantees a node and is pruned silently. An endpoint whose last segment already crosses the network within `maxDangle` is an **overshoot**, left to the dangle pruning | Real data: 4 undershoots (0.344, 0.181, 0.103, 0.002 m) and 2 overshoots (0.463, 0.534 m); §1's "gaps" mixed both because it measured distances only |
| D21 | 2026-11-30 | 2 | Dangle pruning walks whole **branches** (through degree-2 nodes) and removes a branch if its total length < `maxDangle` | A real dead end split into many short edges must not be eaten piece by piece |
| D22 | 2026-11-30 | 2 | Lot "outside the fabric" = ≤ `containTol` of its area inside; partly outside lots are kept and flagged | §4.8 says outside lots are ignored; nothing says to clip partial ones |
| D23 | 2026-11-30 | 2 | A building counts in the island of its lot; without a lot, in the island with its largest overlap | Keeps lot → island → fabric aggregation consistent |
| D24 | 2026-11-30 | 2 | Stable ids: islands `I01…`, lots `L001…`, buildings `B0001…`, ordered by centroid north→south then west→east (rounded to 1 cm) | Readable, deterministic |
| D25 | 2026-11-30 | 2 | Real data, default tolerances: 1 lot (0.88 m² hatch) and 1 building (1.96 m² sliver, the 4th building outside every lot) are removed as spurious → 295 lots, 353 buildings; both appear in the report | Follows the §4 minimum-area and sliver rules |
| D26 | 2026-11-30 | 2 | Vite `optimizeDeps.include` lists the worker's dependencies | Otherwise the dev server re-optimizes on first worker load and reloads the page, wiping the upload form |
| D27 | 2026-11-30 | 2 | GitHub Actions updated to checkout@v7, setup-node@v7, configure-pages@v6, upload-pages-artifact@v5, deploy-pages@v5 | Node 20 deprecation warning on the first deploy |
| D28 | 2026-11-30 | 3 | Heights are stored per building as the value the user typed and its mode (`{mode: 'height'|'levels', value}`); levels and height are derived with the current settings | Changing floor-to-floor later re-derives levels from the original heights instead of from rounded values |
| D29 | 2026-11-30 | 3 | Buildings without a value use `defaultLevels` from Settings (live), and stay flagged "height not provided" | §3: starting value editable in Settings |
| D30 | 2026-11-30 | 3 | Indicators are recomputed in full on the main thread on every height change (O(n) sums, no geometry) | Simpler than incremental bookkeeping, and fast at 5,000 buildings |
| D31 | 2026-11-30 | 3 | The project file stores the parsed input + parameters + heights + settings, not the cleaned result; on open, the cleaning is rerun | The pipeline is deterministic, so ids (and heights keyed by id) match; smaller files, one source of truth |
| D32 | 2026-11-30 | 3 | Heights CSV import: match by id, else by nearest centroid within 1 m (world coordinates); accepts `,` or `;` separators and decimal commas; one import = one undo step | Spreadsheets in PT-BR export `;` and `1,5` |
| D33 | 2026-11-30 | 3 | Box/lasso select buildings whose **centroid** is inside the drawn area; Shift/Ctrl adds | Predictable, cheap |
| D34 | 2026-11-30 | 3 | Island tare T_i = 1 − ΣA_lots/A_island is shown in the islands table; the fabric tare is shown too (≈ 0 because islands are centreline faces, see D7) | §5 optional tare; makes D7 visible |
| D35 | 2026-11-30 | 3 | Re-running the cleaning keeps the heights (keyed by building id) | Ids are stable as long as the same buildings survive the cleaning |
| D36 | 2026-11-30 | 3 | **No fabric tare (T_f) in the interface or the data.** The island tare (vs its lots) stays | With centreline islands T_f is 0 by construction; the book's T_f is the street area between island edges (p. 93), so showing it would be misleading. Replaces the fabric part of D34 (user decision) |
| D37 | 2026-11-30 | 3 | External network drawn dashed | Closer to the book's figures, where the edge network is shared with the neighbouring fabrics (user request) |
| D38 | 2026-11-30 | 3 | Problems markers: on in the report, off by default on the main screen (separate layer visibility per screen) | User decision |
| D39 | 2026-11-30 | 4 | Indicator colours: **viridis** (sequential, colourblind-safe); null indicator (A = 0) in neutral grey. Domain = observed range of the selected indicator at the selected aggregation, or user min/max; values outside are clamped. Same scale object for 2D, 3D and legend | §7.1 |
| D40 | 2026-11-30 | 4 | Buildings: grey **light = low, dark = high**, with a thin white outline (2D) | Tall buildings usually sit in high-FSI lots (yellow end of viridis) → dark on yellow; low buildings in low lots → light on purple. The outline separates them in the mixed cases |
| D41 | 2026-11-30 | 4 | Building grey by levels (default) or by height in metres, switchable | Height mode users think in metres |
| D42 | 2026-11-30 | 4 | 3D: one merged mesh for all buildings (per-vertex colours for selection), one per flat layer; triangle → feature id map for picking; render on demand; z = up; lots +5 cm, outlines +12 cm, network +18 cm over the islands (no z-fighting); no shadows | Performance at thousands of buildings; shadows not needed (user decision) |
| D43 | 2026-11-30 | 4 | three.js is lazily loaded with the 3D view (separate ≈ 600 kB chunk) | First load stays ≈ 200 kB |
| D44 | 2026-11-30 | 4 | Buildings with height 0 (0 levels) are drawn 20 cm tall in 3D so they remain visible and pickable; their GFA is still 0 | §3 rule kept for the numbers |
