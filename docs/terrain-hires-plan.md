# Higher-resolution terrain: findings and plan (proposal, 2026-12-07)

Status (2026-12-07): steps 0, 1, 3 and 4 done on the pilot; 2, 5, 6 and 7 partly (see "Progress").

## How terrain works today
- **Source:** ČÚZK DMR 4G, a bare-earth **5 m** GeoTIFF grid per SM5 sheet (`fetch/sources.py` `DMR4G_URL`), in EPSG:5514 with Bpv heights.
- **Stage 02_terrain:** writes `dem5.npy` and `dem10.npy` (a 2×2 block mean).
- **Mesh (`pack/terrain_tiles.py`):** the drawn terrain is a regular grid per 1 km tile, with `LOD_CELL = {0: 10, 1: 20, 2: 50}` m.
  - LOD 0 has 101² vertices, sampled bilinearly from `dem5`.
  - Format: u16 Δ1 cm heights; the renderer uses Uint32 indices (`web/src/render/worker/terrain-mesh.ts`).
- **The coarseness comes from the mesh, not the source.** The data is 5 m; the 10 m cell is the LOD 0 mesh. A finer DEM sampled onto the same 10 m mesh would barely change the picture. Real gains need a finer DEM *and* a finer LOD 0 mesh.
- **Workarounds tuned for 10 m cells:**
  - road and path grading (`pack/grading.py`: `FLAT_CELLS`, `BLEND_CELLS`, path variants);
  - terrain steps and terraces (`pack/steps.py`: `TERRACE_CELLS`, `TERRACE_FLAT_CELLS` and the pair rules);
  - shore carving (`SHORE_KEEP_CELLS`);
  - per-cell step chords (`web/src/render/worker/terrain-steps.ts`). These cause the saw-tooth walls along the Letná road in the user's screenshots.
- **Other DEM consumers:**
  - `03_buildings`: `dem_z` from **dem10**; `base_elev` comes from the IPR base slab where it exists.
  - `14_pack`: line profiles, bridge land ends, `deck_surface`, water level (10th percentile inside each piece), portals.
  - `15_content`: marker ground heights.
  - `deck_probe`.

## Sources checked
| Source | What it is | Usable? |
|---|---|---|
| **ČÚZK DMR 5G** | bare-earth TIN points (LAZ in a ZIP per SM5 sheet), 0.18 m accuracy on open ground, CC BY 4.0, EPSG:5514 + Bpv | **Yes, recommended.** Download path confirmed today: `https://openzu.cuzk.gov.cz/opendata/DMR5G/epsg-5514/PRAH60.zip` (2.2 MB; DMR 4G is 0.7 MB). Roughly 120 sheets for the whole city, so a few hundred MB. Same CRS and datum as now. Bridges are removed (bare earth), which suits the pipeline. |
| IPR DMT 2023 (1 m, newer lidar) | bare earth, better and newer | Not found in IPR's open catalogue (DCAT feed, ArcGIS `opendatapraha` items). It may need a request to IPR. |
| IPR "Nadmořské výšky terén a budovy" (ArcGIS Image Collection a8b308d0…, CC BY) | terrain **plus buildings** | No: it is not bare earth. |
| IPR contours 2 m / 5 m (open) | vector contours | No: coarser than DMR 5G. |
| IPR DSM 0.25 m | surface with trees and cars | No: all rights reserved. |
| `map.iprpraha.cz/model3d` (web viewer) | streamed 3D scene layers (terrain mesh plus models) | No: a viewer, not a download. Its streamed tiles carry no open licence, are not bare earth and would need scraping. Use it only as a visual reference. |
| ČÚZK DMP 1G | surface with buildings and vegetation | No, for terrain. |

## Risks and trade-offs
1. **The LAZ reader may be blocked.** Reading LAZ needs `laspy` with `lazrs` or `laszip`, which are native wheels. Smart App Control may block them. Check `uv run python -c "import laspy, lazrs"` before relying on them. Fallback: ČÚZK's DMR 5G image or 3D services, or IPR's DMT on request.
2. **TIN to raster.** Rasterise the points per sheet with an overlap buffer (Delaunay linear interpolation), or seams appear at sheet edges. Full Prague at 1 m is about 500 M cells (2 GB float32); keep it per tile, or use 2 m.
3. **Data age.** DMR 5G comes from 2009–2013 scans with later updates; the vintage for Prague is unverified. Newer earthworks (new roads, construction sites) may not match OSM.
4. **Mesh cost.**
   - Vertices per LOD 0 tile: 10 k at 10 m; 40 k at 5 m (4×); 160 k at 2.5 m (16×).
   - Unzipped heights per LOD 0 tile: about 21 KB, 82 KB and 325 KB.
   - Also affected: the frame-time budget (Medium is already over budget), worker mesh time, the cost of cutting terrain steps, and CPU `heightAt` for agents.
