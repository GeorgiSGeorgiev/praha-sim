# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M4 — Simulation core (plan: `docs/m4-plan.md`, 8 parts)
Done when (ARCHITECTURE §11): zero pop-ins in the Playwright pan test, and the timetable accuracy test passes.
- **Parts 1–7 (done 2026-12-02):**
  - 1 sim worker, protocol, LOD window, agent layer; 2 `network.bin`/`transit.bin` (10_transit); 3 PID transit at clock speed, timetable test passes.
  - 4 macro flows (11_demand_assignment, `macro_flows.bin`) drive traffic density and turns; traffic lens (estimate). **Calibration miss:** 34 % of TSK sections within ±25 % (target 70 %), median model/count 1.09.
  - 5 micro traffic (IDM, LOD window); 6 kerb parking (`traffic/parking.ts`); 7 pedestrians (8 archetypes, `sim/peds/`) on `peds.bin` (kind 5: 36k walkable edges, 9k spots; no benches or crossings yet). Rail-yard grading eases along the track network.
  - Pan test: local 0 pop-ins. CI (slow SwiftShader frames) failed on seeding after jumps; fixed: in-view seeding spawns dissolve in, frames after a stall longer than a leave fade are skipped (`gapFrames`, must stay < 1/4).
- **Part 8 and the 19-item user fix list (2026-12-02, late):**
  - Vehicles: junction reservations, Bézier turns, Prague car and tram models, x-ray tunnels in line colours.
  - People: data-driven density and tourist share (`footfall.yaml`), poses, prams and dogs, shopping bags.
  - Walls dissolve in by distance; gates where paths cross them; building doors (`render/props/street-props.ts`).
  - Sim tick 14 → 9 ms at the Medium cap.
  - Hlavní nádraží: a glass two-nave platform hall (new `shed` landmark part) and glass domes on the deck; St Ignatius has no doubled front or tower.
- Next:
  1. Find the frame-time regression: Medium mean 31.45 ms against 26.1 before this session (agents explain about 2.5 ms).
  2. Bring the sim tick under 8 ms in the worst views (9–13 ms near Pařížská and Mánesova).
  3. Then macro calibration (proposal: 6 MSA iterations per round, 12 final) and a `?view=` link for bug reports.
  4. Station: platform canopies beyond the hall (OSM glass roof strips) and the park-level facade of the 1970s hall.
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
