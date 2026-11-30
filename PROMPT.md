# Prompt for Claude Code — "Spacematrix Web": urban fabric density analyzer

> How to use: put this file at the root of your project folder (e.g. `spacematrix-web/PROMPT.md`), with your files in `spacematrix-web/dados/` (`edificacoes.dxf`, `lotes.dxf`, `externas.dxf`, `internas.dxf`, `Spacematrix_eBook.pdf`). Open Claude Code in that folder and say: "Read PROMPT.md and follow it. Start with Phase 0." Approve each phase before it moves to the next.

---

## 0. Role and goal

You are building a **static, in-browser web application** that will be published on **GitHub Pages**. It reads an urban fabric from four DXF files that the user uploads, fixes geometric and topological defects automatically, and runs **Spacematrix density diagnostics**: FSI, GSI and network density N. It shows the results in a 2D map, a 3D map and a Spacemate diagram, and it has a design tool that generates new buildings for a selected island.

- **Interface language:** Brazilian Portuguese by default, with a **PT-BR / EN** switch. Keep all UI strings in i18n dictionaries (`src/i18n/pt-BR.json`, `src/i18n/en.json`). No hard-coded text.
- **No backend.** All processing runs on the client. The user's files never leave the browser.
- **The user supplies the DXF files** through a file picker or drag-and-drop. The files in `./dados/` are only for development and tests.
- The theory comes from the book in `./dados/Spacematrix_eBook.pdf`. Read the parts you need, listed in §9. **Do not copy the PDF into the repository, the build or the deployed site.** It is copyrighted material. Add `dados/*.pdf` to `.gitignore`. Reference the book; do not redistribute it.

Work in **phases** (§13). At the end of each phase, stop, summarise what you did, and wait for my approval.

---

## 1. What we already know about the input data (measured by me)

Use these facts. Also write **automated tests** that load the files in `./dados/` and check the expected values (with tolerances).

| File | DXF version | Units ($INSUNITS) | Entities | Notes |
|---|---|---|---|---|
| `edificacoes.dxf` | AC1018 (R2004) | 1 → declared as inches, **but the coordinates are UTM in metres** | 354 `HATCH`, layer `0`, pattern `SOLID`, boundary type `PolylinePath` | Total footprint ≈ 42,378 m². 4 buildings fall outside every lot. Overlaps between buildings ≈ 25 m² in total |
| `lotes.dxf` | AC1018 | 1 | 296 `HATCH`, layer `0`, `SOLID`, `PolylinePath` | Total area ≈ 209,843 m². Overlaps between lots ≈ 114 m² in total |
| `externas.dxf` | AC1018 | 1 | 1 `LWPOLYLINE`, 73 vertices | **Not flagged as closed** (`closed=False`), but the first vertex equals the last. Area ≈ 325,979 m², perimeter ≈ 3,321 m |
| `internas.dxf` | AC1018 | 1 | 17 `LWPOLYLINE` | Total length ≈ 3,809 m. One line has a real **dangle** of ≈ 76 m (a dead-end street). Several endpoints have **gaps of 0.1–0.5 m** to the rest of the network. Small **overlaps** of the lines onto the lots (≈ 66 m² with a 0.5 m buffer) |

- Coordinates are about X ≈ 686,500–687,460 and Y ≈ 9,475,380–9,476,100. That is UTM, very likely **SIRGAS 2000 / UTM zone 24S (EPSG:31984)**, in Fortaleza-CE.
- **Treat the units as metres** when $INSUNITS is missing or doesn't match the size of the coordinates. Add a unit override in the UI (m / cm / mm / ft) and a warning when the file's header doesn't make sense.
- **Precision:** UTM coordinates have large magnitudes, which causes `float32` problems in WebGL and loses precision in geometry operations. **Subtract a local origin** (the minimum of the bounding box, or its centre) from every coordinate right after reading the file. Store that origin for exports.
- Polygonizing the external outline together with the internal lines (after snapping) gives **21 islands**. Their areas add up to the fabric area (the islands tile the fabric; the lines act as centrelines). Use **21 ± 0** as the expected value in the tests after cleaning.

Don't let the code depend on these specific numbers. It must work with any fabric that follows the same conventions.

