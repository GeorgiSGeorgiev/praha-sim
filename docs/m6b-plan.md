# M6b plan: watchability, disasters you can follow, and a new UI

**Decisions (your comments, 2026-12-18):**

- People giving way: A.
- Cars in floodwater: A and B mixed.
- UI layout: A, with disasters clearly visible and easy to track.
- Fire contagion: A.
- Water spray: A.
- Aggressive engines: A.
- Flood time scale: A, plus skip buttons for 12, 24 and 48 h.
- Metro: B, with replacement buses copying the metro lines whenever the metro closes, for any reason.

Run mode: fully autonomous.

## Context

M6 added fire, flood, outages and city events. Watching the city still shows bugs that break the illusion:

- traffic gets stuck;
- cars drive through signal poles and parked cars;
- cars appear and vanish at false dead ends;
- cars drive into floodwater.

The disasters are hard to follow:

- the fire is a few flames on the roof;
- no water is sprayed;
- a flood has no course over time;
- the barriers are not seen being built.

The UI takes too much of the screen, and each new feature makes this worse.

**Goal (your item 15):** the city should be satisfying to watch. This round fixes what breaks the illusion, makes each disaster readable from start to end, and replaces the panel stack with a UI that new features can extend. This runs before M7.

Rules stay as before:

- `sim/` talks only through `protocol.ts`;
- seeded RNG;
- instancing;
- every new kind fades in and out and is counted by the pan tests;
- under 500 draws; sim tick under 8 ms;
- push after each part and check that CI is green, including the logs: no `retry #1`.

---

## Part 0. A watchability monitor (first, so every fix is measured)

- Add cheap anomaly counters to the worker, sampled, with no allocations. Each one is exposed in `traffic` and `peds` stats and as a `simQuery('anomalies')` row list (kind, place, link):
  - **stuck**: a vehicle stopped longer than 60 s, by cause (a person, a car, a signal, a closure, a unit, unknown), from `Vehicles.whySlot` and the jam chain (`deadlock.ts`);
  - **sideways**: heading against motion by more than 35° at over 2 m/s;
  - **through-parked**: a moving body overlapping a parked body (the `bodies.ts` geometry);
  - **through-pole**: a vehicle passing within 0.5 m of a signal head;
  - **in-water**: a vehicle on an edge that is flooded now;
  - **in-view pop / vanish**: reused from the existing `pops()`;
  - **dissolve-in-view**: deadlock or stuck dissolves that happen in view.
- Add a soak tool, `web/tests/e2e/tools/soak.mjs`. It runs 10 game minutes at 6 known busy places at 4×, and with a fire and a flood running. It prints one row per place.
- Record the baseline numbers in the plan's report before any fix.
- **Targets at the end:**
  - 0 sideways, through-parked and through-pole in view;
  - 0 in-water;
  - 0 pops and dissolves in view per 10 min;
  - stuck over 2 min: under 1 % of vehicles.

## Part 1. Road network audit (item 14)

- **Pipeline audit**, a new `pp.py net-audit --area pilot` that prints counts and the worst 20 places:
  - (a) **duplicate path stretches**: a short car edge running beside a continuous path (within 4 m, roughly parallel) that leaves it and connects to nothing, or rejoins it. This is the case you see: a stub doubling the real path. Also two car edges within 3 m along at least 70 % of the shorter one;
  - (a2) **orphan pieces**: road sections or components connected to nothing at both ends, or not connected to the main network. These are removed (cars never spawn there);
  - (b) **false dead ends**: a dead-end node on a road that is not a service road, with another car edge within 12 m at the same level. These are gaps where the real street continues;
  - (c) **kinked junction paths**: turn or approach polylines with heading changes over 25° inside 10 m of a node.
- **Fixes in `06_roads`:**
  - drop duplicate stubs beside a continuous path;
  - merge duplicates, keeping the one with tags;
  - drop orphan pieces (components without a link to the main network; kept for drawing only, not as car paths);
  - snap gap ends to the nearby edge when the names match or the gap is under 4 m;
  - simplify vertices inside the junction radius before the turn curves are built.
