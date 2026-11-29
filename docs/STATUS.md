# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2 — Renderer v1 (not started)
Done when (ARCHITECTURE §11): 60 fps on Medium in the pilot. Scope: massing, LOD2 roofs, orthophoto roof colours, roads, river, parks, trees, camera, sun and time, picking and info panel, lenses, search, minimap, accessibility basics.
- **M1 closed 2026-11-29.** `uv run pp.py build --area pilot` runs all seven stages cleanly, and the population matches ČSÚ exactly.
- Live: https://georgisgeorgiev.github.io/praha-sim/ · Repo: https://github.com/GeorgiSGeorgiev/praha-sim
- M1 part 2 commits are local only (part 1 is pushed; CI was green).

## M1 result (pilot = 94 whole ZSJ, 22.7 km²; Praha 1 + 2 complete)
- **01_boundaries**: 57 MČ, 112 KÚ, 958 ZSJ (RÚIAN SHP).
- **02_terrain**: DMR 4G, 5 m and 10 m grids, 161.6–356.7 m.
- **03_buildings**: 17,192 buildings (IPR 3D + RÚIAN + IPR floors + OSM). 477 have estimated heights; 121k roof faces.
- **06_roads**: one SCC with 11,479 edges and 9,103 nodes (area + 1 km, 736 km).
  - 197 of 6,117 in-area edges pruned.
  - 785 signal nodes; 1,273 edges carry tram tracks.
  - Also render `ways` (25.8k) and `rail` (tram 186 km, metro 62 km).
- **07_landuse**: IPR current land use (12,871 polygons, 98.9 % ground coverage, 36 unknown) + 7,369 OSM polygons (493 named).
- **08_pois**: 9,019 POIs in 21 categories (749 duplicates merged, 90 % linked to a building, 385 PT stops).
- **09_population**: **185,842 = ČSÚ, 0 of 94 ZSJ mismatched; Praha 1 (22,967) and Praha 2 (45,405) exact.**
- Tests: 74 pass (18 of them `-m data`: exact population, one SCC, valid geometry, unique IDs, identical rebuilds). ruff clean.
- Docs: `schemas.md` (all intermediates + class/category ids), `ATTRIBUTION.md`, ARCHITECTURE §5, the prague-data skill.

## Next steps (in order)
1. **You:** push the M1 part 2 commits. CI's `data` job then fetches the new sources once (IPR land use and the OSM layers it already caches).
2. **`14_pack`, the bridge to M2**:
   - local-frame transform (`krovak_to_local`)
   - 1 km tiles with the header and section layout in `schemas.md`
   - `index.json` + `districts.json`
   - tile size budget (≤ 20 MB initial, ≤ 250 MB total)
   - CI uploads `web/public/data`
3. M2 renderer:
   - massing and LOD2 roofs from `roof_faces`
   - roads/rail from `ways`/`rail`
   - ground from `landuse`, water, camera and sun
   - then picking, info panel and lenses
4. Orthophoto roof colours (IPR orthophoto, licence check) and trees (IPR, licence check) during M2.

## Blockers / decisions for you
- Push the M1 part 2 commits (`main` is ahead of `origin/main`)?
- ZSJ 342068 (pilot) has no ČSÚ 2021 row (probably created after the census), so it counts as 0 residents.
- 477 pilot buildings come from RÚIAN with estimated heights (`estimate = true`). The UI must show them as estimates.
- Roads use the Czech urban default of 50 km/h where OSM has no `maxspeed` (40 % of edges); these are flagged `speed_source = default`.
- Not done in M1, deferred to later milestones:
  - turn restrictions (M4)
  - the Prague truck-ban zone (curated fact, M5)
  - IPR trees and orthophoto (M2)
- Optional: the copyright holder in `LICENSE` is "The Praha Sim authors".

## Latest perf / benchmark
- Full pilot build on the dev PC: about 2.5 min with cached sources. 03 takes 98 s (45 s of that reads the VFR); the other stages take under 30 s each.
- CI `data` job: 14 min with a cold cache, so expect less with a warm one.
- Renderer: n/a (placeholder scene).
