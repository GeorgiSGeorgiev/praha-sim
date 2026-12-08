# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M4 — Simulation core (plan: `docs/m4-plan.md`, 8 parts)
Done when (ARCHITECTURE §11): zero pop-ins in the Playwright pan test, and the timetable accuracy test passes.
- **Parts 1–7 (done 2026-12-02):**
  - 1 sim worker, protocol, LOD window, agent layer; 2 `network.bin`/`transit.bin` (10_transit); 3 PID transit at clock speed, timetable test passes.
  - 4 macro flows (11_demand_assignment, `macro_flows.bin`) drive traffic density and turns; traffic lens (estimate). **Calibration miss:** 34 % of TSK sections within ±25 % (target 70 %), median model/count 1.09.
  - 5 micro traffic (IDM, LOD window); 6 kerb parking (`traffic/parking.ts`); 7 pedestrians (8 archetypes, `sim/peds/`) on `peds.bin` (kind 5: 36k walkable edges, 9k spots; no benches or crossings yet). Rail-yard grading eases along the track network.
  - Pan test: local 0 pop-ins. CI (slow SwiftShader frames) failed on seeding after jumps; fixed: in-view seeding spawns dissolve in, frames after a stall longer than a leave fade are skipped (`gapFrames`, must stay < 1/4).
