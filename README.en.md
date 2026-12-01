# Spacematrix Web

[Versão em português](README.md) · **App:** https://apass0s.github.io/spacematrix-web/

In-browser analysis of urban fabric density with the **Spacematrix** method (Berghauser Pont & Haupt): **FSI**, **GSI** and **network density N**, with the derived indicators **L**, **OSR** and **tare**, at **lot**, **island** and **fabric** level. From four DXF files, the app fixes geometry and topology automatically, computes the indicators, shows 2D and 3D maps and the Spacemate diagram, and has a design tool that generates new buildings for an island.

**Privacy:** everything runs in your browser. Files are never sent to a server.

> This tool is independent work, not affiliated with the authors or the publisher of the book.

## How to use

1. **Load the four DXF files** (drop all four at once, or pick each one): buildings, lots, external streets and internal streets. Files are recognised by name (`edif…`/`build…`, `lote…`/`lot…`, `extern…`, `intern…`/`vias…`/`street…`); otherwise choose each file's role. Change the unit if the DXF header is wrong.
2. **Correction report:** check what was fixed (list, "Problems" map layer, JSON/CSV). If needed, change the tolerances and rerun. Click **Accept and analyse**.
3. **Heights:** select buildings (click, Shift/Ctrl+click, box, lasso, "all in lot/island", "no height") and enter the **height (m)** or the **number of levels**. Undo/redo with Ctrl+Z / Ctrl+Y. A CSV `id, cx, cy, altura, pavimentos` can be imported/exported.
4. **Maps and Spacemate:** choose the indicator (FSI | GSI), the aggregation (lot | island) and the view (2D, 3D, 2D + 3D, Spacemate). Selecting a lot highlights lot → island → fabric in the Spacemate. k-means clustering (exploratory) can colour the Spacemate and the maps.
5. **Proposal:** in the "Proposal" scenario, choose an island, set the general island settings (GSI_max, FSI_max, L_max, minimum front setback and slicing into blocks) and, when a lot needs to differ from the others, specific settings for it (actual GSI, FSI and L, setback and slicing); generate one or more proposals. Compare with the existing state and export as DXF or GeoJSON.
6. **Project:** save in the browser or download a `.json` file (parsed geometry, parameters, heights, proposals).

The **ⓘ** buttons explain every indicator and feature, with the book's page numbers.

## DXF conventions

| File             | Expected content                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buildings        | Footprints as `HATCH` (polyline or edge boundaries: lines, arcs, ellipses, splines) or closed polylines. Inner boundaries (courtyards) become holes by containment. |
| Lots             | Same.                                                                                                                                                               |
| External streets | The **fabric outline** on the **centreline** of the bounding streets: one closed polyline ("not closed" with first vertex = last is accepted).                      |
| Internal streets | **Centrelines** of the internal streets: `LINE`, `LWPOLYLINE`, `POLYLINE`, `ARC`, `SPLINE`.                                                                         |

- ASCII DXF (not binary). Blocks (`INSERT`) are expanded; with more than one layer, a layer filter appears.
- **Units:** if `$INSUNITS` is missing, or the coordinates look like UTM metres but the header says otherwise, metres are used with a warning. Each file has a unit selector (m, cm, mm, ft, in).
- Coordinates are shifted to a **local origin** (the corner of the bounding box, in whole metres), which is added back on export.
- Arcs and bulges become vertices every 5°.

## Cleaning parameters

| Parameter               | Default         | Effect                                                                                                              |
| ----------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------- |
| Snap tolerance          | 0.5 m           | Line ends within this distance of the network are connected (closes gaps).                                          |
| Max. dangle to remove   | 1.0 m           | Shorter dead-end branches are errors and are removed; longer ones are real dead-end streets and count in Σl_i.      |
| Minimum area            | 1 m²            | Smaller polygons, parts and faces are spurious.                                                                     |
| Sliver threshold        | 0.2 m           | Area/perimeter below this (≈ half the width): removed.                                                              |
| Containment tolerance   | 5 %             | Share of the area allowed outside the container.                                                                    |
| Distance to nearest lot | 2 m             | A building outside every lot goes to the nearest lot within this distance; otherwise it counts for the island only. |
| Simplification          | 0.01 m          | Douglas–Peucker for duplicate and collinear vertices.                                                               |
| Duplicate IoU           | 0.95            | Polygons with intersection/union above this are duplicates.                                                         |
| Lot overlap             | shared boundary | The overlapping piece goes to the lot sharing more boundary with it (or to the larger lot).                         |
| Building overlap        | trim            | Trim the smaller one, or merge both.                                                                                |
| Lot across islands      | whole           | Assign whole to the majority island (and flag it), or split along the network.                                      |

Cleaning is **deterministic**: the same input and parameters give the same ids (I01…, L001…, B0001…, ordered north→south, west→east) and results.

## Formulas

For each aggregation _x_ (lot, island, fabric):

- **GSI** = B / A (B = Σ footprints)
- **FSI** = F / A (F = Σ footprint × levels)
- **L** = FSI / GSI (undefined if GSI = 0)
- **OSR** = (1 − GSI) / FSI (undefined if FSI = 0)
- **Island tare** T = 1 − Σ A_lots / A_island
- **N_f** = (Σl_i + Σl_e / 2) / A_f (fabric only), in m/m² and m/ha (× 10,000)

Levels from height: ⌊height / floor-to-floor⌋ (3 m by default); below one floor counts 0 (option "count as 1").

## Limitations

- F = footprint × levels (no setbacks between floors, mezzanines or basements; the book uses NEN 2580).
- The network is treated as **centrelines**: islands include half the street width and Σ A_islands = A_fabric. In the book the island ends at the street edge, so island GSI/FSI here are lower, and the fabric tare is not shown (it would always be 0).
- Buildings without a lot count for the island and the fabric, not for any lot. Buildings over several lots count in full for the lot holding most of them.
- k-means clustering is **exploratory** and does not correspond to the book's "urban fabric types".
- Design tool: one building per lot, no side/rear setbacks, height limits or regulations.
- Binary DXF is not supported; extrusions not along Z are projected onto the plane.

## Run locally

Requires Node.js 20 or newer.

```bash
npm i
npm run dev          # http://localhost:5173
npm test             # unit tests (Vitest)
npm run e2e          # end-to-end tests (Playwright; put data in ./dados for the real-data tests)
npm run e2e:live     # checks the published site (needs ./dados)
npm run lint
npm run build        # builds dist/
```

For the real-data tests and the "Load development data" button (only in `npm run dev`), put the four DXF files in `./dados/`. That folder is not committed.

## Publish (GitHub Pages)

The workflow `.github/workflows/deploy.yml` runs lint, tests and the build on every push to `main` and publishes `dist/` to GitHub Pages. In the repository: **Settings → Pages → Source: GitHub Actions**. The base path comes from the repository name (`BASE_PATH=/<repo>/`).

## Reference

Berghauser Pont, M., & Haupt, P. (2023). _Spacematrix: Space, density and urban form_ (Rev. ed.). nai010 publishers. ISBN 978-94-6208-539-8.

The method was first published in the 1st edition (NAi Publishers, 2010). The book is not part of this repository.

## Author

Aderson Passos — LInA-UFC (Laboratório de Modelagem da Informação — Information Modelling Laboratory, Federal University of Ceará).

## Licence

Code under the [MIT](LICENSE) licence. The DXF data and the book are not part of the repository. Design decisions: [DECISOES.md](DECISOES.md).
