# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2b — Prague look (round 8 done and scored: 3.13; gate NOT met)
Done when (ARCHITECTURE §11): the visual benchmark averages ≥ 4/5 and the era lens shows no glaring district errors.
- User decisions (2026-11-29/30):
  - push at the end of each part; report misses honestly; **everything must be free**
  - IPR tree points approved; CC0 ambientCG textures allowed (none used yet)
  - "get this phase as good as possible before proceeding" (2026-11-30)
  - **every LOD change must blend, never pop**, now and for future vehicles and pedestrians (memory: blend-detail-changes)

## Round 7 (2026-11-30/12-01): ground floors, LOD cross-fades, shadow cascades, RÚIAN year check, first 16 landmark models (git log)

## Round 8 (2026-12-01), all pushed (git log up to fb88f7f; `docs/schemas.md`)
- **Frames:**
  - LOCAL_PROJ +towgs84=0 (the scene was ~117 m off true WGS84).
  - One WGS84↔5514 transformation for everything (`crs.py`). The IPR ArcGIS layers are fetched in WGS84, because they were ~11 m off when ArcGIS reprojected them.
  - The `14_pack ground_alignment` check: roads hit the IPR road raster at 98 % at zero offset.
- **Terrain and water:**
  - Terrain graded to smoothed road and rail profiles (`pack/grading.py`, fixes the Letná embankment).
  - Shore-exact water (ground class 31) with quay walls.
- **Tunnels:** portals on connected tunnels, one merged portal per group of mouths, the hill kept above the mouth.
- **Bridges:** parapets on outer edges only; sidewalk decks merged; tram decks drawn as surface only.
- **Landmarks:**
  - 16 → 80 models (78 drawn) through the modular pipeline: `prague_pipeline/landmarks/`, `web/src/render/landmarks/generators/`, `docs/landmark-models.md`, `facade-kit` skill.
  - Charles Bridge statues; clips by the tower's plan and up to its top, so no holes.
  - The Municipal House keeps its IPR dome.
- **Perf, pixel-identical:** building chunks, tree collapse, water-only alphaTest, shader warm-up. Medium 25.5 → 24.2 ms, Low 19.3 → 18.1 ms (mean of means).
- **Look:**
  - Grass detail (+1 ms), seasonal ground, an optional snow switch.
  - Conifers as cones, OSM vineyards with rows (class 32).
  - U Hybernů and Palladium historic fronts.

## Next steps (in order; the reviewer's top fixes, docs/visual-benchmark.md 2026-12-01)
1. Near trees: shard-like gaps in the crowns of old-town-square-near and parizska-near (tree-look twig and crown shapes).
2. Ground floors: real portals, shopfront glazing and arcades (facade shader and kits), about 10 viewpoints.
3. Cubist villas under Vyšehrad: tagged records, a faceted corner kit and a preset (2.5 and 2.8 now).
4. Facade repetition and grey modern blocks: per-building rhythm and cladding variety.
5. Lighting: lift the shadow fill in a low winter sun; street lamps and floodlit landmarks at night.
6. Check the low-confidence landmark positions (New Town Hall tower, Salvator towers, Vítkov statue).

## Blockers / decisions for you
- **Visual gate:** 3.13 against 4.0 after 8 rounds. Decide whether to keep polishing M2b or start M3 with the gate open.
- **Accuracy:** era accuracy is 57.4 % on honest labels against the 85 % target; more sourced notable records are the main lever.
- **Orthophoto roof colours:** blocked, because no open licence is stated.
- **Carried over:** ZSJ 342068 has no census row; 477 buildings have estimated heights; 40 % of roads use the default speed.

## Latest perf / benchmark
- Perf (2026-12-01, round 8, UHD 630, 1080p): Medium mean of means 24.2 ms (worst Malá Strana tower 32.3, draws ≤ 290); Low 18.1 ms (heap ≤ 677 MB). Grass detail adds about 1 ms.
- Visual benchmark: **3.13** (2026-12-01, rounds 7–8, same 19 ids as before; round 6 was 2.95).