- **Part 8 and the 19-item user fix list (2026-12-02, late):** junction reservations, Bézier turns, Prague car and tram models, x-ray tunnels; data-driven people density (`footfall.yaml`); walls dissolve, gates, doors; sim tick 14 → 9 ms; station glass hall and domes.
- **16-item user fix list (2026-12-03, 13 commits 52f7e92..8ec9a8a):** fixed 1 Clementinum onion, 2 agents on the drawn road / flush street rails (`render/surface.ts`), 5 three tram types coupled through curves, 6 cars yield to trams, 8 tunnel mouths masked (`tiles/portal-mask.ts`, `portals.json` y/crown), 9 smoothed rail and metro paths (`sim/transit/smooth.ts`, turning 29.5 → 6.2 °/100 m) and deduped x-ray tubes (`agents/tunnel-paths.ts`), 10 metro in x-ray, 11 station hall as a `deck` (`placement.py _decks`), 12 Jindřišská věž footprint, 13 gates for rail and short tunnels (289 → 317), 14 no parking on bridges, 15 Dancing House `keep_heights`. Partly: 3/7 junction overlaps 28 → 15, 30 → 23, 61 → 7.
- **Elevation side session (2026-12-03):** metro on a smooth profile, Nusle deck from IPR Mosty 3D, `pp deck-profile`. **8-item user list (2026-12-03, 3909cd8..99a2224):** fixed 1 station hall roof without road blending, 2 Vltava bridges and the Nusle metro tube, 4 rail dead-end stubs pruned (`pack/rail_prune.py`, 13 → 1 at the station), 5 trams never reverse or vanish, 6 the station throat over Seifertova one railway bridge vans pass under, 8 sights ≥ 2× and 16 malls as footfall hot spots; partly 3 tunnel banks (raised, no paths through headwalls; no new DEM) and 7 junction overlaps (per 100 vehicles: Národní 1.9 → 1.1–1.8, I. P. Pavlova 3.0 → 1.3–1.5, Masarykovo 8.5 → 2.3–3.8; cars were drawn half a length ahead of their sim position). New: signal controllers per junction, signal heads (`sim/lights.ts`), turn lanes (`traffic/merge.ts`), pedestrian signals and making room on shared streets (`sim/peds/`).
- **World editor (2026-12-03, `?edit`, docs/editor.md):** terrain raise/lower/smooth/level brushes, remove/scale buildings, spawn vehicles, road and walkway graph overlay, undo, export/import; edits live once committed as `web/public/edits/world-edits.json`. Roads and tracks: draw road/tram/railway, move a point (attach), cut; cars drive the edited network (`sim/data/edit-network.ts`, rebuild on edit). Buildings: change a building's look (era and style taken from a real loaded building of that era, facade pieces, windows, ground floor, corner, ornament, colours), copy/paste a look, cut passages through buildings (`render/worker/passage.ts`), hang generated paintings (16 original seeded canvases, 5 shapes, 4 frames, any size; `render/art/`). Not yet: bridges, tunnels, metro, timetabled service on new tracks, free-standing walls.
- **Walls, bridges, portals (2026-12-04, three rounds):** retaining walls as terrain steps (line kind 6, `pack/steps.py`, `render/worker/terrain-steps.ts`); hills start behind tunnel headwalls, tracks level 16 m before a mouth; Legerova tunnel; yard walls; hillside paths graded with roads; `SIDE_BY_HEIGHT` terrace rule. Open from then: Vítkov train not re-checked in motion, Náplavka peds in the water, Trojský most end ramps.
- **Terrain from DMR 5G (2026-12-07, plan `docs/terrain-hires-plan.md`):** the 5 m DMR 4G grid is replaced by ČÚZK DMR 5G as a 2 m raster from the ČÚZK image service (the LAZ readers are blocked by Smart App Control); 02_terrain writes `dem2`/`dem10`, every consumer uses `dem2`; LOD 0 terrain cell 10 → 5 m (LOD 0 bytes 8.2 MB over 49 tiles). Letná bank box: worst line off the drawn ground 6–8 m → 2.4 m, bridgehead trams −3.8 → ±1.7 m, steepest drawn slope ≤ 0.68. Perf (UHD 630, Medium): mean of means 28.4 ms, at most 310 draws; initial download 9.5 MB (was 6.3).
- **Roads through buildings, barriers, bridgeheads, ground checks (2026-12-07, cbb5da0, 611f583):** `passages.json` (`pack/passages.py`): 268 openings in 204 buildings a line really runs through (Smetanovo arches: two tunnels side by side, one crown), 10k grazing overlaps left as mapping offsets, 79 too low; walls (38) and terrain steps (162) reaching across a ground line's width cut (`pack/crossings.py`); bridge decks continued over a lower road under their land end (`pack/overpass.py`, 23, Čechův bridgehead); grading and terrace sizes in metres; wall bottoms settle on the LOD 0 drawn ground (`pack/drawn_ground.py`, 3823 lowered, none float); data checks `tests/test_data_ground.py`. Legerova portal: tracks level into the mouth. Open: ground tracks dip beside lower roads (241 steep 5 m steps in the pilot: Čechův and Štefánikův bridgeheads, Letná bank, Legerova throat; ratchet 2 %), 160 buildings with the ground over the eave at half their corners (hillside houses or bad eaves), 79 too-low sheds over lines (row at x 1795, z −1300…−1420).
- **2026-12-07, earlier:** street profiles on an even grade (`pack/flatten.py`); terrace side rule; step lines off grid vertices (`pack/step_grid.py`); wall pieces joined, free-end tapers; `steps.json` and wall checks (`tests/test_data_walls.py`); `ortho.mjs` (ČÚZK orthophoto beside a shot).
- **Bridgeheads, walls, real-photo checks (2026-12-07, late, d8990e5..):** curated DEM patches (`data/curated/dem_patches.yaml`, `dem_patch.py`: the Blanka pit on Letenská pláň filled); bridge decks land on their streets (slab groups need planar ends: Čechův most was a tilted 285 m slab; IPR fit fades at land ends; the road dips under a deck near its end instead of the deck rising; deck-end aprons); edge walls (`pack/edge_walls.py`: sheer DEM rise beside a road, service way or track, foot up to 12 m out: the main station's east wall is one 250 m wall); pavements at their street's level (`pack/sidewalks.py`); shape checks `tests/test_data_shape.py` (humps, bare cliffs, deck-end jumps; ratchets); metronome model; `street.mjs` (Panoramax photo beside the scene from the same spot; eye on the deck). Open: track humps at the pilot's east edge (x > 3250, ~700 samples), a small green fin at the Letná edge wall's west end (−300, −733).
- **18-item user list, finish round (2026-12-08, 8f00510, 3be7c28, e54181b):** one railing per whole bridge deck (line kind 7, `pack/deck_outline.py`; holes and notches inside a deck paved, 285: no barriers in bridgehead junctions; side-by-side decks blended); flat wall copings, walls joined over 50 m where the DEM shows them, crossings cut walls ≤ 6 m; tunnel approach trench last and one cell wide, twin-mouth medians cut, road mouths dip under the ground over the tube (Těšnov flat); Bubny viaduct step gone; buried Těšnov metro gap; Letná works levelled (DEM patch); St Vitus turrets; lights on decks; no parking under walls. Method: `docs/terrain-qa-methodology.md`; checks `tests/test_data_finish.py` (ratchets: wall-top teeth 4.3 %, 6 portal approaches, wall gaps 2.6 %, deck-end steps 19/365).
  - Open: Sparta (Blanka) mouths still 1.4–2.1 m off and a bank wedge beside them; Náplavka lower quay pale and jagged (−464, 2204), lower river road humps at Štefánikův; wall-top teeth (3180, −535), (1064, 738), (460, −915).
- Next:
  1. Find the frame-time regression: Medium mean 31.45 ms against 26.1 before this session (agents explain about 2.5 ms).
  2. Bring the sim tick under 8 ms in the worst views (9–13 ms near Pařížská and Mánesova).
  3. Then macro calibration (proposal: 6 MSA iterations per round, 12 final) and a `?view=` link for bug reports.
  4. Station: platform canopies beyond the hall (OSM glass roof strips) and the park-level facade of the 1970s hall.
  5. Open from the 2026-12-03 list: 4 U Šalamouna passage (arch and soffit on the bridging block, facade kit); 16 National Museum terrace drawn in the copper roof colour (needs per-face roof colours in the pack); St Henry church roof intersection; remaining junction overlaps (now mostly trams or buses against cars; trams need an intergreen to clear); railway signals (OSM `railway=signal` is not exported yet); a better DEM for the tunnel-portal banks by the main station.
  6. Terrain finish: the open items of the 2026-12-08 round (above), then lower the new ratchets; road and rail tunnels follow the terrain (ground − 10 m) in `pack/lines.py`.
- Known misses: bus lanes match only 37 % of the mapped ones; the tram gaps the user saw are not in the data; `pack/lines.py` (664 lines) and `14_pack.py` (428) need splitting.

## M3 — Content (done 2026-12-02)
- 343 of 347 located records coordinate-checked. The 4 unconfirmed are not shipped: 3 street-art pieces and the Wenceslas Square rink.
- `15_content` stage; discovery and collection; services lens; "About the data" dialog.
- Interim efficiency report: `docs/EFFICIENCY_REPORT.md`; its five setup changes are applied (2026-12-02).
- User fix lists of 2026-12-02 (three rounds) pushed (236de6c). Visual check tools: `web/tests/visual/hotspots.mjs` and `web/tests/e2e/tools/`.
- Open:
  - item 4 (rail and tram on several levels, e.g. Wilsonova);
  - a yard portal just outside the pilot raises a hump across tracks;
  - the dome roof colours of IPR-only domes;
  - check all 80 landmark models against photos (St Ignatius and Clementinum doubled IPR parts; others may too);
  - the Lesser Town gate detail (gate widened to meet both towers, 2026-12-02).
- User building report 2026-12-02: flat landmark roofs and the corners round roofs leave on square towers now get a roof-coloured deck (no cream tops); Dancing House keeps its IPR body; Powder Tower lighter, the IPR block around it clipped.

## M2b backlog (from docs/visual-benchmark.md 2026-12-01)
- Near-tree crown gaps; ground-floor portals and shopfronts; Cubist villas; facade variety; night lighting; low-confidence landmark positions.

## Blockers / decisions for you
- **Carried over:**
  - Era accuracy is 57.4 % against the 85 % target.
  - Orthophoto roof colours have no stated licence.
  - ZSJ 342068 has no census row.
  - Vítkov is recorded twice.
  - `test_terrain` LZW round trip fails locally (Smart App Control); it passes in CI.

## Latest perf / benchmark
- Perf (2026-12-02 night, UHD 630, Medium mean of means): **31.45 ms** (was 26.1 before part 8, regression open), p95 median 40.1, at most 309 draws; sim tick mean 9.0 ms, max 161 ms (seeding spikes); initial download 6.3 MB.
- Visual benchmark: **3.13** (2026-12-01).
