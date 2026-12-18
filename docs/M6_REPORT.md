# M6 report: Events (fire, flood, outage, closures, emergency corridor)

Written 2026-12-18 at the end of M6. Plan: `docs/m6-plan.md` (7 parts). Built in Auto mode, with one parent session and one gis-pipeline subagent for the flood model.

## 1. Verdict

**Fire half: met.** The fire e2e passes on CI: a fire starts → units are sent from the real stations by travel time → a corridor forms → the fire is put out → the building is repaired.

**Flood half: met with barriers, missed without them.** Each scenario's IoU is reported:
- With the barriers standing, the modelled extent matches the official IPR lines well: Q20 0.96, Q100 0.88.
- Without barriers, Q100 is 0.51, against the plan's target of ≥ 0.6. The plan assumed the official lines were drawn without the protection.
- The model check says the lines assume the protection. Troja, Karlín and Holešovice are drawn dry, although they lie below the Q100 water surface without the walls.
- `flood.yaml` now records this as an inference.

Budgets:
- Draws stay far under 500.
- The flood costs about 1 ms a frame.
- The sim tick mean is unchanged.
- Two perf views exceed 8 ms for the tick. One of them, `overview` at 8.6 ms, was over before M6 too.

## 2. Targets against results

### Done-when criteria
| Criterion | Target | Result |
|---|---|---|
| Fire e2e | fire → units by travel time from real stations → corridor → out → repaired | **Pass** (`sim.spec.ts`; CI run 50343876931 on 817d7d0, first attempt, 12 cars made way; earlier runs passed only on retry, see §5) |
| Flood IoU per scenario | reported; Q20 and Q100 ≥ 0.6 | Reported (table below); **Q100 without barriers 0.51: miss** |

### Flood IoU (pilot, model against the official IPR lines, CC BY 4.0)
| Scenario | Discharge (m³/s) | Without barriers | With barriers |
|---|---|---|---|
| Q5 | 1770 | 0.957 | 0.962 |
| Q20 | 2720 | 0.774 | 0.960 |
| Q50 | 3440 | 0.714 | 0.939 |
| **Q100** | 4020 | **0.514** | 0.876 |
| 2013 extent | 3210 | 0.801 | 0.827 |
| 2002 | 5160 | no open polygon exists (gap) | — |

At Q100, 1038 of 11,787 road edges close without barriers and 337 with them. Walking edges: 3727 and 1433.

### Plan parts
| Part | Planned | Built | Not built / differs |
|---|---|---|---|
| 1 CI and carry-overs | pan-test fix, seed-fragile lorry, stepper split | all | — |
| 2 Closures | one closure model; cars turn round; trams hold, then replaced; walkways shut | all (`sim/closures.ts`) | buses at a closure end like trams instead of rerouting |
| 3 Emergency | dispatch by travel time, blue lights, corridor | all | dispatch uses free-flow times; no signal priority at station exits (units cross red slowly) |
| 4 Fire | fire model, units, flames and smoke, soot, repair, evacuees | all | flames look thin on big roofs; landmark models get no soot tint |
| 5 Flood | stage, IoU, slider, closures, metro, barriers, water drawn | stage `12_flood` (named 16 in the plan), slider with Q buttons, road, tram, bus and walk closures, 8 metro stations shut at 2000 m³/s (estimate) with replacement buses, barriers deployed over 40 h, water as 1 draw | **no evacuation of flooded buildings to shelters; no fire engines pumping**; metro trains do not skip closed stations; OSM flood walls and the Berounka are not in the model |
| 6 Other events | outage, tram breakdown, water main, marathon/demonstration, event panel | outage (dark signals, priority rules, officers at the busiest junctions, trams held), breakdown (held, diverted, towed), water main (closure, puddle, repair), marathon and demonstration closures and crowds, event panel and menu (en/cs, keyboard) | **no DPP van, PVK van or excavator** (timers only); **runners are not on the carriageway** (crowds and spectators only); officers have no uniform; the marathon misses 3 streets with no road edge (Ovocný trh, 28. října, Karlův most) |
| 7 Perf and report | perf with an event in two views | `npm run perf` (25 views, no event) and a flood on/off measurement in two views (below) | events were not added to the 25 perf views |

