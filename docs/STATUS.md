# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## In progress: M9 round 1, stopped 2026-12-27 with uncommitted work: **read `docs/m9-continue.md` first**

## Done before: M8 citizens and constructions, done 2026-12-25 (`docs/M8_REPORT.md`, plan `docs/m8-plan.md`)
Done when (met, `m8-finish.test.ts`): finishing a project changes the network, happiness and lorry routes, and undoing gives them back.
- Three bugs of the user first (window flicker, people wiggling, deadlocks `sim/traffic/jams.ts`), and shadows that glide.
- Projects `web/src/projects/`, `data/curated/constructions.C*.yaml`, sites `render/sites/`; traffic `demand/projects.py`, `sim/traffic/project-flows.ts`.
- Happiness `sim/mood/`, people `sim/mood/people.ts` + `ui/PersonCard.tsx`, map views `render/{home,area}-lens.ts`, city feed `sim/feed/` + `ui/feed/`.

## Polish round after M7 (38 points of the user), done 2026-12-24 (`docs/POLISH_REPORT.md`)

## M7 environment (done 2026-12-24; `docs/M7_REPORT.md` with a checklist of places, every point in `docs/m7-todo.md`)
Finish test met: weather and season change what people and traffic do (`weather-effects.test.ts`); no sound without its source (`sound.test.ts`).
- Weather `core/weather*.ts`, `render/weather-*.ts`; fairs and Christmas `core/fairs.ts`, `render/fairs/`; boats and birds `core/{boats,birds}.ts`.
- Air and noise lenses; sound `web/src/audio/` (all synthesised); rides `ui/ride.ts`; aircraft `core/aviation.ts`.
- Railway signals `core/rail-signals.ts` (`rail_signals.json`), school classes `sim/peds/school-groups.ts`, drink-driving `sim/traffic/violations.ts`.
- Landmark checks: loose parts, fronts behind walls, traffic lights. Misses: look 2.86 (4.0), 60 fps on the UHD 630, bus lanes, flood walls and pumping.

## Fix rounds 1-4 before M7 (done; `docs/FIX_ROUND*_REPORT.md`)

## M6b — polish (done 2026-12-22; `docs/M6b_REPORT.md`, plan `docs/m6b-plan.md`)
Eight rounds: signals per movement, crews and disasters, flood course and barriers, marathon, car park ramps, trapped cars. See "Open" in the report.

## Next, in order
1. The user checks M8 on the live site (places in `docs/M8_REPORT.md`), the sounds, and the buildings in `docs/POLISH_REPORT.md`.
2. Look round (ground floors, window grids, grey blocks, bare building sites; `docs/visual-benchmark.md`, last row), before M9.
3. M9 — scale-up and release (D0 ring and metro D in 3D), plan first. Points marked `[-]` in `docs/m7-todo.md`.

## M6 — Events (done 2026-12-18; `docs/M6_REPORT.md`)
Done when: fire e2e (met, CI green) and flood IoU per scenario (reported; with barriers Q20 0.96, Q100 0.88; **without barriers Q100 0.51, a miss**: the IPR lines most likely assume the protection).
- Parts 1–4: closures (`sim/closures.ts`), dispatch by travel time, corridor, fire (`fire.bin.gz`, `events/fire*.ts`, `fx/fire-layer.ts`).
- Part 5: flood stage `12_flood` (`pipeline/prague_pipeline/flood/`, `flood.bin.gz`), runtime `events/flood.ts`, `flood-metro.ts`, `traffic/flooded.ts`, water as merged row runs (`fx/flood-layer.ts`, ~1 ms at Q100), `ui/FloodControl.tsx`.
- Part 6: outage (dark signals, officers: `events/outage.ts`, `traffic/signals.ts`), tram breakdown (`transit/breakdown.ts`), water main (`events/water-main.ts`, `fx/puddle-layer.ts`), marathon/demonstration (`events/city-events.ts`, `pack/sim_events.py` → `city_events.json`), `ui/EventsPanel.tsx`.
- Open from M6: flood pumping; fixed flood walls not drawn; buses at closures; free-flow dispatch; no soot on landmarks.

## M5 — Logistics (done; `docs/M5_REPORT.md`)
Truck violation stopped within 8 agent minutes (e2e). Open from M5: bus lanes, seed-fragile scenario tests, M4 carry-overs (see M5_REPORT).

## M4 — Simulation core (done; `docs/M4_REPORT.md`)
Zero pop-ins in the pan tests; the timetable accuracy test passes. The full history of M4 rounds is in git log and M4_REPORT.

## M3 — Content (done 2026-12-02)
343 of 347 located records coordinate-checked. Open: IPR-only dome colours, 80 landmark models against photos, the Lesser Town gate detail.

## Blockers / decisions for you
- None blocking.
- The smoke draw-call flake is explained: a frame that redraws the shadow map draws the scene twice (567 against 223). The test now takes the median of 15 frames.
- Carried over:
  - Era accuracy is 67.4 % against the 85 % target (limit of the free data, see the report).
  - IPR gives two dates for the aerial photo (August 2026, June 2024); its licence is in ATTRIBUTION.md.
  - ZSJ 342068 has no census row.
  - Vítkov is recorded twice.
  - `test_terrain` LZW round trip fails locally (Smart App Control); it passes in CI.

## Latest perf / benchmark
- Perf (2026-12-25, end of M8, UHD 630, Medium, 1080p): 35.5 ms Smíchov sites, 28.2 Wenceslas, 40.9 Old Town. Sim step 2.3–5 ms close up, 8.5 in the widest view (limit 8, a miss). While another preview runs: `npm run perf -- --base http://localhost:4173`.
- Visual benchmark: **2.83** (2026-12-25; 2.86 the day before, 3.13 on 2026-12-01).