---

## 2. Suggested tech stack (justify any change)

- **Vite + TypeScript** (strict). Build to `dist/` with `base` set for GitHub Pages. Deploy through **GitHub Actions** (`.github/workflows/deploy.yml` using `actions/deploy-pages`).
- **UI:** plain TypeScript with light components, or **Svelte** or **Preact**. Choose whichever is lightest and explain why. Responsive layout, keyboard-accessible, with good contrast.
- **DXF parsing:** check whether `dxf-parser` (npm) reads `HATCH` boundaries correctly (`PolylinePath` with bulges, and `EdgePath` with LINE/ARC/ELLIPSE/SPLINE edges). If it doesn't, **write your own small parser** for the group codes you need (HATCH: 91, 92, 72, 73, 93, 10/20, 42, 11/21, 40, 50/51, 97, 98; LWPOLYLINE: 90, 70, 10/20, 42; LINE; POLYLINE/VERTEX). Support:
  - Hatches with **several boundary paths**, sorted into an outer ring and holes (courtyards) by containment. Don't rely on the flags alone.
  - **Bulges** (arcs) turned into vertices with an adjustable angular tolerance.
  - `LINE`, `LWPOLYLINE`, `POLYLINE`, `ARC`, `SPLINE` in the network files.
  - `INSERT` blocks (expand them recursively) and every layer (show a layer filter if there is more than one).
- **Geometry:** **JSTS** (JTS port) for `polygonize`, `snap`, `buffer(0)`, `union`, `intersection`, `difference`, `isValid` and `GeometryFixer`. Use **Turf** or **Flatbush** only if they help (spatial index). Use a **spatial index** (Flatbush or RBush) for every overlap test.
- **2D map:** Canvas 2D (or SVG for small fabrics) with pan and zoom (d3-zoom), picking through the spatial index, and lasso/box selection.
- **3D map:** **three.js** with `ExtrudeGeometry` (or merged geometry / instancing for performance), `OrbitControls`, and picking with a `Raycaster`.
- **Spacemate:** **D3** (SVG).
- **Web Worker** for parsing, cleaning and analysis, so the UI doesn't freeze. Show progress.
- **Tests:** Vitest for the geometry and indicators. Playwright for a simple end-to-end test with the files in `./dados/`.

---

## 3. Data model

```ts
type Building = { id; geom: Polygon; footprint: number; heightMode: 'height'|'levels';
  height?: number; levels: number; lotId: string|null; islandId: string|null; flags: string[] }
type Lot      = { id; geom: Polygon; area: number; islandId: string|null; buildingIds: string[]; flags: string[] }
type Island   = { id; geom: Polygon; area: number; lotIds: string[]; flags: string[] }
type Fabric   = { geom: Polygon; area: number; lInternal: number; lExternal: number }
type Scenario = 'existing' | 'proposal'
```

- **Height ↔ levels:** in height mode, `levels = Math.floor(height / floorToFloor)`, where `floorToFloor = 3.0 m` by default (editable in Settings). In levels mode, the implied height (`levels × floorToFloor`) is used for the 3D view.
  - If `height < floorToFloor`, levels = 0 and the GFA is 0. **Show a warning** and offer "count as 1 level" as an option, off by default to follow the rule exactly.
  - Starting value for all buildings: **1 level** (editable in Settings). Imported buildings are flagged "height not provided" until the user edits them.
- **Gross floor area** of a building = `footprint × levels`. Note this simplification (no setbacks between floors) in the info dialog.

---

## 4. Cleaning and correction pipeline (topology)

Run this automatically after upload. Every step must be **parameterised** (tolerances in metres, editable in the "Correções" / "Corrections" panel), **logged** (a report with what was changed, plus counts), and **visualised** (a "Problemas" / "Problems" layer on the 2D map with markers for each fix).

**Global parameters** (suggested defaults): snap tolerance `0.5 m`; maximum dangle length to remove `1.0 m`; minimum spurious polygon area `1 m²`; sliver threshold (area/perimeter ratio) `0.2 m`; containment tolerance `5%` of the area.

