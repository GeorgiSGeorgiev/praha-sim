# M6b report (2026-12-22)

M6b is the polish round before M7 (`docs/m6b-plan.md`). All seven parts are done; what fell short is marked **Miss** or **Not done** in each section. The sections below are in the order the work was done, so an early miss may be fixed in a later round (see "Fourth round" and "Open").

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

## Second round (2026-12-22)

- **D, portal climbs: fixed.** The cause was in the render, not the shapes. A tram catching up on its timetable moves tens of metres per tick, and the render interpolated it from a draped point (y = 0, "on the ground") to a tunnel point, so it rode over the hill. Now the known height holds across a draped/height change, and a draped vehicle that jumps more than 20 m in a tick is not interpolated (`render/agents/sim-client.ts`). Vyšehrad portals 1, 10 and 24: rise 15–27 m → at most 1.4 m. Portals 15 and 16 rise 3–4 m. Portal 19 (Muzeum, 12 m) is a false positive: trams on the street at 222 m above a road tunnel whose floor is at 209.6 m. A new query, `simQuery('agent:<id>')`, maps an agent to its trip, section and drawn distance.
- **E, Klementinum: fixed.** A new pipeline rule, `level`, drapes any short stretch (under 40 m) of transit heights within 3 m of the ground between draped vertices (`pack/under.py`, with a pytest). All shapes through the passage now drape at street level. The first CI build failed: the rule's count was a numpy int64, which the JSON stage report could not write. Fixed in cad76ca.
- **Your hint, two-lane bottlenecks: fixed where the main road bends.** At Karlovo náměstí a two-lane one-way street (link 22160) bends at a junction into another two-lane street, with a one-lane side street leaving. The bend counted as a right turn, so both lanes were squeezed into the kerb lane at every such bend. Now a main road (same class, two lanes in and out, every other exit a smaller road) keeps its lanes side by side (`mainRoad` in `traffic/merge.ts`, with a unit test). Karlovo over 90 s: queued-car waits 147 → 89, heads waiting on a merge 38 → 8, heads waiting on the next link 42 → 21. **Not fixed:** at Národní (-340, 662) queues still end in box waits (63 with no holder: room beyond the junction, or a tram at the next link's start).
- **Your hint, too-careful left turns.** A left-turner now waits only for oncoming cars going straight through (not left-turners, and not cars braking for their own red), with the 4.1 s critical gap from the HCM, and never on a main road that bends. On the grid test the effect is within noise: 4 seeds, mean long wait 16–18 s for every variant. The courtesy test bound was loosened from 10 to 12 (observed 6–11 over seeds 5–8). I have not checked this in the app.
- **Stuck trams:** 8 places at 4×, 150 s each (Národní divadlo, Karlovo náměstí, Lazarská, Náměstí Republiky, Malostranské náměstí, Palackého náměstí, Václavské náměstí, Hlavní nádraží). No tram stood over 60 s; the longest stand was 58 s at Palackého. No two trams held each other. At Hlavní nádraží, buses at one stop (shape 392) and rail trains at the station platform (shape start) wait about 62 s each behind the one ahead. This is a queue that moves, not a deadlock.
- **4b, ladder: done.** The ladder truck turns its ladder up and then runs it out over 40 s after it arrives. Once the call is over it lowers the ladder over 30 s, and the call stays open until it is down (`sim/traffic/scene-units.ts`, the `ladder` vertex code in `render/agents/batch.ts`, per-truck progress in `render/agents/ladder.ts`). The fire-response test checks that the call waits for it. Checked in the app at Spálená: raised at work, then down, then gone. Unit planning moved out of `scenes.ts` (520 → 420 lines).

## Third round (2026-12-22, your Klementinum points)

- **Cars sinking in the building passage (your point 3): fixed.** For roads, the pack had no short-cover rule. A passage has no heights of its own, so its vertices were put 8 m under the street. They kept the underground flag, and cars were drawn there in the x-ray tint, sunk into the road. Now a connected run of road tunnel edges shorter than 50 m in all is a short cover: at street level, and no tunnel (`under.short_covers`, 87 edges in the pilot; pytest). Watched for 90 s at the passage: 2,759 vehicle samples, none underground or below the ground.
- **Walkers on the narrow tram street (your point 1): fixed.** OSM maps footways along Křižovnická that lie on the edge of the carriageway, beside the tracks. A footway or path running along a tram street up to 8 m wide, within 2 m of its track zone, is now dropped (`peds_rules.NarrowTram`; 329 pieces in the pilot). People take the arcade and the crossings. A footway across the street is kept. **To watch:** this also removes separately mapped narrow pavements along other narrow tram streets.
- **The missing crossing at Karlova (your point 2): fixed.** Karlova's pedestrian street and the bridge approach meet on Křižovnická without a mapped crossing, so nothing was drawn and people crossed as on a pavement. Now a walkway running over a street at grade, or two walkways meeting on it from both sides, gets a crossing over the carriageway (`pack/peds_cross.py`, streets of class 1–7 only; 403 added; pytest). The Karlova crossing has a zebra and pedestrian lights (its junction's signal controller is 30 m away).
- **Left turns, checked in the app.** Over 90 s at Karlovo náměstí, Národní and a third junction, no car waited more than 10 s at a give-way line, and no queue ended behind a left-turner.
- **Národní box waits: not a bug.** The queue heads wait for room behind trams queued at the Národní divadlo stop just past the junction, or behind cars. On the side street at (-342, 659) cars wait for gaps in the main-road flow, and the 20 s fail-safe lets them in.
- **4b:** firefighters at each engine (a pump operator, and a hose crew of two on a hose run toward the facade; one at the ladder's turntable), and a work light at the repair scaffolding. Both dissolve in and out with their scene (`render/fx/fire-crews.ts`, `scaffold-layer.ts`). Engines on every side and aggressive engines are not done.
- **New tools:** `simQuery('ped-near:x,z,r')` lists the walking edges by a point with their type, width and signal controller. `__praha.agentsNear(x,z,r)` lists the drawn agents with their flags and heights.

## Fourth round (2026-12-22: the open list, your Karlova points, Parts 5–7)

**The open list and your points** (commits 0ed2087, 6dca9f6, ea1cf88)
- **Signal poles:** they stand off everything a tram, bus or turning lorry sweeps (`sim/swept.ts`). Vehicles touching a pole: 23 → 2 and 19 → 2 at the two worst places. **Miss:** 279 signal heads have no free place and are not drawn.
- **Vehicles vanishing in view:** 6 → 2, 15 → 3 and 4 → 0 at the three places measured (exact body shapes, `sim/obb.ts`). At Klárov in a flood, cars in the water: 22 → 1.
- **Waiting people (your point):** they wait and cross within the zebra, and nobody waits on the join of its two halves. People on a refuge that lies on the tram track walk on.
- **U-turns (your point):** only cars, only on wide streets without tracks, never at junctions. **Trade-off:** cars caught at a closure in a narrow street fade out after 45 s, since they may not turn round.
- **Národní trams:** the mean stand fell from 87 s to 17 s. The cause was a tram and a person on a refuge waiting for each other. Republiky: mean 26 s, longest 82 s.
- **Fire engines on every side** (`traffic/sides.ts`): one stand per facade with a street within 25 m, up to three more. **Overtaking** (`traffic/overtake.ts`): on the tram track, or in the oncoming lane when it is clear with a 4 s margin. **Miss:** units still arrive later than their estimated travel time. At one fire the first was due after 159 s and came after 220 s; at Republiky due after 89 s, there after 179 s.

**Part 5, floods over time** (4a99753)
- Pick a flood by its peak (Q5 to 2002) and it runs its course in game time: 12 h warning, 48 h rise, 24 h peak, 72 h fall, 24 h clearing up (`events/flood-course.ts`; the shape is an estimate after June 2013). The card shows the discharge as a small chart, and buttons skip 12, 24 or 48 h. The slider is under "advanced".
- The mobile barriers go up in 24 sections, lowest streets first, about 40 h in all (`data/flood-sections.ts`). A section the water reaches first is given up and its streets flood. They come down in reverse as the water falls.
- Run through in the app at Q100: 24 of 24 sections stood in time, 318 roads closed at the peak, and 0 flood closures were left at the end. 13,166 residents left first (31,056 for 2002; census residents of the buildings the water would reach without barriers).
- Metro: trains run through shut stations without stopping. The whole network closes at the 2002 discharge, or when a late section lets water into a station; buses then follow the lines.
- **Simplified:** which section protects a street is "the nearest one", because the model only knows all barriers or none. Leaving residents walk off to somewhere 120–260 m away, not to a real shelter.
- **Not done:** trucks at the barrier sections (only crews of five), the mud tint after the water.

**Part 6, random disasters**
- Off by default, in the Disasters drawer: rare, normal or often (about 2, 5 or 12 per game day, game settings and not real frequencies), and a tick per kind. Floods and city events only when ticked. They happen near the view, at most four events at once, and the setting stays in this browser.
- Checked in the app at 16×: 6 started in about 50 s.

**Part 7, soak, performance, file sizes**
Soak at 17:00, 4×, 1 real minute per place (the baseline used 2.5, so compare rates, not totals); one run. "In view" counts what a viewer could see.

| Place | stuck 60 s / 120 s | sideways in view | through parked in view | through pole in view | gone in view |
|---|---|---|---|---|---|
| Václavské náměstí | 4 / 0 | 0 | 2 | 0 | 0 |
| Národní | 26 / 0 | 1 | 1 | 0 | 7 |
| Karlovo náměstí | 3 / 0 | 2 | 0 | 1 | 6 |
| Náměstí Republiky | 3 / 0 | 5 | 4 | 0 | 13 |
| Klárov | 5 / 0 | 3 | 0 | 0 | 5 |
| Malostranské náměstí | 2 / 1 | 2 | 0 | 0 | 3 |
| Národní, with a fire | 6 / 4 | 3 | 0 | 0 | 11 |
| Náměstí Republiky, with a fire | 13 / 10 | 1 | 0 | 1 | 21 |
| Klárov, Q100 flood | 0 / 0 | 11 | 2 | 0 | 8 |
| Malostranské náměstí, Q100 flood | 0 / 0 | 3 | 1 | 0 | 3 |

Against the targets of Part 0:
- **Met:** stuck over 2 minutes under 1 % (1 of about 980 vehicles) on an ordinary day; no pop-ins or pop-outs (also 0 in the e2e pan tests).
- **Missed:** with a fire, 14 of about 260 vehicles were stuck over 2 minutes (5 %). Sideways, through-parked and vanishing in view are far fewer but not 0; about 34 vehicles faded in view in 6 minutes. In the flood, 9 cars drove into water (3 in view).
- The soak printed 200–400 "pop-ins" at the first place of every run, in earlier rounds too. That was the counter: on its first frame everything on screen counted as new. Fixed after this run.

Performance (Intel UHD 630, Medium, 25 views, on a paused city as in earlier runs): frame mean of means 24.3 ms (24.0 before), at most 314 draws (budget 500), sim tick mean 6.35 ms (5.53 before; runs vary about ±30 %). **Miss:** 3 views over 8 ms: overview 19.1 (the first view, still loading), seifertova 9.1, parizska-near 9.0. With the city running and a flood: 7.4 ms at Václavské náměstí and 12.7 ms at the Lesser Town bridge tower; with a fire 8.0 and 16.3 ms. The bridge tower is over budget.

**Found by this:** starting a Q100 flood froze the simulation for 1.9 s, because every tram and bus line was compared with every closed street. Now only streets whose state changed are touched, and only lines near a new closure are compared (`transit/segment-grid.ts`, `traffic/flooded.ts`): longest tick 150 ms at the start, no spike while the water rises.

Split: `vehicles.ts` (488 → 253, `sense.ts`), `transit/index.ts` (450 → 344, `report.ts`), `app.ts` (513 → 433, `app-handle.ts`, `flight-watch.ts`), `scenes.ts` (474 → 435, `scene-report.ts`).

## Fifth round (2026-12-22): the open list, and lights, crossings and fires as in a real street

Measured with the real simulation in Node (`tests/e2e/tools/watch.ts` for streets; scratch probes for fires, not kept), at fixed seeds. One run per setting, so small differences are noise.

**Streets (your points at Karlova and Klementinum; the rules are general, checked at up to 24 places):**
- **Red lights.** Trams on red: 0 in 100 s at 24 places. Cars: 4 of about 700 crossings, nearly all at stop lines 20–25 m before the junction. Trams used to jump to full speed and to look only at the nearest obstacle.
- **Turn lanes and arrows.** OSM has `turn:lanes` for 1256 roads of the pilot. They now decide the lane, and a left or right lane of its own gets its own arrow stage and arrow head. The arrows are painted in the lanes. Phase plans of Prague's junctions are not published: the stages are derived from each junction (estimates).
- **People.** They cross on green, wait in a group off the kerb, let trams and blue lights pass, and do not stop on the road. Waiting through a green fell from 1356 s to 84–220 s over 6 places; seconds inside a tram from 1296 to about 27.
- **U-turns** in narrow streets are gone from the rules; what the counter still shows are drives round small blocks and turns at wide junctions.
- **Zebras and arrows** are laid on the street at eight points each, above the rails.

**Fires (your screenshot):**
- Engines drive to the burning facade and stand on the building's side. The ladder has three sections, turns to the building and reaches the roof's edge. Water starts at the engine's roof or at the ladder's tip, and only once hoses are laid (within 45 m).
- "On site" now means standing there. The card counts engines, ladders, police and ambulances apart. Over 8 fires, 28 of 29 drawn units arrived within 35 m of the facade; one of 30 was not drawn when it arrived.

**The open list:**

| Point | Before | Now |
|---|---|---|
| Tick at the Lesser Town bridge tower, city running | 12.7–16.3 ms (with a flood or fire) | 8.6 ms (no event; 5.5 ms in the Node benchmark) |
| Stuck over 2 min round a fire | 5 % | 0.6 % (0.4 % at the same places without a fire) |
| Units: planned / measured arrival | 170 / 247 s | 248 / 259 s |
| Signal heads without a place | 279 | 0 |
| Barrier lorries, mud after a flood | none | both; the mud fades over 30 game hours (estimate) |
| Zig-zags in tram shapes | 245 | 10 (7 of them near 1170–1420, -1220 to -1325) |
| Longest source file | 543 lines | 449 lines |

## Sixth round: every disaster with a crew, an order of work and an end (2026-12-22)

| Your point | Now |
|---|---|
| The line on the ground, stiff crew | It was the hose. It bends over the ground, the crew braces and moves, and water leaves the hose's nozzle too. A firefighter stands on the ladder where its jet starts |
| Police hit the engine; the trapped car vanished | Units keep a guard distance to each other (1 overlap over 9 fires, 17 before). Trapped cars wait or are waved through (10 vanished in view, 49 before) |
| Burst water main | Water spreads, people keep out, the street closes. A digger opens a pit, the pipe is mended, the pit filled, a second crew lays asphalt, the street opens. Cars caught inside drive out within 30 s (6 places) |
| Outage | The whole district goes dark: windows, street and shop lights. A few windows keep a weak candle light |
| Crash | Always two vehicles: the one behind, ahead or oncoming hits the clicked one, both dent at the contact. Police, a tow truck for the first car, a second for the other |
| Flood: people in the water | They walk out or go indoors: 1027 people in the water at six places, 89 a minute later (one game hour) |
| Flood barriers | Drawn as aluminium panels with posts; also when the discharge is set by hand |
| Marathon | Fences along the course, runners, cheering fans behind the fences, an arch at the start |
| Demonstration | A crowd before a stage, speakers with loudhailers, flags, signs with (invented, neutral) messages |
| Tram breakdown | After about 20 s a yellow recovery tram backs up, couples and pulls it away; the track opens as they set off. 6 of 6 places, 62-146 s in all |

Measured on the UHD 630 at 1280 x 720: the demonstration costs 48.5 to 45.6 fps and 3 draws, the marathon 50.5 to 44.9 fps and 4 draws; the sim tick stays at 4.3-7.0 ms on average. Fire units arrive as before: 28 of 30 on site within 540 s at six fires with the old and the new code, on average after 302 and 292 s.

Misses:
- Crash: at 1 of 9 places no second vehicle was near, so nothing happened; at 1 a tram stood on the spot and the wreck faded instead of being towed.
- The fixed flood walls (not the mobile barriers) are still not drawn.
- In the water a minute after a flood starts: 89 of the 1027, still on their way out.
- Fire engines still clip the corners of waiting cars (137 overlaps over 9 fires, 128 before).
- Times of the crews, the look of the recovery tram and of the works vehicles are estimates.

## Seventh round: engines at the fire, car parks, tunnels, a smooth flood edge (2026-12-22)

| Your point | Now |
|---|---|
| Fire engines too far away, water through a building, not aggressive | A unit looks 44 m ahead and picks a line: its own lane, the tram track, the oncoming lane, or the walkway when nobody is on it. Its stand is the one nearest the facade with a clear path for the water. The engines come into the street before the police, who used to stand in front of them with a queue behind |
| Cars circling (-517, 1310) and elsewhere | Route choice remembers where a car has been. Cars that came past the same spot three times: 0 at five of seven places, 1 at (-300, 700) and 1 at (1167, -691) |
| Palladium: dead ends, cars out of nowhere | 49 ramps into underground car parks, built from the mapped car park entrances and joined to the streets, with walls, a height bar and a P sign. In view, cars come and go only at the map edge, a ramp or a building's door |
| Double traffic lights | A two-way road passing through a light counted as a junction of its own, so a crossing got a second set. Now only a node where three roads meet is one, and the lights of one junction share a controller |
| Flood edge pixelated, Kampa floods | The depth is a smoothed texture. Two leaks closed (a 17 m gap and the open north end): behind the Kampa and Klárov barriers it stays dry up to 5,435 m³/s (about 3,000 before) |
| Marathon: sudden start and finish, gaps, closed upper road | Start and finish gantries with a clock, a start crowd, continuous course, runners at road height. Only the level the race runs on is closed. Barriers stay when you zoom |
| Demonstration gathers slowly | The crowd gathers on simulation time, so 4x and 16x speed it up |
| Tunnels | Heights along a tube are worked out between its mouths, and the streets are graded to meet them. Tunnel ends that do not fit: 35 of 117 (49 of 58 before the rule, ramps not yet counted); inside the detailed area 17 of 70, 11 of them with a step over 1 m |
| Cars waiting for ever, the odd junction (1167, -692) | Two causes, fixed for the whole network: roads that join side by side now each keep their own lanes, and a lane's reserved place no longer blocks the other lanes for good |
| Mud | At most 48 game hours: about 48 real minutes at 1x, 3 at 16x. Up to 8 washing trucks go round for the first 36 hours and leave a clean strip |

Police held back until the engines stand there, same three fires, 300 s, old and new: the first engine arrives as before (133 and 169 s). At (-300, 700) a second engine comes 7.5 m from the facade after 189 s (before: a ladder 40 m away after 257 s). At (1200, -300) one engine arrives after 272 s (before: none). At (477, -260) the police and the ambulance are no longer there within 300 s (before: 136 and 299 s).

Performance (UHD 630, Medium): paused, at most 315 draws and 8.8 ms tick in single runs (4.2 and 5.1 ms when the two highest were measured again for 12 s). With a fire 8.4 ms (bridge tower) and 7.7 ms (Václavské náměstí), with a flood 6.5 and 6.8 ms.

Misses:
- Tunnel ends still wrong inside the detailed area: Mrázovka (-1661, 1817), (-1634, 1825), (-1649, 1620); the main station garages (941, 603), (925, 539), (930, 530); (1311, 439) inside a building; Těšnov (817, -665), a step of 2.3 m.
- At the west mouth of the Těšnov tunnel half of the road has no asphalt drawn (older than this round).
- Fire at (1200, -300): engines still brush waiting cars (10 in 300 s) and are slow; at (900, 900) they stand 31 to 37 m away without a clear path for the water.
- The finish of the marathon draws 569 calls in one view, over the budget of 500.
- 101 mapped car park entrances got no ramp: 58 are passages, 20 lie in a building, 12 are too bent, 11 have no room.
- Longest single ticks with an event reach 190 to 320 ms (when the area loads).

## Eighth round: water on the wall, flames, a clean course, barriers that stop cars, missing underpasses (2026-12-22)

| Your point | Now |
|---|---|
| Water and ladder do not reach the building | Each jet lands on a point worked out on the burning house as drawn: a burning window it reaches, else the wall. From the raised ladder the water lands on the roof. The jet sweeps only the stretch of facade with a clear path |
| Preparations too slow | Crews start water after 12 s at the stand (estimate); the ladder is up after 22 s |
| Trapped cars; cars standing beside the engine | A car caught at the scene looks for a way round, turns, or, after a wait, fades out of view. Cars beside an engine with room pass it |
| Flames | New flame material: tongues that lick up from the windows, embers, glow on the wall, darker smoke. Still 2 draws |
| Marathon "cross-section" | The course met itself: it went twice to the middle of a street and back, and crossed the river once more than it had to. Fences were drawn along each pass, so one lay across the other. The course is now one line of 10.4 km that never meets itself, and no fence or fan stands on it |
| Marathon through buildings (791, -448) | The course keeps to streets clear of houses. One building is left on it: the gate of the Old Town Bridge Tower, which runners do go through |
| Flood: people stuck (-705, -161) | A path that only shut paths join to the rest is shut too, and the people on it go indoors or turn back. 32 went indoors, 91 turned back there, nobody was left |
| Barriers in the ground, cars through them (-695, -287) | Panels stand on the highest ground under them. A standing panel closes the street, its tram track and the walkways on it (58 streets with the whole line up); a bridge above stays open |
| Missing tunnel under the bridge (386, -862) | A portal on both sides, 5 m under the bridge head. The same fault was in the head of Čechův most (-333, -701) and under Národní at Divadelní (-532, 679): both have tunnels now |
| Tunnels crossing streets at the same height | Tunnels go down to 5.5 m under the ground. Shallow crossings in all data: 36 before, 22 now, of about 250. The Strahov and Malovanka ones are gone |
| Těšnov (817, -665) | The road is paved up to the tunnel wall, on both carriageways. The step is gone |

Tunnel and ramp ends in the detailed area that do not fit, same script on the old and the new data: 13 of 70 before, 18 of 78 now; with a step over 1 m 6 and 11. The number went up because of my change: at the Strahov and Malovanka ramps the cars used to drive on the surface over the tunnel, across the streets above it. They are under the ground now and come up in a step of about 2.5 m. (The 17 of 70 in the seventh round was partly wrong: the script read the ground before the detailed tile had loaded.)

Performance (UHD 630, Medium): marathon at most 236 draws in eight views (569 before; the finish moved). With a fire at the bridge tower the tick is 8.7 and 8.5 ms, and 8.8 and 8.5 ms with the version before, measured in turn: **still over the 8 ms budget**, and not because of the fire (its systems take under 0.05 ms). With a fire at Václavské náměstí 6.8 ms, with a flood at the bridge tower 6.8 ms. The new flames do not change the frame time (33 ms mean at the bridge tower, before and after).

Misses:
- The road down to the new Čechův most tunnel has a bump in the ground about 12 m before the west mouth: the cutting is narrower than the terrain grid can show. Cars dip behind it for a few metres.
- Tunnel ends that still do not fit: Mrázovka (-1634, 1825), a step of 2.1 m; (1311, 439) inside a building, 3.3 m; (1307, 1846), 1.6 m; the Strahov and Malovanka ramps (-1373, -1049), (-1452, -954), (-1803, -738), (-1834, -858), about 2.5 m; (2855, 2278) and (2945, 2249) at the edge of the area. A vehicle makes up such a step over the next metres instead of jumping.
- Service lanes that cross a main road in a tunnel at one height: (901, 618), (917, 619), (1004, 393), (-1373, 1529), (-1457 to -1482, 1665).
- Bridge decks only 1.6 m above a road: (-778, 1653) and (1150, -1157).
- A car caught on the street while a barrier goes up stands beside it for up to about 50 s before it gets away (seen at 2,600 m³/s, where nobody was left behind at (-705, -161) either).
- Fires: units at (1200, -300) arrive after 184 and 231 s (272 before), still slow.
- `closed.ts`, `scenes.ts` and `fire-layer.ts` are 418 to 448 lines long.

## Open

1. Sim tick over 8 ms with the city running in three dense views: Old Town Hall tower 11.0, Národní 9.7, bridge tower 8.6 ms (browser). The traffic, people and light changes of this round did not add to it at Národní and the bridge tower (Node: 8.65 → 8.62, 5.93 → 5.54 ms) and cost about 1 ms at the Old Town Hall tower (7.18 → 8.36).
2. With an event running the bridge tower stays over budget too: sum of the systems 8.8 ms with a fire (16.3 before), 9.9 ms with a flood (12.7 before); Václavské náměstí 7.9 ms with a fire (8.0 before).
3. Cars that still run a red now and then at stop lines far before the junction.
4. Vehicles still fading in view: not measured again.
5. Nine files between 400 and 449 lines (`app.ts`, `transit/index.ts` and `obstacles.ts` the longest).

## Debugging: what to do better next time

1. **Check the precondition before the effect.** No jets showed in 4 browser runs, and I tuned the camera, the time of day and the speed. The cause was that the engines were never drawn at all. A one-line query (each unit's slot and the kind drawn there) found it in one run. Rule: when something does not show, first query whether the thing it depends on exists in the sim, then look at the picture.
2. **Build the query tool before the probe.** The query tools used for most of the round were added late (`shape-near` with a shape filter, the per-trip drape mask, the fire unit slots); each one ended hours of screenshot work. The `sim-system` skill should ask for a `simQuery` row with the entity state (slot, kind, hold reason) in every new system.
3. **Make probes repeatable.** At 16×, game time ran into the night, the fire went out before the camera arrived, and two browsers at once crashed the GPU process. Probes need a fixed seed, `setTimeOfDay` before each shot, one browser at a time, and a "wait for the condition" step instead of fixed sleeps. A shared helper in `web/tests/e2e/tools/` would remove about a third of the scratch scripts.
4. **Measure twice before blaming a fix.** The soak at 5 min against the 2.5-min baseline, run once, cannot tell a regression from noise (Republiky 17 against 4 with one rule off). Soaks need 2–3 runs per setting, or a fixed seed with the same camera path.
5. **Change data rules narrowly, and count what they touch.** The first passage rule in `under.py` touched 2,366 vertices, including real underpasses. Printing the count per rule (the stage's `under` stats) caught it at once. Every new pipeline rule should log its count and have a pytest on the fixture before the 7-minute pack build.
6. **Read every CI log for `retry #`**, not just the run status (kept from M6). This round it caught two more flaky tests in the content e2e: a test waiting on the transient street-art toast (84031b4), and a real race where a landmark opened from search fell back to "Building" while its tile loaded (0ace75f). Both had been hidden behind green runs that passed only on retry.
7. **Suspect the render before the data.** For the portal climbs I first checked every shape vertex in the data (all right) before tracing one tram through the render interpolation, where the cause was. Rule: when the sim's own position is right and the picture is wrong, trace one agent frame by frame on the main thread first (`agent:<id>` gives its trip and section).
8. **Test what the stage writes, not only what it computes.** The `level` rule passed its pytest and failed in CI, because a numpy count could not be written as JSON. Stage tests now `json.dumps` the stats.
9. **Look at the longest tick, not only the mean.** The 1.9 s freeze at the start of a flood most likely dates from M6 (that code had not changed): the mean tick looked fine, and only the maximum in the scenario perf run gave it away. `npm run perf -- --scen fire|flood` now exists; run it for every new event.
10. **Check whether a file exists before writing a test with that name.** I overwrote `keep-clear.test.ts` with a new test; only the falling test count showed it (restored from git).
11. **A green run can hide a retry (again).** The last push was green with the fire e2e passing only on its second try: it read the main thread's event list once, right after the worker said the fire was out. Wait on the state you assert, not on a neighbour of it.
12. **Compare old and new code in the same benchmark before blaming a change.** The browser tick looked 2 ms worse; the old sources run through the same Node benchmark showed no change at two of three places.
13. **Measure an estimate against what it is used for.** Raising the units' estimate only made them set off later, so they stayed just as late. The fault was the moment they left.
14. **Aim the camera at the thing, then check it is there.** The first flood pictures of the sixth round looked at a street that stays dry, and the first count of people used a wrong filter and gave 0. A count in Node against the water cells settled it in a minute.
15. **Look at the picture after the numbers are good.** The distances and delays of the engines had improved, but the first picture showed the engine at the end of a queue behind the police car.
