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
- 2026-12-18 (M5_REPORT §6):
  - Junction gridlock at Klárov: tram rings up to 32, box waits name their blocker, people clear a vehicle's way or fade after 15 s.
  - Turn curves reach past bends near junctions (zigzag −55 %).
  - 1 m more behind long vehicles.
  - New probes: `jamprobe.mjs`, `wiggle.mjs`, `overlap.mjs`.

### Next steps
1. Check with the user that Klárov flows and the turns look smooth.
   - Open: a car that turned in behind a tram can stand with its nose beside the tram's rear section; it ignores sections whose middle is behind its front (`traffic/vehicles.ts`).
   - `stepper.ts` is 453 lines; split it.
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
- The smoke draw-call flake is explained: a frame that redraws the shadow map draws the scene twice (567 against 223). The test now takes the median of 15 frames.
- Carried over:
  - Era accuracy is 57.4 % against the 85 % target.
  - Orthophoto roof colours have no stated licence.
  - ZSJ 342068 has no census row.
  - Vítkov is recorded twice.
  - `test_terrain` LZW round trip fails locally (Smart App Control); it passes in CI.

## Latest perf / benchmark
- Perf (2026-12-18 01:47, UHD 630, Medium, 25 views): frame mean of means **23.82 ms**, at most 310 draws, sim tick mean **5.38 ms** (4.0–8.7; 1 view over 8). Runs vary about ±30 % on this PC.
- Visual benchmark: **3.13** (2026-12-01).
