# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M6 — Events (fire, flood, outage, closures, emergency corridor)
Plan: `docs/m6-plan.md` (7 parts). Report at the end: `docs/M6_REPORT.md`.
Done when: the fire e2e passes (fire → units by travel time from real stations → corridor → out → repaired) and the flood matches the official zones (IoU per scenario). **Fire half met** (local run 1.6 min; CI pending at the time of writing).

### Done (2026-12-18)
- Part 1: CI pan fix, stepper split. Part 2: one closure model (`sim/closures.ts`, `closure-map.ts`): cars turn round, trams hold and a replacement bus runs (`transit/closed.ts`, `traffic/replace.ts`), walkways shut (`peds/closed.ts`).
- Part 3: dispatch by travel time from `emergency_stations.yaml` (`emergency/dispatch.ts`, a reverse Dijkstra); blue lights (1.3× the limit, through red at 10 km/h); the corridor (`traffic/corridor.ts`); fire engine and ladder models.
- Part 4: `fire.bin.gz` (`pack/sim_fire.py`: 16,686 buildings, 16,074 shared walls); fire model and system (`sim/events/fire-model.ts`, `fire.ts`), calls answered by traffic (`emergency/calls.ts`, `traffic/call-scenes.ts`), the event board in snapshots (`events/board.ts`, protocol `SimEvent`), evacuees and onlookers (`peds/gather.ts`), flames and smoke (`render/fx/fire-layer.ts`, 2 draws), soot tint (record flag bit 2), raised ladder (`KIND.ladderUp`), "Start a fire" in the info panel. Milestone e2e in `sim.spec.ts`.
- Fixed on the way: units on a call were rerouted away from closed links, stopped short of closures and dropped at the window edge.

### Next steps
1. Part 5, flood: pipeline 16_flood (IPR depth rasters with/without barriers, IoU report), runtime slider, closures, metro gates, barriers.
2. Part 6: outage (dark signals), tram breakdown, water main, marathon/demonstration; event panel and menu (i18n).
3. Part 7: `npm run perf`, `docs/M6_REPORT.md`.
4. Gaps to report: signal priority at station exits not built (units cross red slowly instead); dispatch uses free-flow times; buses at closures end like trams; flames look thin on big roofs; landmark models get no soot tint.
5. Files over 400 lines: `traffic/index.ts` (~480), `traffic/vehicles.ts` (~470), `traffic/scenes.ts` (431), `stepper.ts`.

## M5 — Logistics (done; `docs/M5_REPORT.md`)
Truck violation stopped within 8 agent minutes (e2e). Open from M5: calibration 44 % (target 70 %), bus lanes, seed-fragile scenario tests, M4 carry-overs (see M5_REPORT).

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
