# M6 plan: Events (fire, flood, outage, closures, emergency corridor)

Written 2026-12-18 in Auto mode (no manual approval). Scope: ARCHITECTURE §7.9–§7.12, §11.

**Done when:**
- A fire e2e passes: a fire starts → units are dispatched by travel time from real stations → a corridor forms → the fire is put out → the building is repaired.
- The flood matches the official zones: the overlap (IoU) of the modelled extent with each official zone is reported per scenario.

**Budgets for every part:**
- Sim tick < 8 ms in every perf view (today: 5.4 ms mean, one view at 8.7).
- Frame near 23.8 ms on Medium (UHD 630), with no visible quality loss in the normal view.
- < 500 draw calls (today at most 310).
- Every new kind (vehicle, person, effect) obeys the LOD window, blends in and out (`render/fade.ts`), and is counted by the pan tests.

**Rules:**
- `sim/` talks only through `protocol.ts`.
- Seeded RNG.
- No allocations in hot loops.
- Instancing for every new model and effect.
- Free data only; facts in `data/curated/` with sources.
- Push after each part, and check that CI is green on that push.

## Part 1. CI green and M5 carry-overs

- **CI pan test (done, 6bec4f7).** The camera's fly-to is timed by the wall clock (1.4 s). The app noticed a jump only by seeing the flight in progress during a frame. On CI, a SwiftShader frame stall of ≥ 1.4 s right after take-off landed the flight inside the first frame. The jump fade and the seeding never ran, and 45–56 agents showed at full presence on the landing tick.
  - The app now counts take-offs instead (`CameraRig.lastFlight().seq`).
  - The test now always stalls 1.6 s after take-off: the old code gives 26 pop-ins locally, the new code 0.
- **Seed-fragile lorry stop (done).** In 6 of 16 seeds the lorry left the area at its edge before the police came. A kept vehicle now stays in the area where it can. Result: 16 of 16 seeds pass; the unit test runs 4 seeds.
- **Scenes match held vehicles by agent id (done).** A freed vehicle index and slot reused in the same tick looked like the held car.
- **`traffic/stepper.ts` split (done).** It is now `stepper.ts` (207 lines), `control.ts` (235) and `advance.ts` (87). A 16-seed sweep gives identical numbers.
- **Still open: police and tow trucks stuck in the queue behind a crash on a busy link.** On the busiest link of the test grid, 6 of 16 seeds respond in 335–1219 s, and one is never secured. This is the Part 2 and Part 3 work (closures, turning round, the corridor). The 16-seed crash sweep becomes their test.

## Part 2. One closure model, and turning round

`sim/closures.ts` holds the closures. Each one has:
- an id and a reason (crash, fire, flood, water main, marathon, demonstration, police);
- its links, each with an optional blocked stretch `[s0, s1]`;
- the modes it closes (car, tram, bus, pedestrian);
- a start and an end.

The window's `dead` bits, the routers, transit and pedestrians all read this model. `scenes.ts` crashes move onto it.

**Cars:**
- No car turns into a closed link unless it has no other way on.
- On a closed link, cars stop short of the blocked stretch. After 8 s standing there they **turn round**: a short animated U-turn onto the reverse link where there is room, so no jump. On a one-way street they wait for the police to wave them back, which is a reverse along the link at walking pace.
- Cars that have not yet reached the blocked link choose again (as `reroute` does today).

**Transit:**
- A tram whose shape crosses a closed tram link holds at the last stop before it.
- After `DIVERT_S` (an estimate from `emergency_rules.yaml`) it turns back where a loop or crossover allows, or ends its trip with a fade at that stop. The trip is counted as replaced, and a replacement bus is spawned on a road route between the stops on each side of the closure.
- Buses reroute over the road network around the closed links and rejoin their shape.

**Pedestrians:** walkway edges near a closed stretch (within its width) are closed to new routes. People on them turn back.

**Protocol:**
- `closures` query.
- An `events` message (worker → main, sparse) listing active events with kind, place, reason and stage.

**Tests:**
- Unit (grid): a closure on a two-way link. No car enters it after 5 s. Every car that was on it is off within 60 s, and none fades in view.
- Unit: one-way closure.
- Unit: a tram held, then replaced.
- The 16-seed crash sweep from Part 1 passes once Part 3 is in.

**Budget:** closures are a few dozen links. The check is O(links of the closure) per tick, and nothing is added to the per-vehicle loop beyond one bit test. Expected cost < 0.1 ms.

## Part 3. Emergency services, priority driving, the corridor

**Facts:**
- `emergency_stations.yaml`: the HZS stations, ZZS HMP ambulance bases and hospitals with an emergency department (fact-researcher A).
- Police stations: already in `logistics_sites.police.yaml`.
- `emergency_rules.yaml`: corridor rule §41(8), right of way §41, signal priority (only at station exits), alarm levels, estimates (fact-researcher D).

**Pipeline:** `logistics.json` gets `emergency` with the stations (scene xy, type, units) and the rules' numbers.