1. **Normalisation:** subtract the local origin, apply the unit scale, remove duplicate and collinear vertices (Douglas–Peucker with a tiny tolerance, ~1 cm), close rings whose first and last vertices match or nearly match (the `externas.dxf` case), and enforce orientation (outer ring CCW, holes CW).
2. **Polygon validity:** `isValid`. If invalid, apply `GeometryFixer` or `buffer(0)` and split self-intersections. Keep only parts with area above the minimum.
3. **Spurious and duplicate hatches:** remove exact or near duplicates (IoU > 0.95), tiny hatches, and slivers. When a hatch contains a smaller one of the same type, check whether it is a hole and treat it that way.
4. **Overlaps between lots:** detect the overlaps pairwise. Hand each overlapping piece to the lot with the larger share of shared boundary, or to the larger lot (configurable). This makes the lots a partition with no double-counting.
5. **Overlaps between buildings:** merge or trim (`difference`) so footprint isn't counted twice. Report adjacent buildings that only touch.
6. **Network:** join `externas` and `internas`.
   - Snap endpoints to vertices and segments within the tolerance. This **closes gaps** of 0.1–0.5 m.
   - Cut **overshoots**: pieces that cross the external outline or another line by less than the tolerance.
   - Node the network (split at intersections).
   - Find **dangles**. Remove those shorter than the threshold as errors. Keep longer ones (such as the ≈ 76 m dead-end street) and **count them in l_i**, because they are real network.
   - Mark everything in the report.
   - Parts of the internal network outside the fabric polygon are clipped.
7. **Islands:** `polygonize` the noded network. Keep the faces inside the fabric and drop tiny faces (merge them into the neighbour with the longest shared edge). Assign stable IDs (for example, sorted by centroid).
8. **Containment** (by **largest share of overlapping area**, not by centroid alone):
   - **lot → island:** the island holding the largest share of the lot's area. If a lot is split across islands by more than the tolerance, offer two options: "split the lot along the network" or "assign it whole to the majority island" (default: assign whole, flag it).
   - **building → lot:** same rule. A building outside every lot (4 cases in the data) goes to the **nearest lot within X m** (default 2 m). If none is close enough, it goes to the island that contains it, as "building without lot". It counts for the island and the fabric but not for any lot. Flag it.
   - Lots or buildings outside the fabric are ignored and reported.
9. **Correction report:** a modal and a downloadable JSON/CSV listing each fix (type, ID, before/after, metres or m² changed). Include a "Rerun with other tolerances" button.

Make the pipeline **idempotent** and **deterministic**: same input and same parameters give the same IDs and the same results.

---

## 5. Indicators (follow the definitions exactly)

Let `x ∈ {lote, ilha, tecido}` (lot, island, fabric).

- **GSI_x = B_x / A_x**, where `B_x` is the sum of the footprints of the buildings in aggregation x.
- **FSI_x = F_x / A_x**, where `F_x` is the sum of the gross floor area (footprint × levels) of the buildings in aggregation x.
- **N_f = [ Σ l_i + ( Σ l_e / 2 ) ] / A_f** (fabric only), where:
  - `l_i` = length of the internal network after cleaning.
  - `l_e` = length of the external network (perimeter).
  - `A_f` = area of the fabric polygon.
  - Show it in **m/m²** and in **m/ha** (×10,000).
  - Show the parts `Σl_i`, `Σl_e` and `A_f` in the tooltip.
- **Areas:**
  - `A_lote` = cleaned lot area.
  - `A_ilha` = island face area.
  - `A_tecido` = area of the external polygon. This equals the sum of the islands, because the network is treated as centrelines. Verify this in a test.
- **Derived indicators** (show them in tooltips and in the table, following the book): `L = FSI/GSI` (average number of levels) and `OSR = (1 − GSI)/FSI` (spaciousness). Optionally, tare `T_i = 1 − ΣA_lotes/A_ilha` for islands.
- **Edge cases:** if A = 0, discard and flag. If FSI = 0, OSR is undefined, so show "—".
- Recompute everything incrementally when heights change (no need to rerun the cleaning).

---

## 6. Height editing (existing scenario)

