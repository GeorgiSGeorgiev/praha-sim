# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M5 — Logistics, truck rules, enforcement, accidents, utility vehicles
Plan: `docs/m5-plan.md` (7 parts). Report: `docs/M5_REPORT.md`.
Done when: a truck violation is stopped within N = 8 agent minutes, tested end to end. **Met**: the e2e "a lorry in the truck zone without a permit is stopped within 8 agent minutes (M5)" in `web/tests/e2e/sim.spec.ts` passes; the stop took 172 s locally.

### Done (2026-12-17; details in M5_REPORT §2, §5)
- Parts 1, 3, 4, 5, 7 done. Part 6 mostly done (bus lanes and drink-driving open). Part 2 at 44 %.
- Second round (evening):
  - Calibration 34 → 44 % (`demand/sections.py` mean cross-section, tram streets, cordon by side; `pp calibration`).
  - Lorry class `demand/heavy.py`, which feeds `macro_flows` section 2.
  - Bus run-on at termini (`transit/extend.py`).
  - Speeding and red-light running with fixed cameras (`traffic/violations.ts`).
  - Sim breakdown per system in `npm run perf`.
- User traffic fixes: high decks (`V_HIGH`), kerb-lane entry and keeping right (`merge.ts`), lane-aware junction reservations.

### Next steps
1. Watch CI for the second-round push (pipeline change: about 25 min data rebuild). Check with the user that the bridge (1167, −32) and lane (1185, −140) spots look right.
2. Calibration to 70 %: route choice is the limit (through traffic 64–76 %; riverside streets too low, Vinohrady too high; class-7 through streets nearly empty). Try turn restrictions from OSM and junction delays by movement.
3. Sim tick: wenceslas-museum-near 8.5 ms (traffic place 2.4 + window 1.9); the overview's pedestrian fill (4.3 ms, retries in view). A simple back-off thinned the crowds, so it was dropped.
4. Bus lanes: OSM `lanes:bus`/`busway` into 06_roads, then bus-lane parking and towing. City feed UI.
5. Bus run-on found a road for only 98 of 294 shapes (8 m start radius, 60° turns).
6. Seed-fragile scenario tests (police never arrives with seed 12; hitch.test).
7. Carried from M4:
   - Wilsonova right lane 2 m over the left one.
   - Tram bounce at the south Těšnov mouth (1143, −527).
   - Nusle bus shape drop (666, 2650).
   - 2 Bubenská tram segments on the deck.
   - Bubny rail bridge, HolKa V-dip, Karlín hump.

## M4 — Simulation core (done; `docs/M4_REPORT.md`)
Zero pop-ins in the pan tests; the timetable accuracy test passes. The full history of M4 rounds is in git log and M4_REPORT.

## M3 — Content (done 2026-12-02)
343 of 347 located records coordinate-checked. Open: IPR-only dome colours, 80 landmark models against photos, the Lesser Town gate detail.

## Blockers / decisions for you
- None blocking.
- The smoke test once read 554 draw calls in CI (a rerun passed; locally 223). Watch for it.
- Carried over:
  - Era accuracy is 57.4 % against the 85 % target.
  - Orthophoto roof colours have no stated licence.
  - ZSJ 342068 has no census row.
  - Vítkov is recorded twice.
  - `test_terrain` LZW round trip fails locally (Smart App Control); it passes in CI.

## Latest perf / benchmark
- Perf (2026-12-17 20:31, UHD 630, Medium, 25 views): frame mean of means **23.87 ms**, at most 310 draws, sim tick mean **5.25 ms** (3.8–8.5; 1 view over 8). Runs vary about ±30 % on this PC.
- Visual benchmark: **3.13** (2026-12-01).