**Dispatch (`sim/emergency/dispatch.ts`):**
- The nearest unit by **travel time**: a Dijkstra on the link graph from the scene back to every station node, using free-flow time with priority factors.
  - Roads with tram tracks and bus lanes keep 90 % of free speed under congestion.
  - Others use the macro speed at that hour, to model congestion that slows the response.
- Run once per call, in the worker, over about 25 k links: under 3 ms, amortised over 3 ticks.
- A station has a set number of units. A dispatched unit is busy until it is back.

**Priority driving (`traffic/priority-driving.ts`), for vehicles with blue lights (`Vehicles.blue`):**
- Up to 1.3× the limit (estimate; capped at 80 km/h in town).
- At a red light or a give-way, slow to 10 km/h at the stop line, then go when the junction box is free. The blue vehicle reserves the box from 40 m out, and others wait.
- **Signal priority** only at the exits of the stations whose signals the dispatcher switches (per `emergency_rules.yaml`).
- Router cost: as dispatch.

**The corridor (`traffic/corridor.ts`):**
- Each tick, for each blue vehicle (a few at most), the vehicles ahead on its link and the next link of its route within 150 m are marked `aside` (also oncoming ones within 60 m on two-way links).
- **On roads with ≥ 2 lanes in one direction:** the left lane moves 1 m left, the others 1 m right, and all slow to a crawl. The blue vehicle drives between lanes 0 and 1 (Czech rule §41(8), the *záchranářská ulička*).
- **On single-lane roads:** cars pull 1.3 m to the right and stop, and the blue vehicle passes 1.3 m left of the lane centre. Oncoming cars pull right too.
- The blue vehicle's leader search skips `aside` vehicles. When it has passed, they ease back.

**Units:** police car (exists), ambulance (exists), plus new instanced models:
- fire engine CAS (red, 8.5 m);
- ladder truck AZ/AP (10.5 m);
- PVK van and bus for later parts.

Units start at their station when it is inside the sensed area. Otherwise they start at the hidden edge on the station's side, timed as today.

**Tests:**
- Unit: corridor on a 2 + 2 lane grid. Cars shift aside; the blue vehicle's time over 500 m of a queued road is < 2× free flow.
- Unit: 16-seed crash sweep. Police and tow always arrive. Mean response under 400 s on the test grid.
- Unit: dispatch picks the station with the lower travel time, not the nearer one, when a river lies between.
- Pan tests count the new kinds.

**Budget:**
- Corridor: O(blue × vehicles within 150 m) per tick, < 0.2 ms.
- Dispatch: < 3 ms once per call, split across ticks.
- Frame: the two new models cost +2 instanced draws.

## Part 4. Fire

**Data:**
- 04's `adjacency.csv` (shared walls ≥ 2 m) goes into a new sim global `fire.bin`: per building its centroid, height, footprint area, the street point nearest its street edge, and its neighbours with shared-wall metres.
- The building index matches the tile attrs id, so the renderer can tint it.

**Model (`sim/events/fire.ts`):**
- Intensity 0–1 grows logistically. Fire-fighting reduces it from the first unit's attack.
- Every 10 s, spread to a neighbour has probability ∝ intensity × shared_m / perimeter. This is tuned so that about 3 % of fires spread (estimate from `emergency_rules.yaml`).
- States: burning → out → damaged (charred tint, smoke for a while) → repaired after days (scaled in game time; an estimate).

**Response:**
- Alarm level I is 2 engines + 1 ladder (estimate), plus an ambulance when the building is residential.
- Police close the street (Part 2 closure) once units are on site.
- Residents evacuate: people spawn at the entrance and walk to a spot 60–100 m away. Onlookers gather at the closure edge. Both fade out after.
- The ladder is placed at the street point, and the boom rises (a simple instanced pose).

**Effects (render):**
- Flames and smoke as instanced billboards. One instanced mesh per effect type, so 2 draws.
- They fade in and out with intensity, and drift with the wind (a fixed direction until M7).
- The building gets a damaged tint through its facade instance colour.

**Menu:** "Start a fire" on the picked building.

**Tests:**
- Unit: spread probabilities; the fire goes out once units work on it; states.
- **e2e (the milestone test, in `sim.spec.ts` on its shared page)**, at 8× speed:
  1. Start a fire on a building on a multi-lane street in the pilot.
  2. Expect the units dispatched from the station with the lowest travel time, from the dispatch query.
  3. Expect a corridor formed: at least one `aside` vehicle seen while a unit drives.
  4. Expect the fire out.
  5. Expect the building in the damaged and then the repaired state (the repair time is scaled for the test).

**Budget:** fire tick O(burning buildings) < 0.1 ms; effects 2 draws, ≤ 400 particles.

## Part 5. Flood

**Facts:**
- `flood.yaml` (fact-researcher B):
  - Chuchle Q-values: Q5 1770, Q20 2720, Q50 3440 and Q100 4020 m³/s, 2002 = 5160, 2013 = 3210.
  - Flood activity levels.
  - The IPR flood-line layers Q5/Q20/Q50/Q100, the zone categories and the 2013 extent (CC BY 4.0, ArcGIS REST).
  - **No open polygon of the 2002 extent exists** (a gap).
