# M5 plan: Logistics, truck rules, enforcement, accidents, utility vehicles

Milestone M5 (ARCHITECTURE §11, §7.4, §7.7, §7.8, §7.19). **Done when:** a truck violation is stopped within **N = 8 minutes of agent time** (= 8 game minutes in Real time mode; at 1×, 4× and 16× agents move at the same physical pace, so the bound is in agent time). Tested end to end in Playwright (Part 6).

Written 2026-12-17. The user runs this milestone in Auto mode and does not approve the plan by hand. This file is the plan of record; STATUS tracks progress.

## Design decisions

### 1. Why N is in agent time
The clock runs 60× faster than agents at 1× (m4-plan "Two clocks"). A police car at 50 km/h covers 140 m per real second, so "8 game minutes" at 1× would be 8 real seconds: too short to drive anywhere. Agent time is the physical time cars live in, and in Real time mode it equals the clock. The test runs at 4× agent rate to stay short.

### 2. Rules are data
- Truck zones and bans: `data/curated/truck_rules.yaml` (sourced, `verified`; the three rules in §7.7 are marked "confirm in M5" and get confirmed or corrected by `fact-researcher`).
- Delivery windows and fleet shares: `data/curated/delivery_profiles.yaml` (supermarket, centre shop, parcel, garbage, sweeper, winter; hourly shares, `estimate: true` where derived).
- Places: distribution centres and depots (`logistics_sites.yaml`: parcel hubs, supermarket DCs, Pražské služby depots, TSK winter depots, police stations, tow-truck pound), waste schedules per district where published (`waste_schedule` in `delivery_profiles.yaml`; estimate where not).
- The pipeline turns zones into **edge flags** in `network.bin` (no new file): `EDGE_TRUCK6` (inside the >6 t zone), `EDGE_TRUCK35_DAY` (historic centre, >3.5 t weekdays 8–18), `EDGE_NO_TRANSIT12` (12 t transit ban). The flag bits are checked for collisions first (M4's flag 128 bug).

### 3. Vehicle classes
- One `vclass` byte per micro vehicle (car, van, truck 3.5, 7.5, 12–18 t, articulated, garbage, sweeper, snowplow, police, tow). Kinds get new ids in `sim/kinds.ts`; looks are Prague-plausible with plain colours, no logos and no text (municipal vehicles in a generic orange or green-white; police as silver with blue-and-yellow bands and a light bar).
- **Rendering:** instanced `ModelBatch`es, at most **6 new batches** (vans share one with per-instance options; rigid trucks one shape scaled per class; articulated; municipal body with option for garbage/sweeper/plough; police on the car batch with a livery option and a light bar; tow truck). Draws stay < 340 (now ≤ 310).
- Every new kind obeys the LOD window, spawns only in the buffer or at its source (depot, DC, police station), dissolves in and out (`render/fade.ts`); the pan tests count them.

### 4. Routing
Micro traffic picks turns by macro flows, not routes. Restricted vehicles get a **turn mask**: a link whose edge flags forbid the vehicle's class (by hour and weekday) is not taken unless the vehicle's destination lies inside (a delivery with a permit). Trucks spawned at the window edge pick a destination (DC, shop cluster, depot) and follow a precomputed **class shortest-path tree** (Dijkstra over the network with restricted edges excluded, built once per destination class at load, ~O(E log V) × a few dozen destinations; cached in the worker). The macro layer (11_demand_assignment) adds a heavy-vehicle class assigned on the allowed network, so truck densities per edge come from data.

### 5. Enforcement and accidents
- **Violations** are rolled per trip with small seeded probabilities (`world.rng.fork('enforcement')`): truck in a restricted zone, speeding (v0 factor > 1.2 on a stretch), red-light run (a car that keeps a stale green), bus-lane parking (a kerb parker on a bus-lane link), drink driving (night, erratic v0). Probabilities sit in `enforcement.yaml` (estimates, marked).
- **Detection:** fixed cameras (sections from data where published; otherwise none), or a patrol within 300 m with a line along the road. Undetected violations end quietly.
- **Response:** a police car (kind `police`) spawns at the nearest station if it is in the buffer, else at the buffer edge on the shortest path, routes with the class tree, pulls the violator to the kerb (`V.stopped`), both block the kerb lane for a stop time (3–6 min agent time), a fine row goes into the incidents log and the city-feed queue (`{t:'feed'}` message, UI later in M8), then both drive off.
- **Tow truck:** for bus-lane parking, after the stop the parked car is towed (car becomes a towed load on the tow truck, same id, then despawns out of view).
- **Accidents:** risk per vehicle-km from speeding, rain or ice (weather placeholder until M7: a sim flag `surface` 0 dry, 1 wet, 2 ice), at junction conflicts. An accident stops both vehicles, blocks their lanes (links' lane capacity drops; cars behind change lanes or turn off by the turn mask), police (and an ambulance placeholder, a white van with a stripe, until M6) respond, then a tow truck clears after the scene time.
- **Incidents first:** before building on `sim/incidents.ts`, every logged collision is classified (true conflict vs sensing gap vs spawn overlap vs tram arriving onto a standing car). Only true conflicts become accidents; the rest are bugs to fix or filter.

### 6. Out of the window
Only the micro window has agents. Out of it, violations and accidents are statistics (counts per hour from the same probabilities on macro flows) and appear in the log with a place but no agents. Nothing spawns in view to "show" them.

## Parts
Each part is pushed with green CI, `session-close`, and a short progress note to the user. Tick and frame budgets are measured with `npm run perf -- --tiers medium` (25 views, UHD 630) and the Node sim bench (`web/tests/e2e/tools/simbench.ts`).

| # | Part | Test | Tick budget (perf mean) | Frame budget (Medium mean of means) | Facts needed |
|---|---|---|---|---|---|
| 1 | **M4 carry-over:** sim tick, frame time, terminus fade-ins, CI pan flake, split `pack/grading.py` and `pack/steps.py` | perf table; Node sim bench; pan tests (desktop, phone) 0 pop-ins; new terminus appear probe 0 in-view fade-ins at 4 termini; pipeline pytest unchanged output (hash of packed files) | **< 8 ms** | **≤ 26.5 ms** (toward 25.66), shadows and look unchanged (contact sheet before/after) | none |
| 2 | **Macro calibration** (heavy class added later in Part 4) | `pytest -m data` calibration test: share of TSK sections within ±25 % | unchanged | unchanged | `traffic_counts.yaml` (have); maybe TSK profiles per hour |
| 3 | **Truck rules and logistics data:** `truck_rules.yaml`, `delivery_profiles.yaml`, `logistics_sites.yaml`, `enforcement.yaml`; pipeline edge flags | `pp validate-curated`, `check-coords`; data test: flagged edges lie inside the zone polygons, flag bits do not collide | unchanged | unchanged | zones (>6 t, 3.5 t day ban, 12 t transit), DCs, depots, police stations, waste schedules (≤ 4 researchers) |
| 4 | **Vehicle mix and logistics:** new kinds and models, delivery windows by hour, depots and DCs as sources, truck turn mask and class trees, macro heavy class | unit: trucks never enter a flagged link without a destination inside; hourly mix matches profiles ±10 %; pan tests count new kinds (0 pop-ins); contact sheet of models | **< 8 ms** (+≤ 0.4) | **≤ +0.4 ms**, ≤ 6 new batches | from Part 3 |
| 5 | **Accidents:** incident audit and fixes, risk model, lane blocking, response, rerouting | unit: accident blocks lane, cars reroute, tow clears; probe: logged incidents per minute split by cause, false ones → 0 or explained | **< 8 ms** | unchanged | none (weather is a placeholder) |
| 6 | **Enforcement:** violations, detection, dispatch, stop, fines log, tow for bus lanes | unit (fixture network): truck violation stopped < N; **e2e:** a forced truck violation (`spawn` command with `violate`) is stopped within 8 agent minutes in the pilot; pan tests | **< 8 ms** | unchanged | police stations, camera sections if published |
| 7 | **Utility vehicles and close:** garbage trucks by schedule, sweepers, snowplows (winter months, `surface` ice), M5 report, perf, visual sheet | unit: garbage trucks only in schedule windows; snowplows only Nov–Mar; perf; `docs/M5_REPORT.md` | **< 8 ms** | **≤ 26.9 ms** total | waste schedule, TSK winter depots |

### Part 1 in detail
- **Sim tick:** profile per system and per traffic phase in the perf views (stats already carry `msSense…msParking`); bring the worst views (Národní 3812 vehicles) under budget without lowering the tier's vehicle budget in view. Candidates: thinning the buffer to the budget (allowed by §7.3b), coarser substeps for far buffer cars, the obstacle rebuild, sense-ahead only near conflicts.
- **Frame:** profile agents (≈ 2.5 ms) and buildings (≈ 12 ms); keep the look and shadows (user rule). Candidates: agent batches' shadow pass culling to the shadow frustum, instance upload of only live ranges.
- **Terminus fade-ins:** a bus or tram that ends at a terminus in view drives on out of view along the road or track (a synthetic loop to the next out-of-view node, or a layover at the stop) instead of dissolving; one starting there enters from out of view.
- **CI pan flake:** cars at full presence on the landing snapshot spawned by the normal path; test the "pinned window vs real view after landing" theory with a forced-lag unit test; fix by keeping normal spawns off until the post-jump view message arrives.
- **Splits:** `pack/grading.py` and `pack/steps.py` into modules under 400 lines, byte-identical output.

## Risks
- Truck rules may be more detailed than three zones (permit exceptions, time windows by street). We encode what the official sources state and mark the rest.
- The sim tick budget is tight with new agents: logistics vehicles replace part of the existing van/truck share instead of adding to the vehicle count.
- Detection from real enforcement cameras: only where locations are published (TSK section speed cameras); otherwise patrols only.
