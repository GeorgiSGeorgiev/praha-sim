# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current: fix round 2 before M7, done (2026-12-23; `docs/FIX_ROUND2_REPORT.md`)
- Ground: smeared wall feet, walls cut by a bending path, pits beside walls without height (`pack/{step_smear,step_core,step_terrace,deck_level}.py`).
- Trains, stuck cars, zebras (`38cf3b5`); vines, hedges, garden walls (`content/greens.py`, `formal_gardens.yaml`, `garden_walls.yaml`).
- Landmarks: part types `fronts`, `crest`, `tiers` (`docs/landmark-models.md`); preview without a pack: `pp landmarks --out`.
- Building colours: `VIVID` in `render/light.ts`.
- Round 1 (`docs/FIX_ROUND_REPORT.md`): deck ends, era 67.4 %, traffic volumes 70.8 %, look 2.89. Misses: era (85 %), look (4.0), 60 fps on the UHD 630.

## M6b — polish (done 2026-12-22; `docs/M6b_REPORT.md`, plan `docs/m6b-plan.md`)
Eight rounds: signals per movement, crews and disasters, flood course and barriers, marathon, car park ramps, trapped cars. See "Open" in the report.

## Next, in order
1. M7 — Environment: write `docs/m7-plan.md` first (ARCHITECTURE §11).
2. "Still open" in both fix round reports.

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
- Perf (2026-12-23, UHD 630, Medium, 1080p; old and new one after the other): same within 5 %: 23 ms overview, 35 old town, 38.6 bridge tower; at most **350 draws**. Sim tick of round 1: 7.1 / 6.5 / 7.8 ms, not repeated. While another preview runs: `npm run perf -- --base http://localhost:4173`.
- Visual benchmark: **2.89** (2026-12-23, stricter reviewer; 2.78 at the start of the round, 3.13 on 2026-12-01).
