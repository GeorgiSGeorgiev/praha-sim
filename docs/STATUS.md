# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current: M6b — polish before M7 (`docs/m6b-plan.md`, interim report `docs/M6b_REPORT.md`)
User decisions are at the top of the plan; run mode fully autonomous.
- Done and live (2026-12-21): Parts 0–3, Part 4 (fire data and render: jets, window flames, white smoke, scaffolding), user points A–E (trams at Národní, blinkers and courtesy, tram smoothing, portals, building passages).
- Done and live (2026-12-22): portal climbs (render interpolation, `sim-client.ts`), Klementinum passage (`under.py` level rule), main roads keep both lanes through a bend (`mainRoad`, merge.ts), left turns wait only for oncoming through traffic (4.1 s gap), ladder raise/lower (`scene-units.ts`, `render/agents/ladder.ts`). No tram over 60 s at 8 places.
- Done and live (2026-12-22, third round): building passages at street level for cars (`under.short_covers`), no walkers on narrow tram streets, crossings where walkways run over streets (`pack/peds_cross.py`), firefighters and hoses (`fx/fire-crews.ts`), the repair work light. Left turns checked in the app.
- Misses: zig-zags 245; engines on all sides and aggressive engines not done.
- Next, in order: `docs/M6b_REPORT.md` "Open". Rebuild dist (`npx vite build`) before probes; probes live in the scratchpad only.

## Next milestone: M7 — Environment (after M6b; write `docs/m7-plan.md` first)

## M6 — Events (done 2026-12-18; `docs/M6_REPORT.md`)
Done when: fire e2e (met, CI green) and flood IoU per scenario (reported; with barriers Q20 0.96, Q100 0.88; **without barriers Q100 0.51, a miss**: the IPR lines most likely assume the protection).
- Parts 1–4: closures (`sim/closures.ts`), dispatch by travel time, corridor, fire (`fire.bin.gz`, `events/fire*.ts`, `fx/fire-layer.ts`).
- Part 5: flood stage `12_flood` (`pipeline/prague_pipeline/flood/`, `flood.bin.gz`), runtime `events/flood.ts`, `flood-metro.ts`, `traffic/flooded.ts`, water as merged row runs (`fx/flood-layer.ts`, ~1 ms at Q100), `ui/FloodControl.tsx`.
- Part 6: outage (dark signals, officers: `events/outage.ts`, `traffic/signals.ts`), tram breakdown (`transit/breakdown.ts`), water main (`events/water-main.ts`, `fx/puddle-layer.ts`), marathon/demonstration (`events/city-events.ts`, `pack/sim_events.py` → `city_events.json`), `ui/EventsPanel.tsx`.
- Open from M6: flood evacuation and pumping; DPP/PVK vans; runners on the street; metro trains skipping closed stations; buses at closures; free-flow dispatch; no soot on landmarks; files over 400 lines (`traffic/index.ts` 448, `vehicles.ts` 471, `scenes.ts` 431); sim tick > 8 ms in 2 of 25 views.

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
- Perf (2026-12-18 afternoon, UHD 630, Medium, 25 views): frame mean of means **23.99 ms**, at most 313 draws, sim tick mean **5.53 ms** (2 views over 8: overview 8.6, wenceslas-museum-near 10.2). Runs vary about ±30 % on this PC.
- Visual benchmark: **3.13** (2026-12-01).