- Each fix is counted in the stage report, with a pytest on the fixture.
- **Sources and sinks:** in view, cars may appear only at real driveways: service roads, parking entrances and the area edge (`window.ts`, the `dead` rule). At any other dead end, cars turn round. This removes the pop-ins at false dead ends even where a gap remains.
- **Sideways vehicles:** find each case with the new counter, which gives the link and the state (U-turn, parking manoeuvre, lane change or junction), and fix the cause. My guess is the heading during U-turn and parking animations, or the heading on links reversed by the snapping.
- **Wiggle:** re-run `wiggle.mjs` after the simplification. The target is to stay under 0.7 rad/km everywhere and to fix the 10 worst spots.

## Part 2. Traffic flow fixes (items 1, 2, 10, 11, 12, 13)

- **Signal heads in the road (2).**
  - Heads now stand at the junction node, offset to the kerb (`sim/lights.ts`), which puts them inside the crossing street.
  - Move each car head to its stop line: `s = length − junctions.stopBack[l]`, placed with `linkPoint` at the right kerb plus 0.6 m.
  - Tram heads go to the right of the outermost lane, not 2.2 m from the track.
  - Each head is checked against every carriageway near it. If it is inside one, it moves back along the link by up to 8 m, or is not drawn.
  - Pedestrian heads move to the kerb end of the crossing, outside the carriageway.
  - Unit test: no head inside any carriageway in the grid fixture.
  - Probe: through-pole stays at 0.
- **People giving way (1).** Measure first, with stuck by cause. The plan assumes the people at zebras and walkways are the main cause, then:
  - at a zebra, people do not step out when a car is within its stopping distance plus 1 s;
  - at a busy zebra, **turns alternate**: once 3 or more cars queue, or a car has waited 6 s, nobody new steps on until 2 cars have passed (`peds/crossing-wait.ts`, building on the `PRESS_AFTER_S` mechanism);
  - on shared surfaces, `YIELD_P` goes from 0.8 to 0.95, and a car that has waited 5 s always gets room.
  - **Decision A:** alternate turns.
- **Through parked cars (11).**
  - Find the cases with the through-parked counter.
  - Likely causes: kerb parking slots that reach into the lane on narrow streets, and parked cars missing from the sensing grid. Possibly also the U-turn swing.
  - Fixes: parked bodies go into the obstacle grid. The pipeline drops slots whose body would reach into the lane. The U-turn checks parked bodies in its room test.
- **Rerouting around blocks (13).**
  - Every unit standing on the road (a fire engine, a police car, a tow truck, an ambulance) becomes a lane closure of its own stretch (`sim/closures.ts`, reason "scene").
  - Routers then avoid it, and cars already on the link use the existing wait-then-U-turn (`traffic/closed.ts`).
  - New rule: a car standing 30 s behind a vehicle that does not move (not at a signal or in a queue) turns round if there is room. If not, the deadlock rules apply as today.
  - Cars whose route crosses a closure replan at the next junction instead of driving up to it.
