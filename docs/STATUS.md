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
- **Elevation side session (2026-12-03, 69bf125, 0bdcef5, 32179e4):** metro on a smooth profile at line depth (estimates), Nusle bridge deck from IPR Mosty 3D, `pp deck-profile`.
- **8-item user list (2026-12-03, 3909cd8..99a2224):** fixed 1 station hall roof without road blending, 2 Vltava bridges and the Nusle metro tube, 4 rail dead-end stubs pruned (`pack/rail_prune.py`, 13 → 1 at the station), 5 trams never reverse or vanish, 6 the station throat over Seifertova one railway bridge vans pass under, 8 sights ≥ 2× and 16 malls as footfall hot spots; partly 3 tunnel banks (raised, no paths through headwalls; no new DEM) and 7 junction overlaps (per 100 vehicles: Národní 1.9 → 1.1–1.8, I. P. Pavlova 3.0 → 1.3–1.5, Masarykovo 8.5 → 2.3–3.8; cars were drawn half a length ahead of their sim position). New: signal controllers per junction, signal heads (`sim/lights.ts`), turn lanes (`traffic/merge.ts`), pedestrian signals and making room on shared streets (`sim/peds/`).
- **World editor (2026-12-03, `?edit`, docs/editor.md):** terrain raise/lower/smooth/level brushes, remove/scale buildings, spawn vehicles, road and walkway graph overlay, undo, export/import; edits live once committed as `web/public/edits/world-edits.json`. Roads and tracks: draw road/tram/railway, move a point (attach), cut; cars drive the edited network (`sim/data/edit-network.ts`, rebuild on edit). Buildings: change a building's look (era and style taken from a real loaded building of that era, facade pieces, windows, ground floor, corner, ornament, colours), copy/paste a look, cut passages through buildings (`render/worker/passage.ts`), hang generated paintings (16 original seeded canvases, 5 shapes, 4 frames, any size; `render/art/`). Not yet: bridges, tunnels, metro, timetabled service on new tracks, free-standing walls.
- **Walls, bridges, portals side session (2026-12-04, 3797c3c, 5061627, fd16178, adcbebd):** Dancing House `fit_ipr`; river bridge decks stay high (Charles Bridge), bridge walkways follow the deck; retaining walls as terrain steps (line kind 6, `pack/steps.py`, `render/worker/terrain-steps.ts`: 1120 steps from line pairs and OSM retaining walls, vertical stone walls, a level platform on each side); the hill starts right behind tunnel headwalls, 14 m tubes with level rails, tracks level 16 m before a mouth. Open: east Vinohrady portal ramp and the Legerova tunnel/stuck train, Náplavka peds in the water, Trojský most end ramps.
- **Walls and portals, part 2 (2026-12-04, 95a9701, 27a6ea6, e424500, 4db059c, d0d4281):** Legerova tunnel level by the portals, mouths join transitively; Husitská yard on a wall over the street (yard rule), one wall per step line through a cell; Letná: bridgehead underpass no longer forced (road no longer climbs the abutment), footways graded as benches where no road grades the ground, no walls between two paths on a bank; drowned jetty footways and walls in the Vltava dropped (16 lines, 1 wall); Dancing House towers raised to the IPR (Fred to its own roof with the Medusa, Ginger 35.6 m), walls standing on a tower roof kept; EDGE_NARROW: no kerb parking on narrow roads; parked cars sample the ground towards the road; head and tail lamps glow at night. Open: small wall stubs on Letná from road pairs, Vítkov train not re-checked in motion, Náplavka peds in the water, Trojský most end ramps.
- **Letná bank, part 3 (2026-12-04, stopped early at the weekly limit, not rebuilt in CI):** hillside paths and cycleways are graded together with roads (each vertex follows the nearest edge, a road keeps its flat zone; paths get their own 7/9 smoothing); a third line inside a pair band only blocks a step when it is a road or both are footways; a terrace keeps a vertex that grading put near one level on that side (`SIDE_BY_HEIGHT`, fixed the Štefánikův most tram dips); the Čechův most bridgehead underpass is a hill tunnel again (portal at its west mouth). **Still broken:** the tram junction at the Čechův most bridgehead (−310, −715) is pulled from 196.2 m down to 192.8 m by `Terrace.apply` (a step there, not grading; find it with the scratch step probe and either cut it where the trams cross or raise its top); cycleway 11498 −6 m at (−429, −690), cycleway 11520 −7.8 m at (329, −900), path 14745 −6 m at (195, −866), footways 19132/18475 +4 m near (−354, −695); small step slabs by the road at (−290, −735). Verify with drawn-ground sampling along each line (worst deviation and slope), then screenshots.
- **Terrain from DMR 5G (2026-12-07, plan `docs/terrain-hires-plan.md`):** the 5 m DMR 4G grid is replaced by ČÚZK DMR 5G as a 2 m raster from the ČÚZK image service (the LAZ readers are blocked by Smart App Control); 02_terrain writes `dem2`/`dem10`, every consumer uses `dem2`; LOD 0 terrain cell 10 → 5 m (LOD 0 bytes 8.2 MB over 49 tiles). Letná bank box: worst line off the drawn ground 6–8 m → 2.4 m, bridgehead trams −3.8 → ±1.7 m, steepest drawn slope ≤ 0.68. Perf (UHD 630, Medium): mean of means 28.4 ms, at most 310 draws; initial download 9.5 MB (was 6.3).
- **Roads through buildings, barriers, bridgeheads, ground checks (2026-12-07, cbb5da0, 611f583):** `passages.json` (`pack/passages.py`): 268 openings in 204 buildings a line really runs through (Smetanovo arches: two tunnels side by side, one crown), 10k grazing overlaps left as mapping offsets, 79 too low; walls (38) and terrain steps (162) reaching across a ground line's width cut (`pack/crossings.py`); bridge decks continued over a lower road under their land end (`pack/overpass.py`, 23, Čechův bridgehead); grading and terrace sizes in metres; wall bottoms settle on the LOD 0 drawn ground (`pack/drawn_ground.py`, 3823 lowered, none float); data checks `tests/test_data_ground.py`. Legerova portal: tracks level into the mouth. Open: ground tracks dip beside lower roads (241 steep 5 m steps in the pilot: Čechův and Štefánikův bridgeheads, Letná bank, Legerova throat; ratchet 2 %), 160 buildings with the ground over the eave at half their corners (hillside houses or bad eaves), 79 too-low sheds over lines (row at x 1795, z −1300…−1420).
- **Letná bank road, bridgeheads, walls, hillside houses (2026-12-07):** street profiles (class ≤ 7) on an even grade, humps and dips under 1 m taken out (`pack/flatten.py`); the Štefánikův bridgehead junction is no longer dug out or decked (`underpass.py` land-end cap, `overpass.AT_GRADE_M`); the terrace side rule picks the grading line by edge distance, only a track's band owns a vertex (the Letná wall no longer breaks every 33 m), and the terrace never raises the lower side nor lowers the upper side (Thunovská houses below the Castle wall). Pilot: track steps 229 → 158, buildings over the eave 160 → 135, wholly buried 13 → 6. Open: wall ends at stair gaps, Čechův bridgehead tram steps 0.4–0.58, pale mound at (−1645, −143); the Mošnova terraced block (−2741, 1736) is real (orthophoto), but its terraces are paved, not lawns.
- Next:
  1. Find the frame-time regression: Medium mean 31.45 ms against 26.1 before this session (agents explain about 2.5 ms).
  2. Bring the sim tick under 8 ms in the worst views (9–13 ms near Pařížská and Mánesova).
  3. Then macro calibration (proposal: 6 MSA iterations per round, 12 final) and a `?view=` link for bug reports.
  4. Station: platform canopies beyond the hall (OSM glass roof strips) and the park-level facade of the 1970s hall.
  5. Open from the 2026-12-03 list: 4 U Šalamouna passage (arch and soffit on the bridging block, facade kit); 16 National Museum terrace drawn in the copper roof colour (needs per-face roof colours in the pack); St Henry church roof intersection; remaining junction overlaps (now mostly trams or buses against cars; trams need an intergreen to clear); railway signals (OSM `railway=signal` is not exported yet); a better DEM for the tunnel-portal banks by the main station.
  6. From the elevation session: the Bubny deck step (1218, -1859; 8.2 m); road and rail tunnels follow the terrain (ground - 10 m) in `pack/lines.py`.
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
- Near-tree crown gaps
- Ground-floor portals and shopfronts
- Cubist villas
- Facade variety
- Night lighting
- Low-confidence landmark positions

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
