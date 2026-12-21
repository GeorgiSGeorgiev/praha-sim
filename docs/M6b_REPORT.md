# M6b report (interim, 2026-12-21)

M6b is the polish round before M7 (`docs/m6b-plan.md`). This report covers what is live after the push of 2026-12-21: Parts 0–3, Part 4 (fire) and the user's points A–E of 2026-12-21. **Parts 5 (floods over time), 6 (random disasters) and 7 (soak, perf, file splits) are not started.**

## What is live

| Part | Commit(s) | Result |
|---|---|---|
| 0 Watchability monitor | earlier | anomaly counters, `soak.mjs`; the baseline is in the plan |
| 1 Road network audit | 6caef4e | `pp.py net-audit`; stubs 8 → 0, junction kinks 324 → 141 |
| 2a Traffic fixes | 57fa011 | signal heads by the kerb, zebras drawn, turn signals, alternate turns at zebras, unit stands, parked cars in floods |
| 3 UI shell | d096fe4 | rail, drawer, top bar, incident cards, world markers |
| 4a Fire data | f58f192, 9240e21, 2b44889 | outlines, spread, occupancy estimates, evacuation, repair % |
| 4b Fire render | 1d02156 | water jets (engines' monitors and the raised ladder), window flames climbing floor by floor, roof flames above heat 0.65, smoke turning white under water, repair scaffolding |
| A Trams stuck at Národní | 37be47e | claims stop at the tram ahead, a ring breaker, junction boxes kept clear (unit test) |
| B Blinkers and courtesy | 37be47e | blinkers only at real junctions; a left-turner with 2+ behind it takes a shorter gap from 60 % of oncoming drivers |
| C Tram wobble | 37be47e | tram shapes smoothed (5 m half-window): zig-zags 442 → 245 |
| D Portals | 37be47e, 25291b5 | a known height is held on short segments at a portal; vertices within 15 m of a covered stretch take the ground height |
| E Building passages | 5ae3a38 | heightless holes in short covers drape at street level (241 vertices) instead of 8 m under it |

Unit tests: 258 pass. Pipeline: 488 pass.

## Measured after the fixes (honest results)

- **A, Národní:** no tram stood over 60 s in 60 s of watching (before: 19 stood over 120 s in 2.5 min). Soak at 4×, 5 min per place (twice the baseline length). Values are stuck 60 s / stuck 120 s / gone in view:
  - Václavské náměstí: 24 / 0 / 29;
  - Národní: 38 / 1 / 71;
  - Karlovo náměstí: 109 / 35 / 133;
  - Náměstí Republiky: 50 / 17 / 93;
  - Klárov: 0 / 0 / 66;
  - Malostranské náměstí: 14 / 3 / 28.

  **Miss:** Karlovo náměstí and Náměstí Republiky are worse than in soak 2c (stuck 120 s: 6 and 1 in 2.5 min). With courtesy turned off, Karlovo gave 27, so courtesy is not the cause there. Republiky gave 4, so courtesy may cost something there, or that is noise. The tram chains at Karlovo end at one person standing 1.5 m from the track. On top of that, about 20 trips run 4–10 km behind their timetable (bunching). Not fixed.
- **B:** on the grid test, long left-turn waits (over 30 s) fell from 10 to 8. The effect is real but small.
- **C:** 245 zig-zags remain, mostly under 2 m. A full fix needs the shapes smoothed in the pipeline with the track geometry (curve radii), not a moving average.
- **D:** portals 15 (rise 2.8 m) and 16 (4.0 m) are fixed. **Miss:** at the Vyšehrad portals 1, 10 and 24, trams still rise 15–26 m, and at Muzeum portal 19 they rise 12 m. Every shape vertex there has the right height (193 m; the drawn hill above is 212–220 m), and no draped vertex sits on the hill. So the rise comes from somewhere between the shape and the drawing: a trip whose sections are flagged draped. It needs a per-section trace at the portal.
- **E:** one shape through the Klementinum passage now drapes at street level. **Miss:** two other shapes through the same passage keep heights from the data, at +1.6 m and −2.6 m from the street. The passage rule should cover every shape that runs through a short cover, not only heightless holes.
- **4b:** jets, flames and white smoke were checked in the app (screenshot sent). Scaffolding passed its unit test, but I have not seen it in a screenshot. **Not done:** the ladder's raise and lower animation (it switches kind at once), the work light, firefighters with hoses, engines on all sides of the building, aggressive engines.

Two bugs found on the way:
- **Units at a fire were never drawn.** They arrived on their timers while the camera was away. Then the "stuck in view" rule dissolved them after 150 s, so no jets showed. Now a unit due or on site fades in at its stand when the scene is in view, and a unit held at its stand never counts as stuck.
- **Parked cars kept their turn-signal bit.** That bit is the same as the flood-damaged bit, so a parked car still signalling counted as damaged.

## Open (next session, in order)

1. D: trace the draped sections at Vyšehrad and Muzeum. E: extend the passage rule to every shape through a short cover.
2. Karlovo and Republiky stuck vehicles (the person by the track, timetable bunching); through-pole at Karlovo and Republiky; the Klárov flood in-water count; gone in view.
3. The rest of 4b: the ladder animation, the work light, firefighters, engines on all sides, aggressive engines.
4. Parts 5, 6 and 7 as planned. Files over 400 lines: `scenes.ts` (about 480), `vehicles.ts`, `transit/index.ts`, `app.ts` (498), `fire-layer.ts` (416).

## Debugging: what to do better next time

1. **Check the precondition before the effect.** No jets showed in 4 browser runs, and I tuned the camera, the time of day and the speed. The cause was that the engines were never drawn at all. A one-line query (each unit's slot and the kind drawn there) found it in one run. Rule: when something does not show, first query whether the thing it depends on exists in the sim, then look at the picture.
2. **Build the query tool before the probe.** The query tools used for most of the round were added late (`shape-near` with a shape filter, the per-trip drape mask, the fire unit slots); each one ended hours of screenshot work. The `sim-system` skill should ask for a `simQuery` row with the entity state (slot, kind, hold reason) in every new system.
3. **Make probes repeatable.** At 16×, game time ran into the night, the fire went out before the camera arrived, and two browsers at once crashed the GPU process. Probes need a fixed seed, `setTimeOfDay` before each shot, one browser at a time, and a "wait for the condition" step instead of fixed sleeps. A shared helper in `web/tests/e2e/tools/` would remove about a third of the scratch scripts.
4. **Measure twice before blaming a fix.** The soak at 5 min against the 2.5-min baseline, run once, cannot tell a regression from noise (Republiky 17 against 4 with one rule off). Soaks need 2–3 runs per setting, or a fixed seed with the same camera path.
5. **Change data rules narrowly, and count what they touch.** The first passage rule in `under.py` touched 2,366 vertices, including real underpasses. Printing the count per rule (the stage's `under` stats) caught it at once. Every new pipeline rule should log its count and have a pytest on the fixture before the 7-minute pack build.
6. **Read every CI log for `retry #`**, not just the run status (kept from M6). This round it caught two more flaky tests in the content e2e: a test waiting on the transient street-art toast (84031b4), and a real race where a landmark opened from search fell back to "Building" while its tile loaded (0ace75f). Both had been hidden behind green runs that passed only on retry.
