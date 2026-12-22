# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current: M6b — polish before M7, all parts done (2026-12-22; `docs/M6b_REPORT.md`, plan `docs/m6b-plan.md`)
- Fourth round: signal poles clear of swept bodies (`sim/swept.ts`), exact body shapes (`sim/obb.ts`), U-turn rules, waiting within the zebra, Národní trams 87 → 17 s mean stand, engines on every side and overtaking (`traffic/{sides,overtake}.ts`).
- Part 5: floods with a course (`events/flood-course.ts`), barrier sections (`data/flood-sections.ts`), evacuation (`events/flood-evac.ts`), metro through shut stations (`transit/metro-flood.ts`), `ui/FloodCourse.tsx`.
- Part 6: random disasters, off by default (`events/random.ts`, `data/random-setting.ts`, `ui/RandomDisasters.tsx`).
- Part 7: soak and perf in the report; the 1.9 s freeze at the start of a flood fixed (`transit/segment-grid.ts`); modules split.
- Fifth round (open list + user points): lights per movement with arrow stages from OSM turn lanes (`traffic/{movements,signal-stages,lanes0}.ts`), trams on a service clock (`transit/service-clock.ts`), waiting groups (`peds/waiting.ts`), marks on the road (`render/roads/road-marks.ts`), fires (`fx/ladder-layer.ts`, `traffic/{stands,sides,call-scenes}.ts`), barrier lorries (`events/barrier-trucks.ts`), mud (`fx/mud-layer.ts`).
- Sixth round (disasters with crews): crashes of two with tow trucks (`traffic/{impact,scene-crash,load}.ts`), street works (`events/water-main.ts`, `fx/works-layer.ts`), dark districts (`fx/power.ts`), recovery tram (`transit/recovery.ts`), race and rally (`events/course.ts`, `fx/crowd-*.ts`), people leaving the water (`peds/closed.ts`).
- Misses: "Open" and "Sixth round" in the report (tick 8.6–11 ms in three dense views with the city running, nine files at 400–449 lines).

## Next, in order
1. M7 — Environment: write `docs/m7-plan.md` first (ARCHITECTURE §11).
2. The report's "Open" list, tick budget first (`tests/e2e/tools/simbench.ts` compares two versions).

## M6 — Events (done 2026-12-18; `docs/M6_REPORT.md`)
Done when: fire e2e (met, CI green) and flood IoU per scenario (reported; with barriers Q20 0.96, Q100 0.88; **without barriers Q100 0.51, a miss**: the IPR lines most likely assume the protection).
- Parts 1–4: closures (`sim/closures.ts`), dispatch by travel time, corridor, fire (`fire.bin.gz`, `events/fire*.ts`, `fx/fire-layer.ts`).
- Part 5: flood stage `12_flood` (`pipeline/prague_pipeline/flood/`, `flood.bin.gz`), runtime `events/flood.ts`, `flood-metro.ts`, `traffic/flooded.ts`, water as merged row runs (`fx/flood-layer.ts`, ~1 ms at Q100), `ui/FloodControl.tsx`.
- Part 6: outage (dark signals, officers: `events/outage.ts`, `traffic/signals.ts`), tram breakdown (`transit/breakdown.ts`), water main (`events/water-main.ts`, `fx/puddle-layer.ts`), marathon/demonstration (`events/city-events.ts`, `pack/sim_events.py` → `city_events.json`), `ui/EventsPanel.tsx`.
- Open from M6: flood pumping; fixed flood walls not drawn; buses at closures; free-flow dispatch; no soot on landmarks.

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
- Perf (2026-12-22, UHD 630, Medium, 25 views, paused): frame mean of means **24.3 ms**, at most 314 draws, sim tick mean **6.35 ms** (3 views over 8). Running with a flood: 7.4 and 12.7 ms at two views. Runs vary about ±30 % on this PC. `npm run perf -- --scen fire|flood` measures a scenario.
- Visual benchmark: **3.13** (2026-12-01).