- `flood_protection.yaml` (fact-researcher C): barrier sections and their kinds, deployment time, metro flood gates, shelters.

**Pipeline stage `16_flood`:**
1. Fetch the IPR Q5–Q100 polygons and the 2013 extent (cached in `data/raw`, never committed).
2. Water-surface elevation (WSE) per scenario along the river chainage: sample the DEM along each official zone's boundary, where it touches dry ground away from barriers, and take a robust median per 100 m of chainage. Then:
   - interpolate between scenarios in discharge;
   - extrapolate above Q100 with the stage–discharge slope at Chuchle (2002 = 782 cm; estimate);
   - fill the IPR "protected" categories.
3. Depth rasters at 5 m over the pilot for a ladder of discharges: 1500, 2230, 2720, 3440, 4020, 4600, 5160 and 6000 m³/s, each **with and without barriers**.
   - Depth = WSE − DEM over cells connected to the river (flood fill).
   - "With barriers": the barrier lines (OSM `flood_wall` and curated sections) are walls up to the design level (2002 + 0.3 m).
4. **Validation:** IoU of the modelled extent "without barriers" against the official Q5/Q20/Q50/Q100 and the 2013 extent ("with barriers", as built in 2013), per scenario, written to `flood_report.json` and printed by `pp stats`. The target is IoU ≥ 0.6 for Q20 and Q100.
5. Output `flood.bin`: u8 depth (dm) per raster, gzip; links and stations flooded per raster step (closures precomputed).

**Runtime:**
- Slider 0–6000 m³/s, with the scenario names on it.
- The water surface is drawn as one mesh per visible tile from the depth raster interpolated between ladder steps, with alpha blending in (1 draw per tile, LOD-gated).
- Effects:
  - Roads deeper than 0.15 m close (Part 2), and traffic reroutes.
  - Metro stations with gates close at the curated trigger, and replacement buses run.
  - Residents of flooded buildings evacuate to the curated shelters (or the nearest dry spot).
  - Fire engines pump at flooded blocks.
  - "Deploy barriers" builds the mobile sections over the curated time, drawn as instanced panels rising section by section.

**Tests:**
- pytest: the WSE profile is monotone in discharge; IoU per scenario is reported, and Q20/Q100 ≥ 0.6.
- Unit: the slider closes the expected links.
- e2e: the flood slider at Q100 closes a riverside road and a station.

**Budget:** the flood tick only changes closures when the step changes. Frame: ≤ 1 draw per visible tile (about 12) while the flood is on.

## Part 6. Outage, tram breakdown, water main, marathon and demonstration closures, event UI

- **District power outage:**
  - Signals in the district go dark. Junctions fall back to priority rules: the signal-controlled approaches get give-way to the right, or the main road.
  - Police cars park at the 3 busiest dark junctions, with an officer person, and run a manual cycle with longer phases.
  - Trams in the district stop: their power is gone.
  - It lasts a chosen time (the 2025 blackout record as the example).
- **Tram breakdown:**
  - A tram stops. Trams behind it hold.
  - DPP technical help arrives (a van). After the clearing time (estimate) the tram is towed off and fades.
  - After `DIVERT_S` the trams behind divert or turn back (Part 2).
- **Burst water main:**
  - A closure of one link stretch, with a spreading water puddle effect (instanced decal).
  - A PVK van and an excavator arrive. Repair takes 6–24 h (estimate, scaled).
- **Marathon and demonstration:**
  - Closure sets from `events_calendar.yaml` (the Praha 1 street list).
  - Runners and marchers are people on the closed streets, with LOD and fades as today.
- **Event UI:**
  - A HUD panel lists active events (kind, place, stage, units on the way).
  - An event menu triggers each scenario: fire on the picked building, crash, outage in the district under the camera, tram breakdown, water main, flood slider, marathon, demonstration.
  - All strings go through i18n (en/cs), with keyboard access and aria labels.

**Tests:** unit per event (signals dark → priority rules; breakdown → held, then cleared; marathon closes the listed links); e2e: the event panel lists a started event and the menu works by keyboard.

**Budget:** each event is cheap (O(its links)); runners are pooled people within the people budget.

## Part 7. Report and close

- `npm run perf` (Medium, 25 views) with an event running in two views.
- The visual check of fire and flood screenshots.
- `docs/M6_REPORT.md`: targets against results, with misses reported honestly.
- STATUS and the efficiency log.

## Known gaps at the start

- No open 2002 flood-extent polygon. The 2002 scenario is validated only through the WSE extrapolation and the 2013 extent; this is reported, not hidden.
- Fire response numbers are estimates. The HZS yearbook was unreachable, so the UI shows them as estimates.
- Signal priority for emergency vehicles exists only at station exits in Prague (2019 pilots aside). The sim does the same.
