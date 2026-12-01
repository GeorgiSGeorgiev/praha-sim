# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2b — Prague look (round 8 done, not rescored; gate NOT met)
Done when (ARCHITECTURE §11): the visual benchmark averages ≥ 4/5 and the era lens shows no glaring district errors.
- User decisions (2026-11-29/30):
  - push at the end of each part; report misses honestly; **everything must be free**
  - IPR tree points approved; CC0 ambientCG textures allowed (none used yet)
  - "get this phase as good as possible before proceeding" (2026-11-30)
  - **every LOD change must blend, never pop**, now and for future vehicles and pedestrians (memory: blend-detail-changes)

## Round 7 (2026-11-30/12-01), all pushed (git log, `docs/schemas.md`)
- **Part 1:** ground floors (`buildings/ground-shader.ts`); tower windows; steep faces with both windings; phantom RÚIAN boxes dropped; bridges at every LOD; trees in OSM parks; area places first.
- **Part 2:** LOD cross-fades (`render/fade.ts`); far tree canopy; two texel-snapped shadow cascades (`render/shadows.ts`); Neutral tone mapping, warm sun.
- **Part 3:** RÚIAN years cross-checked (`era/crosscheck.py`): recent exact years are mostly reconstruction approvals, OSM dates copy RÚIAN; per-block era draws; held-out accuracy 0.575 (honest).
- **Part 4: landmark models**
  - `data/curated/landmark_models.{A,B}.yaml`: sourced dimensions of 16 landmarks (OSM part outlines, Wikipedia, prague.eu; estimates marked).
  - `pipeline/pack/landmarks.py` → `landmarks.json`; building flags 64 hide / 128 clip; `role: skip` keeps naves and hall roofs from the IPR body.
  - `web/src/render/landmarks/`: own parametric generators (lattice tower, TV tower, gate/church towers, staged spires, domes, clock dials, Dancing House). One mesh in three bands: lattice members dissolve into a see-through shell with distance.
  - Workers drop or clip the generic massing; picking maps a model to its building; the panel says "landmark model".
  - **Found:** WGS84 → LOCAL_PROJ directly is ~117 m off the EPSG:5514 path (no S-JTSK datum shift). Landmarks now go through 5514 (`frame.wgs84_to_scene`). The scene frame itself is therefore ~117 m off true WGS84-local: check in round 8 (user item 0).
  - Rožmberský palác: sourced notable record (Baroque rebuild 1753–56 of the Renaissance palace).

## Round 8 (2026-12-01), pushed (parts 1–4; see git log bf3ba85 and earlier)
- Frame: LOCAL_PROJ +towgs84=0, so the scene is on true WGS84 (it was ~117 m off). Terrain graded to smoothed road and rail profiles (`pack/grading.py`; Letná embankment fixed). Terrain ends at the shore (ground class 31 + quay walls). Tunnel portals, rails, parapets on every bridge. Unknown use filled from places.
- Landmarks 16 → 80 with the modular pipeline (`prague_pipeline/landmarks/`, `web/.../generators/`, `docs/landmark-models.md`). Charles Bridge has its 30 statues. The clip holes are fixed.
- Perf, pixel-identical: Medium 25.5 → 24.2 ms, Low 19.3 → 18.1 ms mean of means. U Hybernů and the Palladium front are now historic records.
- Follow-up (user, 2026-12-01 afternoon):
  - **Shifted ground:** the IPR ArcGIS land-use and tree layers came reprojected by ArcGIS (~11 m off). They are now fetched in WGS84, and all WGS84↔5514 goes through `crs.py`. `14_pack ground_alignment` = 98.3 % at zero offset.
  - Tower clips use the tower's own plan, so St Vitus and the Orloj have no gaps.
  - Tunnel portals: one per tube, real sizes, and the hill is kept above the mouth.

## Next steps (in order)
1. CI check of the last two pushes (b8eb9d2, bf3ba85); a visual-reviewer benchmark round, then a new score in `docs/visual-benchmark.md` (NOT done in round 8).
2. Screenshot check of the tunnel portals (positions are in the `pp stats` tunnel_portals list); check the low-confidence landmark positions (New Town Hall tower, Salvator towers, Vítkov statue).
3. Round 8 leftovers: item 1 (grass detail), item 7 (conifers, winter, vineyards, blossom), a numeric check of path and raster alignment.
4. Session-close efficiency-log entry for round 8 (not written yet).

## Blockers / decisions for you
- **Perf on the UHD 630:** the slower new look was accepted by the user (2026-11-30).
- **Visual gate:** 2.95 after round 6 (not rescored for round 7 yet).
- **Accuracy:** era accuracy is 57.5 % on honest labels against the 85 % target; more sourced notable records are the main lever.
- **Orthophoto roof colours:** blocked, because no open licence is stated.
- **Carried over:** ZSJ 342068 has no census row; 477 buildings have estimated heights; 40 % of roads use the default speed.

## Latest perf / benchmark
- Perf (2026-12-01, round 8, UHD 630, 1080p): Medium mean 16–32 ms, worst Malá Strana tower; Low 14–25 ms, heap ≤ 677 MB. Earlier: perf (round 7 part 4): Medium mean 18.5–39.5 ms (p95 26.8–66.7, worst Pařížská; draws ≤ 183, tris ≤ 2.16 M); Low 14.6–25.8 ms (heap 1.11 GB at manesova-near, over the 1.0 GB budget).
- Visual benchmark: 2.95 (2026-11-30, round 6), with the history in `docs/visual-benchmark.md`.
