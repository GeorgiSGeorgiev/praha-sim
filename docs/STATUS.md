# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M5 — Logistics, truck rules, enforcement, accidents, utility vehicles
Plan: `docs/m5-plan.md` (7 parts). Report: `docs/M5_REPORT.md`.
Done when: a truck violation is stopped within N = 8 agent minutes, tested end to end. **Met**: the e2e "a lorry in the truck zone without a permit is stopped within 8 agent minutes (M5)" in `web/tests/e2e/sim.spec.ts` passes; the stop took 172 s locally.

### Done this session (2026-12-17)
- Part 1:
  - Sim tick 12.5 → 5.6 ms, frame 28.9 → 24.0 ms (frustum cull).
  - CI pan flake fixed: the fade waits for the worker's real view.
  - Trams run on 400 m past a terminus.
  - Splits: `pack/grading.py`, `pack/steps.py`, `agent-layer.ts`, `traffic/window.ts`.
- Part 3 facts: `data/curated/truck_rules`, `delivery_profiles`, `logistics_sites` (incl. police), `enforcement`. Pipeline: truck-zone access bits (network.bin section 4), `logistics.json`.
- Part 4:
  - Vehicle kinds and models (`sim/kinds.ts`, agent batches), hourly mix (`traffic/mix.ts`).
  - Zone-avoiding lorries (`traffic/freight.ts`).
  - Delivery stops (`traffic/parking.ts`).
- Part 5 accidents: `traffic/accidents.ts`, `scenes.ts`, `routes.ts`, `response.ts` (police and tow truck routed in).
- Part 6 enforcement: `traffic/enforcement.ts`, the `lorries` query, the e2e test.
- Part 7 service vehicles: `traffic/utility.ts` plus service shares in `mix.ts` (garbage Mon–Sat by schedule, sweepers, gritters Nov–Mar).
- User traffic fixes:
  - High decks (`V_HIGH`, `obstacles.ts apart`): cars on a bridge ignore trains below.
  - Lane choice (`traffic/merge.ts`): kerb-lane entry on right turns, slip roads keep their side, passing and keeping right.
  - Lane-aware junction reservations.
  - On entering a link, a car takes its new lane's offset at once.

### Next steps
1. Watch CI for the high-deck data (pipeline change: about 25 min data rebuild). Check with the user that the bridge (1167, −32) and lane (1185, −140) spots look right.
2. Part 2 macro calibration: 34 % of 32 TSK sections within ±25 %, target 70 %. Worst: Karmelitská ×0.23, Vyšehradská ×2.34.
3. Sim tick over 8 ms in 7 of 25 views: overview 10.4, žižkov 11.2, manesova 10.3, parizska-near 9.8 ms.
4. Part 4 rest: depots and distribution centres as sources; a macro heavy-vehicle class.
5. Part 6 rest: speeding, red-light, bus-lane violations; bus-lane towing; city feed.
6. Buses dissolve at a terminus in view.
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
- Perf (2026-12-17 evening, UHD 630, Medium, 25 views): frame mean of means **25.98 ms** (after Part 1: 24.00), at most 310 draws, sim tick mean **7.31 ms** (5.0–11.2).
- Visual benchmark: **3.13** (2026-12-01).