- **Turn signals (your comment on 13).**
  - Vehicles blink their indicator from about 30 m, or 3 s, before:
    - a turn at a junction (left or right, from the turn's signed angle; straight on: none);
    - a lane change, pulling out from the kerb or a parking spot;
    - a U-turn or any detour from the planned route (blinking left).
  - Sim: a 2-bit `blink` per vehicle (0 off, 1 left, 2 right) in the agent flags (protocol `FLAG_BLINK_L` and `FLAG_BLINK_R`), set where the turn or the manoeuvre is decided (`turns.ts`, `closed.ts` U-turn, `parking.ts`), cleared once the turn is done.
  - Render: an amber lamp at the front and rear corner of the car's body in the vehicle shader, blinking at 1.5 Hz from a uniform clock. No extra draws.
  - Debug use: a probe checks that every turn and U-turn was signalled, with a counter for unsignalled turns.
- **Zebra crossings drawn (your comment).**
  - The crossings the sim uses (the pedestrian net's crossing edges, signalled or not) are drawn as stripes on the carriageway: white bars across the road, of road width, at the right level (decks).
  - They are instanced quads in one draw, built from the pedestrian net on the main thread, or in the road tile geometry when the tile is built.
  - This also shows where the sim thinks people cross, so it doubles as a debug tool.
- **Police blocking fire engines (12).**
  - Scene layout: engines take the kerb in front of the building, and the ladder takes the spot nearest the burning facade.
  - Police stop _upstream_ at the closure line, 30–40 m before the scene, angled across the lane. They block traffic for others, not for units.
  - Units ignore that closure (already the case) and the police car's body (a pass on the free side, see item 3).
  - **Engines never block each other:**
    - each arriving unit gets its own stand: a free kerb stretch at least its length plus 2 m;
    - stands are spread over **all approachable sides** of the building: streets within 25 m of each facade, the footprint outline from Part 4;
    - a later unit takes the next stand and never stops in the lane behind a parked one;
    - a leaving unit drives out forward in the free direction.
- **Cars in floodwater (10).** Measure with in-water first. Then:
  - (a) An edge closes when any part of its carriageway is under drawn water of 0.05 m or more. The model's per-edge closing discharge is recomputed in `pack/sim_flood.py` with the same depth threshold as the drawing.
  - (b) Cars never take a flooded link as "the only way on". They turn round, or dissolve out of view.
  - (c) No sources or sinks on closed links.
  - (d) **Parked cars on streets that will flood:**
    - most leave before the water arrives (an estimate of about 85 %), driving off and fading;
    - the rest stay. Once water reaches them they are **marked damaged**: mud-brown lower body, dark windows, a tilt, and no lights;
    - after the flood, tow trucks take them away one by one (the tow truck and scene logic of `scenes.ts`).
  - (e) **After the water is gone, everything reopens:**
    - each edge's flood closure is removed once the water falls below its closing discharge;
    - routes, walk paths, tram bands and the metro are restored;
    - a test checks that no flood closure and no `dead` link remains.

## Part 3. A new UI shell (items 7, 9, and the UI half of 8)

A registry-based shell. Each feature registers a **tool**: id, icon, label key, hotkey and panel component, in `ui/tools.ts`. Future features (policies, construction, statistics) are just new tools. Only one panel is open at a time; Esc closes it; everything is reachable by keyboard and has aria labels.

**Layout (decision A), "map first":**

- a thin top bar: title, search that expands, a compact clock and speed control, an incident badge and a settings gear;
- a left icon rail of 48 px: Lenses, Disasters, Collection, then future tools;
- one drawer of 280 px opens from the rail.

```
A:  [≡ Praha Sim] [🔍 search…]        [⏸ 1× 4× 16×  Fri 11:00]   [⚠ 2] [⚙]
    [L]                                                       [incident cards]
    [D]  ← drawer opens here                                  [  fire  ███░ ]
    [C]                 the city, full width                  [  flood ██░░ ]
                                                              [inspector card]
                                                              [minimap ▢]
```

- **Inspector (building info):**
  - a compact card, 300 px wide;
  - the header has the name, type and 3 key facts;
  - sections (architecture, history and facts, economy, actions such as "Start a fire") are collapsed by default;
  - it scrolls inside a maximum height of 55 vh;
  - "more" expands it.
- **Making disasters easy to follow (your comment):**
  - the badge on the top bar counts active incidents;
  - an incident card opens by itself for any new incident and pulses once;
  - each incident has a world marker on the map and a minimap dot;
  - the card's stage line is in plain words: "Engines on the way, 2 min", "Fire spreading to 2 buildings", "Water falling, 31 roads still closed".
- **Disasters drawer:**
  - a compact grid of disaster kinds;
  - choosing one enters a **place mode**: click on the map (a building for a fire, a street for a water main) or press Enter for the view centre;
  - the flood opens its own small scenario card (Part 5) instead of a big slider;
  - random disasters are set here (Part 6).
- **Incident tracker:**
  - stacked cards at the top right, at most 3 open, the rest as pills;
  - each card has an icon, a place name, the stage, a progress bar and the key numbers: fire intensity, units on site, buildings affected, evacuated people, roads closed;
  - "follow" keeps the camera on it, and "details" expands the card.
- **World markers:**
  - small icons above each incident, with a ring for progress, coloured red (active), amber (being dealt with) and green (over);
  - one HTML overlay projected each frame, capped at 12;
  - a click flies the camera there.
- **Milestone notices** (units arrived, contained, out, flood peak, water receding) are read out through the live region and shown in the card. There are no toasts in the middle of the screen.

## Part 4. Fire that grows, spreads and is visibly fought (items 3, 4, 5, and 16 for fire)

- **Ladder unit (your comment):**
  - the ladder stands at the burning facade it can reach, extends and raises, works, then lowers and retracts;
  - the unit leaves only after that, and every step is animated: `KIND.ladderUp`, plus a raise/lower progress value;
  - it is dispatched home or to the next call after the work is done, never left standing.
- **Fire growth (4).** The fire starts on one floor:
  - its windows glow and flicker;
  - flames come out of the windows and lick up the facade;
  - it spreads to the neighbouring windows and to the floors above;
  - it breaks through the roof when fully developed.
  - The smoke turns from black to grey and white once water is on it.
- **How the fire is drawn:**
  - **(a) Facade shader:** a fire byte in the building record (flag bits 3–7: intensity, plus the origin floor in the wall texel) lights the window cells within a growing radius from the origin, with flicker. Cost: one texture upload per tile at 2 Hz while something burns.
  - **(b) Window flames:** billboards placed on the facade at the lit window rows. They need the building's outline: `fire.bin` gets a simplified footprint (at most 12 vertices) per building (pipeline `pack/sim_fire.py`), and the floor height comes from the record.
  - Particle cap: 14 sites × (32 flames + 16 smoke), still 2 draws.
- **Contagion (4).** Fire spreads through shared walls (16,074 pairs in the pilot). Decision A: an unfought, fully developed fire sets a touching neighbour alight within about 10–15 min, and a fought fire rarely does. These are gameplay estimates and are labelled as such.
  - The UI card counts the buildings affected.
- **Water spray (5).**
  - Each engine on site has a nozzle: a monitor on the engine, or the ladder top for the ladder unit.
  - It shoots an arc of instanced droplets (a parabola, about 60 particles per jet) at a target point.
  - The target sweeps slowly across the hottest window cells of the facade, and the glow there fades first.
  - Steam puffs where the water hits.
  - 1 extra draw.
  - Firefighters are people standing at the engines, with hoses drawn as lines, and are fade-counted.
  - Decision A: jets plus firefighters. Engines spray from every approachable side, one stand per side.
- **Aggressive engines (3).** With blue lights and blocked:
  1. another lane in the same direction;
  2. the tram track where the street has one;
  3. the **oncoming lane** when it is clear for the distance needed plus a 4 s margin, checked against oncoming bodies every tick;
  4. a slow crawl through a red light once the junction box is clear.
  - Safety:
    - no overtaking within 15 m of a junction or on a curve over 20°;
    - abort and merge back when the gap closes;
    - never through a body;
    - a new anomaly counter for unit overlaps.
  - Decision A: steps 1–4.
- **Evacuation for fire (16).**
  - Residents leave through the door nearest the street; the door comes from the outline in (b).
  - The flow starts at the call and lasts over a few minutes.
  - The number of people comes from the building's population estimate: draw up to 30 and count the rest.
  - They gather at an assembly point across the street (people in `peds/gather.ts`).
  - The card shows "evacuated n / N".
- **Occupancy (your comment: offices show 1 or 2 residents).**
  - A building's people are its residents plus its workers or visitors by use:
    - residents come from the census, as today;
    - workers and visitors come from floor area (footprint × floors) × a density per use class (office, retail, school, hotel; curated estimates in `data/curated/`, marked as estimates);
    - this is time of day aware: offices are full on weekdays 9–17, homes are full at night.
  - Used for evacuation counts and shown in the inspector as "about n people inside now (estimate)".
  - It is computed in the pipeline per building (`09_population` or `14_pack`), with the time profile applied at runtime.
- **Repair after the fire (your comment):**
  - the soot stays until the repair begins;
  - reconstruction is drawn with scaffolding (an instanced lattice around the footprint, from the outline) and a work light;
  - the soot fades as progress rises, the scaffolding comes down at the end, and the card shows "repair n %".
  - Repair time is an estimate scaled by damage.

## Part 5. Floods with a course over time (items 6, 10, 16 for flood, 17)

- **Flood scenario** (it replaces the bare slider, which stays as "manual" under advanced):
  - pick a scenario (Q5, Q20, Q50, Q100, 2013, 2002);
  - it runs as a hydrograph (discharge over time):
    1. warning: flood activity levels 1–3;
    2. barrier deployment, section by section;
    3. the rising limb;
    4. the peak;
    5. the falling limb, as the water recedes;
    6. the aftermath: roads reopen as each one dries, mud tint for a day, the barriers are taken down.
  - The card shows a mini hydrograph with a "now" marker, the barriers built so far, closed roads and stations, and evacuated people.
  - **Time scale (A):** real-like in game time, in the 2013 shape: about 48 h rise, 24 h peak, 72 h fall, which is about 3 min real per day at 16×.
  - **Skip buttons** on the card: +12 h, +24 h, +48 h. These jump the scenario clock and the game clock together. The flood state (water, closures, barriers, evacuation and parked cars) is recomputed for the new time, and agents in view fade.
- **Barriers taken down:** as the water falls, the sections come down one by one in reverse order, once the water outside them is low enough. Panels sink, crews and trucks move to the next section, and when all are down they leave.
- **Barriers per section.**
  - The pipeline (`12_flood`) gives each protected cell the barrier section that protects it: the nearest section line on its flood path, as an approximation.
  - At runtime, a cell is wet if the discharge is high enough without barriers _and_ its section is not up yet. Water can therefore get in where crews are late, so the deployment visibly "controls" the flood.
  - Deployment order and times come from `flood_protection.yaml`, as estimates.
  - In view: panels rise one by one at the active sections, a truck and crew (people) stand at each, and the camera "follow" works on the deployment.
- **Evacuation for floods (16).**
  - Buildings in cells that will be wet at the forecast peak are evacuated before the water comes.
  - People walk to the nearest shelter in `flood_protection.yaml`, or to dry ground.
  - The card counts them.
- **Metro (17).**
  - Closed stations are passed without stopping: the train runs through at reduced speed with no dwell, keeping its schedule otherwise.
  - **Decision B:** only the threatened stations close, and trains pass through them. The whole network closes only above the 2002 level, or if a protecting section fails (water in where its section is not up).
  - **Replacement buses whenever the metro closes, for any reason:** buses run along each closed line, or along the closed stretch, stop by stop. Each stop is the street point nearest the station's entrances, and the route is the road between consecutive stops (`traffic/replace.ts`). Frequency is an estimate. They stop running when the metro reopens.
- **Cars and water** from Part 2 (10) apply here.

## Part 6. Random disasters and tracking (item 8)

- Random disasters are **off by default**, with a toggle in the Disasters drawer:
  - frequency: rare, normal or often (expected events per game day, estimates);
  - kinds to include: crash, fire, water main, tram breakdown, outage. The flood and city events are excluded unless ticked.
  - The sim uses the seeded RNG. Places are drawn where the kind makes sense (a fire in a residential building, a water main under a street).
  - The setting is kept in local storage, and the e2e tests force it off.
- Each event goes into the incident tracker and onto a world marker (Part 3), with progress:
  - fire: intensity and buildings;
  - flood: hydrograph;
  - outage: junctions manned and time left;
  - breakdown and water main: repair progress.

## Part 7. Soak, performance and report

- `soak.mjs` against the targets of Part 0.
- `npm run perf` with a fire and a flood running in 2 views.
- `docs/M6b_REPORT.md` with targets against results, STATUS and the efficiency log.
- Split the files over 400 lines as they are touched: `traffic/index.ts`, `vehicles.ts`, `scenes.ts`.

## Order and size

0 → 1 → 2 (bugs first: they undermine everything else) → 3 (the UI shell, which 4–6 build on) → 4 → 5 → 6 → 7. Each part is pushed and CI-checked on its own.

These are large parts:

- Part 1 needs a gis-pipeline subagent.
- Parts 4 and 5 need small pipeline additions: building outlines in `fire.bin`, and barrier sections per cell in `flood.bin`.
- Facts (shelters, deployment order, metro reopening time) go through `curate-facts`, marked as estimates where judged.

## Critical files

- **Sim:**
  - `sim/lights.ts`, `sim/peds/crossing-wait.ts`, `sim/peds/make-room.ts`;
  - `sim/traffic/{window,closed,corridor,call-scenes,scenes,vehicles,parking,deadlock}.ts`;
  - `sim/closures.ts`;
  - `sim/events/{fire-model,fire,flood,flood-metro}.ts`;
  - `sim/transit/index.ts` (skip stations, metro closure);
  - `sim/peds/gather.ts` (evacuation);
  - new `sim/anomalies.ts` and `sim/events/random.ts`.
- **Render:**
  - `render/fx/fire-layer.ts` and a new `fx/spray-layer.ts`;
  - `render/buildings/facade-shader.ts` (window fire glow);
  - `render/fx/flood-layer.ts` (per-section wetness, barrier crews);
  - `render/tiles/tile-view.ts` (`setFlag`, extended to a fire byte).
- **UI:** a new `ui/tools.ts` and shell; `ui/App.tsx`, `InfoPanel.tsx`, `EventsPanel.tsx` (becomes the Disasters drawer and incident cards), `FloodControl.tsx`; i18n en/cs.
- **Pipeline:**
  - `stages/06_roads.py` (audit fixes);
  - a new `net-audit` CLI;
  - `pack/sim_fire.py` (outlines);
  - `flood/model.py` and `pack/sim_flood.py` (section per cell, the depth threshold the drawing uses).

## Verification

- **Unit tests (vitest):**
  - no signal head inside a carriageway;
  - zebra turns alternate under a steady stream;
  - a unit on the road closes its stretch, and cars reroute or turn round;
  - fire spread within the chosen time, unfought;
  - an engine overtaking on the oncoming lane aborts when the lane is occupied;
  - a flooded section that is not yet built lets water in;
  - the metro passes a closed station without a dwell;
  - random disasters never fire when they are off.
- **pytest:** the `net-audit` counts on the fixture (a duplicate, a gap and a kinked junction are fixed); a section index for every protected cell.
- **e2e** (shared pages, kept around 8 min per job; a new spec gets its own matrix entry):
  - the UI shell works by keyboard: open the Disasters drawer, place a fire, see its incident card, follow it;
  - a fire scenario: windows lit, then spread to a neighbour, then spray, then out;
  - a flood scenario: barriers rising, water in where a section is late, the falling limb reopening roads, the metro closed and then reopened.
- **Probes:** `soak.mjs` against the Part 0 targets (in the report); `wiggle.mjs`; `overlap.mjs`; `jamprobe.mjs`; `npm run perf`.
- **Screenshots** of the new UI, the fire stages, the spray, the flood stages and the barrier building, sent to you.

## Baseline (Part 0, 2026-12-18, before any fix)

`soak.mjs`, 2.5 real min per place at 4×, 17:00. Pairs are [all, in view]; each vehicle counts once per kind.

| Place                | Vehicles | Sideways  | Through parked | Through pole | In water | Stuck 60 s / 120 s | Gone in view | Deadlocks |
| -------------------- | -------- | --------- | -------------- | ------------ | -------- | ------------------ | ------------ | --------- |
| Václavské náměstí    | 264      | 178 / 73  | 20 / 16        | 0 / 0        | 0        | 10 / 0             | 8            | 29        |
| Národní              | 182      | 83 / 49   | 59 / 1         | 41 / 0       | 0        | 90 / 17            | 26           | 24        |
| Karlovo náměstí      | 617      | 461 / 40  | 17 / 1         | 104 / 53     | 0        | 131 / 9            | 67           | 44        |
| Náměstí Republiky    | 217      | 362 / 92  | 44 / 12        | 75 / 32      | 0        | 12 / 2             | 45           | 24        |
| Klárov               | 127      | 360 / 172 | 21 / 2         | 33 / 15      | 0        | 0 / 0              | 41           | 8         |
| Malostranské náměstí | 61       | 83 / 41   | 1 / 0          | 47 / 8       | 0        | 0 / 0              | 12           | 12        |

Notes:

- The stuck vehicles are almost all behind a junction wait (`stuck_junction`), not people. At Národní the head of the queue is a tram stopped for hours behind a car that waits at its red light on the tram's path (Lazarská / Spálená).
- Sideways was judged against the end heading of a two-sample chord, which also counts fast turns at 4×; from now on the chord is judged against the mean heading of its ends.
- Through-parked and through-pole are mostly trams (tram kinds) over kerb-parked cars and signal heads on car lanes.

## Progress (paused 2026-12-19 for the weekly limit)

Committed and live (GitHub Pages, CI run 50381674509 green; the content e2e needed `retry #1`, fixed in 2b44889 by reading the collection count instead of the transient notice):
- **Part 1** (6caef4e, side session): `pp.py net-audit`, clean-up in `06_roads` (stubs 8 → 0, kinks 324 → 141, doubles 113 → 98: the rest are slip lanes kept on purpose; 33 false dead ends left for the web's turn-round rule).
- **Part 2a** (57fa011): signal heads at the kerb by the stop line (`lights.ts`, `traffic/carriageway.ts`), stop lines before tram tracks (`keep-clear.ts`), no kerb parking on tracks, zebras drawn (`render/roads/crossings.ts`), turn signals (`traffic/blink.ts`, amber in `agents/batch.ts`), alternate turns at busy zebras, U-turns behind standing units and before closed streets, unit stands at fires (`stands.ts`), parked cars leave a flood or stay damaged and are towed (`parked-flood.ts`), `traffic/index.ts` split.
- **Part 3** (d096fe4, side session): UI shell (rail, drawer, top bar, inspector folds, incident cards, world markers). Hand-over: shared notes `m6b-part3-ui-shell.md`.
- **Part 4a** (f58f192, 9240e21, 2b44889): `occupancy.yaml` (estimates), `fire.bin` v2 (outlines, residents, workers, profiles; 660 kB), spread per decision A, people inside now, evacuation over 5 min (≤ 30 drawn), jets / outlines / repair progress on the event board, card shows repair % and evacuated n/N. **The render side is not done** (nothing draws the jets, window flames, ladder or scaffolding yet).

Soak 2c (2026-12-18, same settings as the baseline; "jump" = transit moving > 45 m/s between samples in timelapse, split out of sideways):

| Place                | Sideways | Through parked | Through pole | Stuck 60 / 120 | Gone in view |
| -------------------- | -------- | -------------- | ------------ | -------------- | ------------ |
| Václavské náměstí    | 13 / 2   | 20 / 2         | 0 / 0        | 9 / 0          | 13           |
| Národní              | 11 / 0   | 3 / 3          | 26 / 0       | 54 / 19        | 41           |
| Karlovo náměstí      | 15 / 2   | 5 / 0          | 36 / 24      | 24 / 6         | 71           |
| Náměstí Republiky    | 27 / 4   | 12 / 9         | 33 / 18      | 1 / 1          | 58           |
| Klárov               | 15 / 4   | 16 / 0         | 5 / 3        | 0 / 0          | 23           |
| Malostranské náměstí | 10 / 5   | 5 / 0          | 10 / 3       | 7 / 1          | 3            |

Flood soak 2c (q 4020): Klárov in water 55 / 51 in view, gone in view 182; Národní in water 29 / 2. **Misses still open:** through-pole in view at Karlovo (24) and Náměstí Republiky (18); stuck 120 s at Národní (19, junction); gone in view 23–71; Klárov flood: cars counted in water (the counter now counts only cars that drove in: still 51) and many dissolves.

## Next steps (in order)

**Superseded 2026-12-21:** Part 4b and points A–E are live; the current list is `docs/M6b_REPORT.md`, "Open".

1. Part 4b render: `fx/spray-layer.ts` (jets from `e.jets`, nozzle at the unit, sweep across the facade from `e.shape`, steam), ladder raise/lower per slot, window glow and flames from the origin floor (`fire-layer.ts` from `e.shape`, heat), smoke white when `items[8]` (units) > 0, scaffolding while repair 0.2–1 (soot until then). Then engines from all sides (stands on other streets within 25 m), aggressive engines (plan item 3), the inspector line "about n people inside now".
2. Part 2 leftovers: Klárov flood in-water (find which links; flood closure depth vs the drawing in `sim_flood.py`), through-pole at Karlovo / Náměstí Republiky (rows via `soak.mjs` ROWS=1), stuck at Národní, gone-in-view.
3. Parts 5, 6, 7 as planned. Files near 400 lines: `fire.ts` 332, `vehicles.ts` ~480, `scenes.ts` ~440.