### Budgets (`npm run perf`, Medium, UHD 630, 25 views, 2026-12-18 afternoon)
| Metric | Budget | Before M6 (2026-12-18 01:47) | Now |
|---|---|---|---|
| Frame time, mean of means | near 23.8 ms | 23.82 ms | **23.99 ms** |
| Draw calls, max | < 500 | 310 | **313** |
| Sim tick, mean of views | < 8 ms | 5.38 ms | **5.53 ms** |
| Views with sim tick > 8 ms | 0 | 1 (8.7) | **2** (overview 8.62, wenceslas-museum-near 10.20) |

These runs vary by about ±30 % on this PC. The second view over budget needs a look in M7. Its p95 frame is fine at 24.8 ms.

Flood cost (headed Edge, UHD 630, 240 frames, the flood off and then at Q100):

| View | Off: mean / p95 | Q100, first version (5 m cells) | Q100, row runs |
|---|---|---|---|
| Old Town by the river | 19.1 / 23.7 ms | 30.6 / 36.9 ms | **20.1 / 23.9 ms** |
| Karlín | 18.5 / 23.8 ms | 29.9 / 32.1 ms | **19.5 / 23.8 ms** |

The first version drew 203k 5 m cell instances at Q100. From far away these were tiny triangles, and they cost 11 ms a frame. The layer now merges each row's wet cells into runs on the CPU, but only when the discharge or the barriers change. That gives 26,692 quads at Q100, 1 draw and about 1 ms.

## 3. What each event does now

| Event | Start | Effect |
|---|---|---|
| Fire | info panel "Start a fire" | units dispatched from real stations; corridor; ladder; evacuees; soot; repair |
| Crash | event menu | police and a tow truck; the lane closed |
| Flood | slider 0–6000, Q5…2002 buttons | water drawn; roads, tram and bus bands and walkways closed by discharge; metro stations shut; barriers deploy over 40 h (game) |
| Power outage | event menu (district under the camera) | signals dark within 700 m; priority rules; officers at the 3 busiest dark junctions; trams held; 3 h (game) |
| Tram breakdown | event menu (nearest tram) | stops; trams behind hold; diverted after 15 min; towed after 40 min (estimates) |
| Burst water main | event menu | street closed 25 m; puddle grows to 16 m; repaired after 12 h (estimate) |
| Marathon / demonstration | event menu | the curated streets closed to vehicles; crowds at the venue and along the route |

## 4. Not done, or not good enough
- Q100 IoU without barriers is 0.51 (see §1). The official lines most likely assume the protection, so the "with barriers" figure is the fair comparison. The plan's target was set the other way round.
- There is no open 2002 extent polygon, so the 2002 scenario is not validated.
- Flood evacuation to shelters is not built. Neither are fire engines pumping at flooded blocks.
- Event vehicles are missing: the DPP help van, the PVK van and the excavator. The breakdown and the water main run on timers.
- Runners and marchers are not on the closed streets. Only crowds stand at the venue and along the route.
- Metro trains do not skip closed stations. The metro trigger of 2000 m³/s is an estimate.
- Earlier parts:
  - buses at closures end like trams;
  - dispatch uses free-flow times;
  - no signal priority at station exits;
  - no soot on landmark models.
- Files over 400 lines: `traffic/index.ts` (448), `traffic/vehicles.ts` (about 470) and `traffic/scenes.ts` (431).
- The sim tick is over 8 ms in 2 of 25 views.

## 5. CI
The flood and event-menu e2e first ran inside `sim.spec.ts`, and that job grew from 8.3 to 11.4 min. They now live in `events.spec.ts`, which is its own matrix job (`deploy.yml`), so the sim job is back to about 8 min (7.7 min on 817d7d0).

The fire e2e was flaky on CI: its first attempt failed the corridor check on the last three runs, and the retry passed. The cause was in the test, not the sim:
- The lorry test before it leaves the clock paused elsewhere.
- The traffic wait counted cars around the window's camera, which lags the `look`, so it passed at once on the old cars.
- The units then met no one in their 24 s trip from Sokolská. That trip passes in about 1.5 s real at 16×.

The test now runs the clock until more than 20 moving vehicles are within 300 m of the fire. It also reads a cumulative count of cars that began to make way (`traffic.madeWay`) instead of sampling the current one.
