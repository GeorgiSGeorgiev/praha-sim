# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2b — Prague look (not started)
Done when (ARCHITECTURE §11): the visual benchmark averages ≥ 4/5 and the era lens shows no glaring district errors.
- **M2 closed 2026-11-29.** CI run 46272877464 is green (pipeline, data, web, deploy). The live site loads all 50 pilot tiles with no console errors: https://georgisgeorgiev.github.io/praha-sim/

## M2 result (Renderer v1)
- **`14_pack` + `pp publish`** (`pipeline/prague_pipeline/pack/`):
  - 50 tiles × 3 LODs, plus districts, search, codes and per-tile attrs; 10.7 MB total, ~4.5 MB initial.
  - Format in `docs/schemas.md`; a synthetic fixture is shared with the web decoder test.
- **Renderer** (`web/src/render/`):
  - mesh workers build walls, LOD2 roofs, upper walls, party-wall clipping, draped roads/rail, bridge decks, water, terrain with skirts, trees and picking BVHs;
  - per-tile LOD with hysteresis; on-demand shadows; ground baked to mipmapped textures; gradient sky on Low/Medium.
- **M2b hooks:** a per-building record texture (2 texels now) plus `aBuilding`, `aKind` and wall UVs `aFacade`. Sections 2 and 3 are reserved for facade records and edges. `partyTops()` in `massing.ts` matches shared footprint edges.
- **Interaction:**
  - info panel with visible estimate badges (RÚIAN heights, all residents);
  - population and land-use lenses with colour-blind-safe palettes and legends;
  - search; minimap; skip link, live announcements, reduced motion, text size; en/cs.
- **Trees:** 12,767 from OSM (2,510 mapped nodes, 5,376 along tree rows) plus 4,881 woodland-fill estimates in IPR forest/trees polygons. Drawn on LOD 0 tiles only.
- **Tests:** pipeline unit + `-m data` (pack invariants); 35 web unit tests; 5 e2e tests (loads, info panel by mouse and keyboard, lens, search).

## Next steps (M2b, in order)
1. Era research: `docs/architecture-of-prague.md` sections and `district_style_priors.yaml` (`fact-researcher` + `curate-facts`).
2. `04_era_classify` with a labelled sample of ≥ 300 buildings (target ≥ 85 %), plus an era lens using `render/lens.ts`.
3. `05_facade_params`: edge roles (start from the `partyTops` matching), bays and floors, then pack sections 2 and 3.
4. LOD1 shader facades using the record texture (more texels per building), then LOD0 kits.
5. Visual benchmark: `npm run bench:visual` plus `visual-reviewer`, and fill in the score history.

## Blockers / decisions for you
- **Orthophoto roof colours are blocked.** The IPR colour orthophoto page says "all rights reserved", and the data-provision rules (geoportalpraha.cz/backend/getdokument/1/en) could not be read. Roofs keep shape-based default colours.
  - Option: email IPR (hribal@ipr.praha.eu or info@geoportalpraha.cz) to ask whether a non-commercial project may publish one median roof colour per building, derived from the WMS, under CC BY "data base © IPR Praha".
  - Details are in the session notes.
- **IPR tree points** ("Sdílená data o zeleni", 323k points, no height or crown fields) state no licence on the layer. OSM trees are used until IPR confirms CC BY.
- **Perf gap on a weaker-than-target GPU** (`npm run perf`, headed Edge, Intel UHD 630; Iris Xe was not available):
  - Medium holds vsync (p95 15.2 ms) at 10 of 14 viewpoints. Old Town Square, Pařížská, Národní and night-old-town are borderline (mean 16.4–17.4 ms).
  - Low holds vsync at all 14. Draw calls are 31–136 (budget 500).
  - Medium has no MSAA (High has it). Please check on an Iris Xe machine if you have one.
- Petřín's slopes are IPR "park", not woods, so they get no woodland-fill trees.
- Carried over from M1:
  - ZSJ 342068 has no census row (counts as 0 residents);
  - 477 buildings have estimated heights (the UI marks them);
  - 40 % of roads use the 50 km/h default speed;
  - the water level is one per tile piece, so weirs show as steps.

## Latest perf / benchmark
- Perf (2026-11-29, UHD 630, Medium): p95 15.2–30.0 ms, mean 14.6–17.4 ms, draws 31–136, initial 4.5 MB. Low: p95 ≤ 15.3 ms everywhere.
- Visual benchmark: not scored yet (M2b).