- **Mode selector:** "Altura (m)" / "Height (m)" or "Nº de pavimentos" / "Number of levels".
- **Single selection:** click a building in the 2D or 3D map to open a side panel with the field.
- **Multiple selection:** Shift/Ctrl+click, a **box/lasso**, "select all in lot / island", and a filter "buildings with no height set". Apply one value to all selected buildings at once.
- **Undo/redo** (Ctrl+Z / Ctrl+Y).
- Show the number of buildings selected.
- **Import/export heights:** CSV with `id, cx, cy, altura, pavimentos`, matched by ID or by centroid. **Save/load the project** as JSON with geometry, parameters, heights and proposals, kept in the browser's `IndexedDB` and downloadable.

---

## 7. Visualisations

### 7.1 2D map
- **Buildings:** a grey scale by height or levels. Light = low, dark = high, or the reverse; pick the one with the best contrast against the colour scale.
- **Lots or islands coloured** by the selected indicator. Two **selectors**:
  - Indicator: **FSI | GSI**
  - Aggregation: **Lote | Ilha** (Lot | Island). When "Lote" is chosen, the lots are coloured and the islands are shown as outlines only. When "Ilha" is chosen, the reverse.
- **Colour scale:** sequential and colourblind-safe (e.g. viridis or cividis). Domain: fixed to the observed range or set by the user (min/max fields), and the same in 2D and 3D.
- **Legends:** (a) a grey-scale bar for height/levels; (b) a colour bar for FSI or GSI. **Above the legends**, a text block with **the fabric's FSI or GSI (matching the current setting)** and the **network density N_f**. Example: `Tecido — FSI: 1,24 · N: 0,021 m/m² (210 m/ha)`.
- **Number formatting:** follow the language. PT-BR uses a decimal comma, EN a decimal point (`Intl.NumberFormat`).
- Tooltip on hover (ID, area, GSI, FSI, L, OSR). Click selects. A "Fit to view" button. Optional north arrow and scale bar.

### 7.2 3D map
- Same selectors, scale and legends as the 2D map.
- **Buildings extruded to their real height, all one neutral colour** (the height is shown by the shape). Lots and islands are flat surfaces coloured at z = 0, with a small z-offset to avoid z-fighting.
- Orbit, pan and zoom. Soft shadows (optional). Picking a building or lot works the same as in 2D, and the 2D and 3D selections stay **in sync**.
- Optional 2D/3D split view.

### 7.3 Spacemate (GSI × FSI)
- X axis = **GSI** (0–1). Y axis = **FSI** (0 up to max(observed, user-set)).
- **Lots = circles (•), islands = squares (■), fabric = one triangle (▲).**
- Optional background lines, as in the book: **isolines of L** (rays through the origin, FSI = L·GSI, for L = 1, 2, 3, 4, 5, 6, 8, 10, 15…) and **isolines of OSR**, with labels.
- **Selection:** when a lot is selected in the 2D/3D map (or a point in the Spacemate), highlight **the lot's point, the point of its island and the fabric's point**, and draw a **thick line lot → island → fabric**. The other points are dimmed. Clicking an island point highlights the island → fabric.
- **Colour by clustering:** **k-means** with **k chosen by the user** (slider, 2–8). Settings:
  - Clustering space: (GSI, FSI) normalised (z-score or min-max). Optionally add L and OSR.
  - Population: "lots and islands together" or "separate" (default: separate, with independent k values, because the scales differ).
  - **k-means++** initialisation with a **fixed seed** (reproducible) and several restarts.
  - A **"Sugerir k" / "Suggest k"** button using the **silhouette coefficient** and the elbow method, shown in a small chart.
  - Use the **same cluster colours in the 2D/3D maps** as an optional extra colour mode ("Cor: indicador | cluster").
  - A cluster table (centroid, n, mean GSI/FSI/L/OSR).
- Export the Spacemate as **SVG/PNG** and the data as **CSV**.

---

## 8. Design tool ("Cenário: Existente | Proposta" / "Scenario: Existing | Proposal")