5. **LOD transitions.** A finer LOD 0 differs more from LOD 1 (20 m), so the cross-fade has more to hide. An intermediate LOD may be needed.
6. **Re-tuning.** Every constant in "cells" changes meaning when the cell size changes. They must become metres first. The pair rules, the yard rule and `SIDE_BY_HEIGHT` partly compensated for the coarse mesh and will need re-checking: a finer DEM shows real walls as steep slopes, which may double up with the generated steps.
7. **Not every visual bug is terrain.** These come from the step and portal logic and will not go away with a new DEM alone:
   - saw-tooth step walls (per-cell chords);
   - a terrace wrongly lowering the Čechův most junction;
   - path deviations on the hill.
8. **Shifted alignments.** Building bases (`03` uses dem10), marker heights, bridge land ends, water levels and portal heights all shift and need invariant checks.
9. **Build time.** `14_pack` takes about 5 min for the pilot now. Expect 2–4× that at a 5 m mesh, and more in CI for the whole city.
10. **Licence.** CC BY 4.0 (free). Add ČÚZK DMR 5G to `LICENSES.md` and the in-app credits.

## Plan (each step small, pilot only; the full city waits for M9)
0. **Baseline.** Before any change, measure on fixed test boxes:
   - nábř. E. Beneše under Letná (x −560..400, z −900..−620);
   - the Čechův most bridgehead;
   - the Štefánikův most / Letná tunnel portal;
   - the Legerova portal.

   Metrics:
   - worst drawn-ground deviation and steepest grade per road and path (the scratch `drape.mjs` probe, promoted to `web/tests/e2e/tools/`);
   - number of floating and buried buildings;
   - terrain bytes per tile;
   - Medium frame time;
   - screenshots from `look.mjs` at fixed views.
1. **Source spike (scratch only).**
   - Fetch DMR 5G for the Letná sheets and check the LAZ reader under Smart App Control.
   - Rasterise at 1 m and 2 m, and compare profiles with DMR 4G across the embankment wall and the hill paths.
   - Decision: is the gain real, and at 1 m or 2 m?
2. **Refactor with no change in output.** Turn the cell-based constants (grading, steps, terraces, shore carving) into metres. Tests and the baseline must stay identical.
3. **Ingest.**
   - Add `fetch/sources.dmr5g` and rasterise in `02_terrain`; write `dem1` or `dem2`, keeping `dem5`/`dem10` for LOD 1 and 2.
   - Add a pipeline test on a fixture.
   - Update `docs/schemas.md`.
4. **Finer LOD 0 mesh.**
   - Make `LOD_CELL[0]` 5 m and re-measure bytes, frame time and LOD cross-fades.
   - Try 2.5 m only if 5 m is not enough and the budget allows.
5. **Re-tune lines on the new surface.**
   - Grading flat and blend widths in metres.
   - Let the DEM's own edges drive steps; drop the pair rules that now duplicate them.
   - Replace per-cell step chords with smooth lines (fixes the saw-tooth).
   - Fix the bridgehead terrace and the hill path deviations from `STATUS.md`.
6. **Portals.**
   - Keep the tunnel interiors as they are (`tunnel_heights` between mouths).
   - Anchor each mouth to the graded road or rail height in front of it.
   - Shape the terrain locally: a level apron in front, a short cutting with retaining walls, and a headwall at the face, so a portal never sits up the hillside.
   - Check the Letná, Legerova and Vinohrady portals.
7. **Re-align.**
   - Building `dem_z` from the new DEM; wall bottom at the lowest drawn ground under the footprint.
   - Bridge land ends, marker ground, water levels.
   - Add `-m data` invariants: no building base more than 0.5 m above the ground, none buried, road and path vertices within 0.3 m of the drawn ground, road grade at most a set cap.
8. **Verify on the pilot.** Rebuild; compare with the step-0 baseline (metrics, screenshots, `perf-check`); fix regressions; then commit. Generate the whole city only in M9.

## Progress (2026-12-07)
- 0 Baseline: screenshots of the deployed site (old terrain) and the drawn-ground metric per line in the Letná box (worst 6–8 m off, bridgehead trams −3.8 m).
- 1 Spike: the LAZ readers (`lazrs`, `laszip`) and imagecodecs' LZW decoder are blocked by Smart App Control. The ČÚZK image service `dmr5g/ImageServer` serves the same DMR 5G as a 2 m Float32 raster (S-JTSK, Bpv); uncompressed chunks read with tifffile. Across the Letná bank it keeps the embankment road flat (DMR 4G crept up 1–2 m) and the walls sharper.
- 2 Skipped for now: the cell-based constants stay cell-based (at 5 m the flat zones and terraces are half as wide, which suits the finer surface); re-tune where the screenshots show it.
- 3 Done: `fetch/sources.dmr5g_chunk` (4 km chunks on a fixed grid, cached in `data/raw/dmr5g`), 02_terrain writes `dem2` and `dem10`; 03, 14_pack, 15_content and `deck_probe` read `dem2`.
- 4 Done: `LOD_CELL[0]` = 5 m. LOD 0 bytes 8.2 MB over 49 pilot tiles.
- Result: worst line off the drawn ground 2.4 m, bridgehead trams ±1.7 m, slopes ≤ 0.68. Pipeline tests and data invariants pass.
- Open: the bridgehead cutting under the tram junction (needs a deck), small step slabs beside embankment footways, portal re-check at Legerova and Vinohrady, the step-7 invariants (floating or buried buildings, line-to-ground distance) as `-m data` tests, frame time on Medium.