- A **scenario selector** in the header. "Existente" (Existing) shows everything above. "Proposta" (Proposal) turns on the design panel.
- **Choose an island** on the map or from a list.
- **Parameters** for the lots of that island:
  - `GSI_max` (slider 0–1)
  - **GSI randomiser** (on/off) + **seed** (slider/integer) + `GSI_min` (default 0.1 × GSI_max, editable; this is my assumption so that no lot is left empty — tell me if you'd do it differently)
  - `L_max` (maximum levels, integer)
  - `FSI_max`
- **Algorithm for each lot** (deterministic for a given seed; use a seeded PRNG such as mulberry32 or sfc32 and the lot ID as a sub-seed):
  1. `g0 = randomiser ? uniform(GSI_min, GSI_max) : GSI_max`
  2. `L = min(L_max, ceil(FSI_max / g0))`
  3. If `g0 × L ≥ FSI_max`, then `g = FSI_max / L` (the footprint shrinks a little so that **FSI equals FSI_max exactly** with a whole number of levels, still with g ≤ GSI_max). Otherwise `g = g0`, and the FSI stays at `g0 × L_max` (**limited by the levels**). Flag the lot as "limitado por L_max" (limited by L_max).
  4. **Generate the footprint** with area `g × A_lote`: apply an inward offset (negative `buffer`) to the lot polygon, using **bisection on the offset distance** until the area matches within 0.5%. If the offset splits the polygon, keep the largest part and readjust. Optional: a minimum front setback (default 0) and a "courtyard block" shape (outer ring minus inner offset) as an alternative typology.
  5. Buildings get `levels = L` and `height = L × floorToFloor`.
- The proposal **replaces** the existing buildings **only on that island**. The other islands keep the existing scenario. Recompute FSI/GSI for lots, the island and the fabric. N_f doesn't change.
- **Comparison:** the Spacemate shows the proposal points and the existing ones as **ghost points** (outline only), with arrows "existing → proposal" for the island and the fabric. A summary table showing Δ GSI, Δ FSI and Δ GFA.
- Several proposals can be saved per island and switched between. Export the proposal as **DXF** (HATCH or LWPOLYLINE with the height in an attribute or extended data, plus the local origin added back) and as **GeoJSON** (EPSG:31984 configurable).

---

## 9. Info dialogs and references (Spacematrix)

Read `./dados/Spacematrix_eBook.pdf`. It is the **revised and extended edition** (nai010 publishers, 2023, ISBN 978-94-6208-539-8). Use mainly **Chapter 3, "Multivariable Density: Spacematrix"**: Network Density; Base Land Area (A); Network Length (l); Gross Floor Area (F); Built Area/Footprint (B); Basic Indicators N, FSI, GSI; Derived Indicators L, OSR, T; Representation of Density — Spacematrix; Scale and Variation. Also look at **Chapter 4** (Intrinsic Properties of the Island / of the Urban Fabric; Urban Fabric Types).

- Add **"ⓘ" buttons** next to: each indicator (FSI, GSI, N, L, OSR, T); the aggregation levels (lot, island, fabric, and why the external network is counted at half); the Spacemate (how to read it, and the L/OSR isolines); clustering (what k-means is, what it does and doesn't mean, and that it is a feature of this tool, not of the book); the cleaning (what was corrected and why it matters for A, l, B and F); and the design tool (the algorithm and its simplifications).
- The texts must be **short and original paraphrases** in PT-BR and EN. Use the formulas and the notation from the book (FSI, GSI, N, L, OSR, Tare). **No long quotations** and no reproduced figures. When you cite a concept, give the **book's printed page number** (not the PDF page number, which is different; check this in the PDF).
- **Full reference**, on an "Sobre / Referências" (About / References) page and at the bottom of every dialog:
  - ABNT (PT-BR): BERGHAUSER PONT, Meta; HAUPT, Per. **Spacematrix: space, density and urban form**. Ed. rev. e ampl. Rotterdam: nai010 publishers, 2023. ISBN 978-94-6208-539-8.
  - APA (EN): Berghauser Pont, M., & Haupt, P. (2023). *Spacematrix: Space, density and urban form* (Rev. ed.). nai010 publishers.
  - Also mention the first edition (NAi Publishers, 2010) as the origin of the method.
- Add a clear note: "Esta ferramenta é um trabalho independente, sem afiliação com os autores ou a editora." ("This tool is independent work, not affiliated with the authors or the publisher.")

---

## 10. Interface (layout)

- **Header:** app name, **Cenário** (Scenario) selector, **PT-BR/EN**, buttons for Projeto (Project: open/save/export), Correções (Corrections), Configurações (Settings), Sobre (About).
- **Step 1 (welcome screen):** 4 upload slots labelled with the expected role (edificações, lotes, vias externas, vias internas — buildings, lots, external streets, internal streets) plus a short text for each and a format validator. Accept drag-and-drop of all 4 at once, matched by file name (and allow fixing the match by hand). Don't load sample data unless the user clicks "Carregar exemplo" (Load example). Bundle the example only if I approve, because the DXF files are mine.
- **Step 2:** the correction report, with an "Aceitar e analisar" (Accept and analyse) button.
- **Main screen:** a left sidebar (selectors, height editing, design tool), the centre (tabs or a split view: 2D | 3D | Spacemate; on wide screens show the map and the Spacemate side by side), and a bottom data table (lots / islands / fabric, sortable, CSV export, clicking a row selects it).
- Clear status messages, a loading state, and a friendly error message when a file can't be read.

---

## 11. Quality and performance

- Must handle at least 5,000 buildings / 3,000 lots smoothly: merged geometry in three.js, Canvas with a spatial index, and work in Web Workers.
- **Tests (Vitest):**
  - Synthetic fixtures with known FSI/GSI/N, e.g. a 100×100 m square with 4 lots and 1 building. Compute the expected values by hand and put them in the test.
  - Parsing of `HATCH` with bulges and holes.
  - Snapping of gaps, removal of short dangles, keeping long dangles.
  - Containment by largest overlap.
  - Reproducible k-means for a fixed seed.
  - The design algorithm (FSI = FSI_max when possible; lot flagged "limitado por L_max" otherwise).
  - Height → levels with floor().
  - With the real data in `./dados/`: 354 buildings and 296 lots read, 21 islands, `A_f ≈ 325,979 m²` (±1), `Σl_e ≈ 3,321 m` (±1), `Σl_i ≈ 3,809 m` (± the fixes made, reported).
- Lint + Prettier. A `README.md` in PT-BR (and `README.en.md`) covering: how to use, the DXF file conventions, the cleaning parameters, the formulas, limitations, how to run locally (`npm i && npm run dev`) and how to publish.
- License: suggest MIT for the code. The DXF data and the book are not part of the repository.

---

## 12. Rules and limitations to document

- Each building's GFA = footprint × levels (no setbacks, mezzanines or basements).
- The network is treated as **centrelines**, so the islands include half of the street width and Σ A_ilhas = A_tecido.
- Buildings not assigned to a lot count only for the island and the fabric.
- Clustering is exploratory. The book's "urban fabric types" are a different concept. Don't confuse the two in the dialogs.

---

## 13. Work plan (stop at the end of each phase)

- **Phase 0 — Exploration and plan:** read this prompt, inspect `./dados/` (write a small Node script that lists entities, layers, $INSUNITS and the bounding box, and checks my measurements in §1), skim the relevant chapters of the PDF, and propose the architecture, file tree, dependencies and risks. **Don't write the app yet.**
- **Phase 1 — Scaffold + DXF parsing + 2D view of the raw geometry + i18n + deploy workflow.**
- **Phase 2 — Cleaning pipeline + report + "Problems" layer + tests.**
- **Phase 3 — Indicators (lot/island/fabric, N_f) + height editing (single/batch, undo) + data table.**
- **Phase 4 — Final 2D map (selectors, scales, legends, fabric text) + 3D map in sync.**
- **Phase 5 — Spacemate + k-means (k, seed, silhouette) + lot→island→fabric highlight + isolines.**
- **Phase 6 — Design tool (algorithm in §8) + scenario comparison + exports.**
- **Phase 7 — Info dialogs + references + README + accessibility/performance + final GitHub Pages deploy.**

At each phase, run the tests and `npm run build`, and show me a quick way to see the result (`npm run dev`). If something in this specification is ambiguous or contradictory, **ask before guessing**. If you have to make a small decision, take it, write it down in `DECISOES.md` (decision log), and carry on.
