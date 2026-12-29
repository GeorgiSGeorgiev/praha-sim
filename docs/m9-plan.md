# M9 plan: working traffic, livelier streets, then the whole city ring by ring

Written 2026-12-26 on `9ab0133` (M8 done, CI green without retries, live). Everything marked "user" was asked for on 2026-12-26.
Status marks: `[ ]` open, `[x]` done, `[-]` missed or dropped, with the reason and the number.

## Order

| Round       | What                                                                                                                                                                             | Session       |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| **1**       | Traffic (9 steps), then life in the streets, labels, vehicle profiles, stops and stations, then follow camera, flyovers, more cars and trams, people, new events (parts 8 to 14) | the first one |
| **2, 3, …** | One ring of neighbouring districts per round                                                                                                                                     | one each      |
| **last**    | Live data, sharing a view by link, tiers, texts and credits, efficiency report, release                                                                                          | one           |

Traffic comes before the rings: every ring adds junctions, and a fault in the rules would grow with each of them.
A look round (2.83 of 4.0) and landmark models after the user's photos (`photos-and-sounds.md`) can run between rounds when the user asks.

## Limits of the free hosting (checked 2026-12-26, docs.github.com)

| Limit          | Value                                                                    | Today                                              | Rule for M9                                                           |
| -------------- | ------------------------------------------------------------------------ | -------------------------------------------------- | --------------------------------------------------------------------- |
| Published site | 1 GB                                                                     | about 25 MB as sent, 28 MB of data on disk         | **CI fails above 500 MB**, warns above 350 MB                         |
| Traffic (soft) | 100 GB a month                                                           | first visit 8.9 MB (measured 2026-12-28), so roughly 11,000 first visits | first visit stays under 10 MB; far districts load only when looked at |
| Deployment     | 10 minutes                                                               | seconds                                            |                                                                       |
| Build cache    | 10 GB per repository                                                     | 2.2 GB, raw data 0.54 GB of it                     | raw data under 3 GB; old entries fall out by themselves               |
| Artifacts      | 500 MB on the free plan; whether public repositories count is not stated | 46 kept packages, 943 MB                           | keep them 1 day instead of 7                                          |
| Computing time | free for public repositories with standard machines                      |                                                    | jobs split so none takes over 30 minutes                              |

Rough forecast (corrected 2026-12-28): the present area is 22.7 km², the city 496 km². By the size of the raw 3D data the whole city needs about 250 MB on the site,
so it fits; the table of all rings is under "Rounds 2 and on". Every ring measures its real MB per km² and updates the forecast here **before** it is published. The site must
also stay free of anything commercial.

---

# Round 1

## Part 1: traffic (user's text, steps in order, each its own change, tests after each)

> Vehicles still deadlock after the last changes. General solutions are wanted, not special cases for these scenes.

Pictures: `inbox/bugs/m9-A-B-junction-jam.png`, `m9-C-trams-overlap.png`, `m9-zebra-blocked.png` (local, ignored by git).

- **A.** A white truck is stopped in the middle of a junction. Two silver cars face its side, two black cars seem blocked by the silver ones,
  and traffic is stuck in every direction. The junction is wide and has free space, so this looks like a circular wait, not a lack of room.
- **B.** In the same picture, top right, a dark blue car drove onto the pavement corner by the crossing and waits there forever. A
  pedestrian stands next to it.
- **C.** Trams sometimes pass through other trams when turning.

### - [x] Step 1: Diagnose

- Add a debug view: for each stopped vehicle and waiting pedestrian, show what they are waiting for (who, which light or which rule), for how
  long, and the current manoeuvre.
- Reproduce A, B and C, and save them as repeatable test scenes.
- Tell the user briefly the cause of each, who is waiting for whom in A and B, and why the previous tests missed them. Then continue.
- **Found** (scenes in `web/tests/unit/sim/jam-scenes.test.ts`, view `?waits=1`): **A** lorry waits for car, car for lorry, a second lorry for a van. Entry looks only at directions, a
  holder standing 2 s is ignored, waiting times out after 15 to 20 s, and the solver frees one pair at a time. **B** the car covers the zebra, the waiting spot lies in the car's lane:
  person waits for car, car for person, the next person takes the spot (410 s at (454, -355)); the search for rings stops at people. **C** trams claim the middle line of their track, not
  their width or swing, ignore nearly opposite headings, and one of a ring drives through (up to 5.3 m deep). Earlier tests had no people beside vehicles, no trams against trams in
  curves, and used the driving code's own shapes.

### - [x] Step 2: Make collision checking reliable

- Collision shapes must match the visible vehicles, including every section of an articulated tram or bus, and how the ends swing out in curves.
- If two trams cannot pass each other in a curve or where tracks cross or merge, one waits before that section until it is free. Trams cannot
  reverse, so this must be decided before entering.
- Check all vehicle types for the same problem, not only trams.
- Add a separate overlap check for the tests that does not rely on the driving logic. Every later "no collisions" result must use it.

**Done.** What was wrong and what changed:

- _Trams:_ each tram claimed a 2 m wide middle line, not the room its sections sweep in a curve. Now `transit/track-conflicts.ts` works out
  metre by metre which stretches two trams cannot share, and `transit/track-rights.ts` grants a tram its way only up to a place where it
  stands in nobody's way. It keeps that until its tail has left. Buses settle their way with trams the same way.
- _Buses:_ 7 % of the bus-line metres in the built area ran inside an oncoming car lane, and up to 1.3 km in one piece reached into the
  oncoming tram track. `transit/bus-line.ts` moves the lines into their own lane at the start (left: 0.5 %; tool `trackcheck.ts`).
  Parked cars that stood on a bus line are gone from those spaces.
- _Shapes:_ the outline test (`collision-shapes.test.ts`) found the sweeper's brushes, the gritter's blade and the washer's spray bar outside
  their boxes. All fixed. The tow bar of the recovery tram stays outside on purpose: it hooks onto the tram it pulls.
- _Numbers:_ tram yard (three lines meet, nine trams): 17 of 40 random cases had trams in each other, deepest 4.14 m; now 0 of 140, none
  stuck. Eight places in the city, 400 s each: 23 tram or bus overlaps, deepest 2.1 m; now 0.
- _Left for steps 4 to 6:_ a car driving into the side of a tram that noses across a fast street, e.g. (1090, 204).

### - [x] Step 3: Traffic lights

Check every signal-controlled junction. Vehicle paths that cross or merge must never have green together. Each junction uses one of these schemes:

- Scheme 1: one direction goes first (straight, right and left), then the opposite direction.
- Scheme 2: both opposite directions go straight and right first. Then both turn left at the same time, passing each other without crossing paths.
  Only where there is a separate left-turn lane and enough room for both turns.

The crossing street then gets its turn in the same way. Also:

- Between phases, amber and a short all-red time, long enough for vehicles and pedestrians to clear the junction.
- Pedestrians never have green across traffic going straight. Turning cars may share green with the zebra they turn across, but must give way to people on it.
- Trams get a phase that does not conflict with crossing traffic.
- Every direction and every zebra gets green regularly.

**Done.** The old lights gave green by the directions of the streets: a left turn shared the green of the oncoming traffic, and trams ran with the street beside them.

- Now `traffic/signal-paths.ts` traces the drawn ways through each junction, and `traffic/signal-program.ts` puts only ways that do not meet into one stage: cars by movement, tram tracks, zebras.
  Shared lanes give scheme 1, own left lanes that pass each other give scheme 2. Amber 3 s, then all red for 1.5 to 5 s, by the longest way that has to clear. A zebra stays red once a cycle
  even where cars only turn over it, so that those cars get over too.
- _Check_ (`tests/unit/signals-pilot.test.ts`, second by second, judged by the drawn lines and not by the program's own measure): 330 junctions, 2886 pairs of ways that cross, 0 together;
  everybody gets green in every cycle. The check caught a fault in the first version (156 pairs in the stage for people).
- _Numbers:_ eight places, 380 s each: people who waited over 30 s at green 134 before, 57 now; the traffic that gets through is about the same. The rest of both is standing cars (steps 5 to 8).

### - [x] Step 4: Who goes first

Drivers often wait too long because neither side knows who should go. Where lights don't already decide it:

- Follow priority signs, otherwise give way to traffic from the right.
- Between opposite directions, cars going straight or turning without crossing the oncoming lane go first. Cars turning left across it give way.
- If it is still unclear, for example when cars arrive from all sides, pick exactly one to go first and keep that decision.
- When the way is clear, the driver goes after a short, natural reaction time.

**Done.** What was wrong: the old rules compared streets, not ways. A side street waited for any car on the bigger road whether their ways met or not, four cars from four sides all waited until one
had stood for 15 s and drove off whatever came, and after 20 s a car ignored who was in the junction.

- `traffic/moves.ts` works out the drawn way of every movement and the stretch two of them share. `traffic/right-of-way.ts` grants a car its way: signs first, else the right-hand rule, left turns
  yield to oncoming cars that do not turn left. A gap is judged by time, from the other's speed and distance and this vehicle's length. If each waits for the next, the one that has waited longest
  goes, and keeps its turn. Reaction 0.4 to 1 s. The time-outs are gone.
- `traffic/stand-back.ts`: waiting cars stood about 1 m inside the crossing street, so that turning lorries got stuck on them. They now wait clear of what a lorry sweeps.
- _Tests:_ `right-of-way.test.ts` (six scenes, among them two opposite left turns and cars and a lorry from all four sides).
- _Numbers,_ eight places, 380 s each, before and now: longest circle of waiting 318 s and 58 s; circles still closed at the end 3 and 1; step time 0.2 to 0.5 ms lower.

### - [x] Step 4b: Roundabouts (user, 2026-12-26; the text is the specification)

Implement proper roundabout logic, following Czech rules. First check how roundabouts currently work in the simulation, find all of them on the map, and tell the user briefly what is missing.
Example that is far too slow today: (-24, -271), 50.089936, 14.420865: vehicles wait too long until they enter. The zebras work as usual there, vehicles give way to people.

**1. Basic rules**

- [x] Traffic goes one way only, counter-clockwise. Vehicles enter by turning right.
- [x] Vehicles inside have priority. Entering vehicles give way (assume a yield sign at every entry).
- [x] Vehicles signal right before leaving, but not when entering.
- [x] On roundabouts with several lanes, vehicles choose a lane that suits their exit, move to the outer lane in time, and never cut across another vehicle. If they can't reach their exit
      safely, they go around once more.
- [x] Long vehicles need more space. Check the whole area their body sweeps.
- [x] Drivers give way to pedestrians on zebras at the entries and exits.

**2. Entering in normal and heavy traffic**

- [x] If the way is clear, drivers slow down and enter without stopping.
- [x] In heavy traffic, they enter at the first gap that fits their vehicle and leaves a safe distance to the next vehicle approaching the entry point.
- [x] Judge the gap by time, using that vehicle's speed and the entering vehicle's length and acceleration. A truck needs a bigger gap than a car.
- [x] Vehicles inside should not have to brake hard because someone entered.
- [x] Ignore vehicles that will leave before reaching the entry point, once this is clear from their signal and movement.
- [x] Drivers differ slightly: some accept smaller gaps, but always safe ones.

**3. Jammed roundabout: zip rule**

- [x] If traffic inside is moving slowly or in stop-and-go, and vehicles at an entry have no usable gap for a while, use the zip rule (zipper merge): a vehicle inside leaves a gap, one
      vehicle enters, then the next one inside goes.
- [x] Return to normal priority when the jam clears.
- [x] The zip rule must not fill the roundabout until it locks. A vehicle enters only if there is room for its full length. If traffic inside is not moving at all, nobody enters until
      vehicles inside can leave.
- [x] Vehicles inside don't block exits. If one exit is jammed, vehicles going to other exits should still get past where there is room.

**4. Trams crossing a roundabout**

- [x] Trams have priority over all cars, both inside and entering (assume "give way to trams" signs). Where there are traffic lights, everyone follows them, including trams.
- [x] Cars stop before the tracks, early enough to brake smoothly.
- [x] A car never stops on the tracks. It crosses only if there is room for its full length on the other side. This also applies in a jam and to the zip rule.
- [x] Cars wait until the whole tram has passed, and check for a second tram, also from the opposite direction.
- [x] A tram still brakes if something is on its tracks, and never drives through it.

**5. Fit with the existing logic**

- [x] Use the existing collision checking, deadlock detection and debug view. Show for each waiting vehicle whether it waits for a gap, a tram, a pedestrian, a zip turn or a full roundabout.
- [x] A roundabout where everyone waits in a circle is a deadlock and must be detected and resolved.
- [x] Don't change how normal junctions behave.

**Done when** these repeatable test scenes work:

- [x] light traffic: vehicles enter without unnecessary stops
- [x] heavy traffic: vehicles use safe gaps
- [x] a jammed roundabout: every entry keeps moving in turns
- [x] one blocked exit: the roundabout does not lock up
- [x] trams from both directions during heavy traffic and during a jam
- [x] a truck or bus entering and leaving
- [x] Long automated tests with heavy traffic and different random seeds: no collisions, no wrong-way driving, no cars stopped on tram tracks, no permanent deadlocks, and no entry that waits
      forever while others move. Report the longest and average waiting time per entry. Also check that normal junctions did not get worse.

**Done.** What was missing: roundabouts were unknown to the simulation. Each entry was judged like a side street, cars inside did not have priority everywhere, nobody looked whether the ring
had room, buses and trams going round were not seen, and at the example the stop lines lay where the ring's own traffic sweeps.

- _Found:_ the map data now marks them (`ACC_ROUND`); 13 in the built area. Twelve are whole; the one at (-3602, 3401) is cut open by the edge of the area and is driven as ordinary streets.
- _New:_ `traffic/roundabouts.ts` (rings, speed, room, zip rule), `traffic/transit-way.ts` (a car reckons with every tram and bus on its line, whole length, second one too),
  `traffic/track-crossings.ts` (nobody stops on rails that cross a ring or a street: 86 places), `traffic/grants.ts`. The debug view names a full roundabout and a zip turn.
- _Tests:_ `roundabouts.test.ts`: light, heavy (3 seeds), lorries, blocked exit, tiny, two lanes, trams both ways in light, heavy and jammed traffic. Bodies never touch, nobody drives the wrong
  way, trams never have to wait, nobody stands on the rails.
- _Waiting at the real ones_ (heavy traffic, 180 s, two seeds; mean / longest per entry in s): (-1844, -1445) 1.5 to 9 / 39, and the entry beside the main stream 21 and 72 / 105; (3639, 13) 0 to 9 / 18;
  (-3473, 3184) 1 to 8 / 20; (790, -3175) 1 / 7; (45, 498) 0 / 2; (2466, -1988) 0 to 6 / 18; (1222, 1677) 0 to 6 / 17.
- _The example_ (six seeds, 300 s): longest wait 20 to 66 s before, 17 to 52 s now; 43 to 56 vehicles through before, 46 to 56 now. The mean stayed at about 12 s: people on the zebras in and at the
  ring hold it up for most of that time (steps 5 and 6).
- _Normal junctions,_ eight places, 300 s: circles of waiting 47 and now 34, the longest 114 s and 29 s, open at the end 1 and 0; step time unchanged.
- _Left:_ in a ring of 13 m radius full of cars, with a tram every 30 s, the M8 jam code backs a car up onto the rails (scene kept, step 8; no such place in the area). Timetabled buses do not give
  way when they enter a ring, cars wait for them: they run on their timetable line.

The earlier rules still apply: physically plausible movement, no teleporting, no reducing traffic, no disabling collision checks, frame rate about the same. What cannot be solved is told.

### - [x] Step 5: Keep junctions and zebras clear

- A vehicle enters a junction only if it can also leave it: there must be room for its full length beyond the junction, even if its light is green.
- Before entering, it checks the whole area its body will sweep while turning, especially trucks and buses. This must not conflict with vehicles
  already in the junction or cleared to enter.
- Vehicles already inside have priority to leave. A new green light does not let others drive in until their path is clear.
- Most drivers also avoid stopping on a zebra. A few may still misjudge it.

**Done.** What was wrong: room was measured from the middle of the junction, so the last car of a queue stood with its tail across the crossing street; two cars could be let into the same last place;
nobody kept a zebra in the street clear.

- `traffic/exit-room.ts`: a car goes in only if it can stand clear with its whole length, beyond the crossing street and the zebra behind it. Places promised to others count as taken. How much room
  there will be follows from how far the one ahead can still drive. In a queue drivers stop before a zebra unless there is room behind it; 6 % misjudge.
- Who has its way and who is swept over was settled in step 4 (`moves.ts`, `grants.ts`), also at green: the way must be free first. New: of two cars going into one lane the one that gets there
  first by its speed goes first (the order used to flip on the way).
- _Tests:_ `exit-room.test.ts` (car and lorry behind a full street, with and without lights; two for one place; a zebra in a queue). Two more locked junctions of scene A open by themselves now, three
  of the hardest are left for step 8. Roundabouts with trams let through 94 to 114 vehicles in 300 s, 66 before.
- _Numbers,_ eight places, 300 s, step 4b and now: circles of waiting 34 and 24; step time 0.4 to 0.9 ms lower. One circle at (900, 200) is still closed at the end (steps 7 and 8).

### - [x] Step 6: Pedestrians at blocked zebras

In a traffic jam, people wait for a long time even when their light is green. Find out why.

- If the zebra is blocked by stationary cars, people with green walk around them or squeeze through the gaps, as in real life.
- They do this only where the gap is wide enough and the vehicles are standing still. Drivers don't move off until the people next to them are clear.
- While squeezing, people may slow down, turn sideways and lightly brush cars, objects or each other. A very small overlap (a few centimetres) is
  allowed. They must never visibly walk through anything.
- No overlap is allowed with moving vehicles, or between vehicles.

**Done.** Why they waited: at green everybody stood at the kerb as long as _any_ vehicle touched the straight way over, however much room there was beside it; and without lights a car standing on the
zebra counted as one that comes.

- `peds/zebra-gaps.ts`: a gap between standing cars, or behind the last one, at least 0.72 m wide, away from the junction first, never past a tram or bus. People go to it, then through it at two
  thirds of their pace. From one zebra to the next they wait on the corner between them, not on the road (they stood there in the way of the cars, which was one half of scene B).
- _Moving vehicles:_ cars saw only who stood right before their bonnet, and hit people on zebras at 20 to 30 km/h for a fraction of a second. `peds/on-zebra.ts` and `traffic/zebra-people.ts`:
  a driver looks at everybody on the zebra ahead, also behind the corner, and stops if one of them will be in the lane when the car gets there.
- People and bicycles that wait on a metre of pavement stood inside each other; the group now stands further back, off the road (`waiting.ts`).
- _Tests:_ `zebra-gaps.test.ts`, `zebra-people.test.ts` (fails without the look ahead), `waiting.test.ts`. Two more of scene B open by themselves; one is left for step 8.
- _Numbers_ (eight places, 280 s each, seeds 1 and 2, twice the usual traffic, before to after): longest wait at green 41 to 26 s, waits of more than 30 s 27 to 0, contacts with moving vehicles 164 to
  51 (on zebras 55 to 7, seed 1), people standing in each other 1759 to 1163 s. _Not solved:_ the rest of these, mostly bicycles in a tight group (up to 0.7 m), and 0.2 s contacts on footways and
  squares that cars use too.

### - [x] Step 7: Detect deadlocks

- Track who is waiting for whom, for any number of vehicles, including trams and pedestrians. A closed circle of waiting is a deadlock.
- As a backup, treat any vehicle that is stopped for too long without a valid reason as stuck. A red light, a tram stop, or a queue that will
  move is valid. A queue whose front is deadlocked is not.

### - [x] Step 8: Resolve deadlocks

- (from step 4b) No plan may end with a vehicle standing on rails: `roundabouts.test.ts`, the small ring with trams.
- Handle the whole blocked group together, not each vehicle or pair separately. Hold new traffic outside the junction while this happens.
- Choose one vehicle whose move frees the others most easily, usually one at the edge with free space behind it. The others hold still and leave it room.
- Plan a complete, collision-free path for it, forward and reverse, including multi-point turns. Then move the next one, until the junction is clear.
- If a plan fails or makes no progress, try another vehicle or path. Never repeat the same failed move, and never give up and wait forever.
- If nothing works, allow smaller safety gaps at walking speed, and ask vehicles further back in the queue to make room. Still no contact.
- Last resort: a vehicle still stuck after 3 simulated minutes may be removed, but only off-camera and never a tram. Log each removal as a failure.

**Done** (steps 7 and 8 together). What was wrong: only pairs and simple rings were opened, one way each; what failed was tried again the same way; a queue whose front was locked counted as an
ordinary queue.

- _Detect:_ `rings.ts` follows who waits for whom (vehicles, trams, people); a closed circle is a deadlock. `stuck.ts` is the backup: whoever stands long, and whose chain ends in nothing that will move
  (a red light, a stop, a queue that moves), counts as stuck, in seconds.
- _Resolve:_ `jams.ts` tries the one move that opens a ring; what fails costs more next time. Where no single move does, `knot.ts` looks at the whole group (up to 7 vehicles, forwards, backwards, a
  little to either side) for the cheapest order in which one after the other gets out, and `untangle.ts` drives it while the junction is shut for others. Each further try uses other lines and less
  room, never contact. `fair-turn.ts`: who has stood 30 s at its line is next.
- _Rails:_ to end a plan on tram rails costs so much that it happens only if nothing else works.
- _Last resort:_ after 180 s without a reason, out of view, one at a time, never a tram; counted as a failure (`stuckRemoved`).
- _Older layers:_ `escape.ts` and `patient.ts` only handle closures and units at work, `other-way.ts` is one of the ways out that `jams.ts` uses. No two of them move the same vehicle, so all stay.
- _Also fixed:_ standing cars drifted sideways into trams (4 cm/s); vehicles turned on the spot; people waiting on a corner that the map draws into the lane came back in front of the car they had just
  made way for (scene B with lights: 54 s, now under 30 s).
- _Tests:_ `jam-parts.test.ts`, `crowd-seeds.test.ts` (26 crowded junctions that were once locked), all of `jam-scenes.test.ts`. `tests/e2e/tools/crowdfuzz.ts` makes any number of them.
- _Numbers:_ crowded junctions, 1600 runs, 38 simulated hours: all clear, none taken away, 1142 rings, the longest wait 180 s (before: 100 of 3200 stayed locked for good). City at twice the usual
  traffic, 24 runs of 200 to 260 s: 0 removed, 0 contacts between moving cars but one of 0.16 m, the longest stand without a good reason 169 s (it resolved by itself), the longest wait at green 22 s. Rest: `m9-todo.md`.

### - [x] Step 9: Leaving the pavement

- A vehicle may go onto the pavement only if it already has a planned way back to the road. The pavement is never a place to stop and wait.
- Getting back to the road has priority: other vehicles leave it a gap.
- A car and a pedestrian must not wait for each other forever. The pedestrian steps away, then the car moves.

**Done.**

- To pull aside and wait, a car never uses the pavement any more. Past somebody it may, but only along a plan that ends back in its lane with all of it free, and with a wheel up there it does not give
  up after 9 s but goes on trying for 27 s.
- _People:_ whoever stands in a car's way steps aside at once and stays there until it is past; the two behind them are asked with them (step 8, scene B).
- _Parking, found on the way:_ parked cars stood half a length too far forward in their space and jumped back 2.2 m when they left; arriving ones slid across 25 m of kerb, through whoever was parked
  there. `kerb-park.ts`: with free kerb behind the space they drive in; otherwise they drive past, those behind leave room, and they back in on two arcs, up to the one behind and forward to the middle.
  Out the same way. A space that is too short is left alone. The right indicator is on for it (it was the left one).
- _Tests:_ `kerb-park.test.ts` (car and van, between cars and vans, in and out, a queue behind); `crowd-seeds.test.ts` now also fails if anyone stands with a corner on the pavement for 20 s (the longest: a lorry held up half way round a corner, 17 s).
- _Numbers_ (eight places, 280 s, twice the usual traffic, before to after): contacts with parked cars 57 s, up to 2.0 m deep, to 13 s, up to 0.19 m; vehicles standing on the pavement beside their
  lane: none.
- _Parked in another street's lane:_ 92 of 31,067 spaces lay in a lane of a neighbouring street (one car stood 1.7 m deep in the traffic at (873, -3357)). They are not used any more (`lane-parked.ts`).
- _Speed of the simulation step, measured on the way:_ the browser sends the same view ten times a second, and each was taken for a new one (an empty corner is NaN, which equals nothing), so all lists of
  streets in view were made anew every tick. Fixed; also, what is far off or hidden is looked at less often while the camera stands. Tower view, node bench, start of the round to now: 6.5–7.2 to 5.9–6.3 ms;
  overview 2.4 to 1.75 ms; in the browser on the busy PC 9.1 to 8.7 ms (three pairs).

### Done when

- [x] Scenes A and B resolve by themselves within about 30 simulated seconds, and the trams in C no longer overlap. _(`jam-scenes.test.ts`, three of A, three of B, C by `tram-conflicts`.)_
- [x] These scenes also work: two opposite cars both turning left, cars arriving from all sides without lights, a zebra blocked by a traffic jam. _(`right-of-way.test.ts`: opposite left turns stand under
      8 s, four sides at once under 20 s; `zebra-gaps.test.ts`.)_
- [x] An automatic check of all signal-controlled junctions finds no conflicting greens and no direction or zebra that never gets green. _(`signals-pilot.test.ts`, every one of the area.)_
- [-] Many long automated runs with heavy traffic and different random seeds end with no permanently stuck vehicle, no removals and no collisions.
      Report: number of runs, simulated hours, deadlocks detected and resolved, removals, the longest time any vehicle was stuck, the longest time
      any pedestrian waited at a green light. _(Numbers below: nothing stuck for good, nothing removed; a few small contacts are left, so not a full tick.)_
- [x] Any failure is saved as a new test scene, fixed, and run again.

**The last runs** (all on the final build):

| | Crowded junctions (made by seed) | The real city, 8 places |
|---|---|---|
| Runs, simulated time | 2000 runs, 44 h | 32 runs of 500 s, 4.4 h; half at the usual, half at twice the traffic |
| Deadlocks found, all resolved | 1357 | 618 |
| Vehicles taken away | 0 | 0 (13 at the outer edge of the area or at the end of a dead-end street, out of sight, as designed) |
| Longest stand | 165 s | 479 s in a long queue at (434, -608) at twice the traffic; 380 s at the usual traffic. All of them got going |
| Longest wait at green (people) | - | 95 s once, otherwise 36 s and less (up to 377 s before the round) |
| Contacts between vehicles | 13 runs, up to 0.34 m, mostly the tail of an 18 m lorry | 1.2 m at (514, -641) between a car and a cargo bicycle, 0.9 m at (769, 161) between a van and the third section of a tram; the rest under 0.3 m |

**Found and fixed in these runs** (after step 9):

- _Cars drove in circles:_ 8.9 % of the traffic turned back within a junction, because the end of a small inner street counted as a way on. Now 2.9 %, where there is no other way (`turns.ts`,
  `turn-back-pilot.test.ts`). That was what kept a taxi, a car and a bus locked at (278, -635) for a whole run.
- _Whoever has only just begun a turn_ and cannot finish it may take another street (`turn-anew.ts`). A group that cannot be opened from where it stands first backs up a little and is looked at again
  (`knot.ts`). A street where one is let past a tram that is itself blocked no longer waits for it.
- _A tram drove through a car_ that stood against it, after 20 s of waiting (800, 36): an old rule let it pass whoever it "only grazed" without looking how much. Now at most a few centimetres
  (`transit.test.ts`).
- _Parked on a zebra or on the island between two:_ 150 spaces, taken out (`lane-parked.ts`).

**Speed,** start of the round and now, same views, one after the other: simulation step in the widest view (old-town-hall-tower) 8.9 to 8.5 ms, Národní 8.7 to 8.2 ms (means of three pairs each).
**The limit of 8 ms is missed by 0.5 ms** on this busy PC; in Node without a browser it is 5.9 to 6.3 ms. Frame time: Wenceslas 32.0 to 32.7 ms, Národní 40.6 to 42.0, tower 40.6 to 41.9 (means of three
pairs on the slower graphics chip; the last pair equal, so mostly drift).

Earlier rules still apply: physically plausible movement, no sideways sliding, no teleporting, no reducing traffic, no disabling collision checks,
trams do not reverse, frame rate about the same. What cannot be fully solved is told to the user.

**Known before the start:** M8 left 130 s of overlap in its long run, up to 0.6 m deep, 18 pairs with a tram or bus; two pairs of cars stuck for over eight
minutes at (-127, -376) and (511, -582); queues of up to 18 minutes at zebras. The simulation step is 8.5 ms in the widest view (limit 8):
this part should bring it under the limit again, since the rings will add to it.

## - [x] Part 2: "Other" buildings, and their people (user)

Many buildings are labelled "Other" although their description shows offices, shops and flats.

- **Cause seen in the code:** `pack/classes.py` maps the registry's use codes 19, 22 to 27 and 30 ("jiná stavba" and similar) straight to class 7, "other". Places
  inside a building are only asked when its use is _unknown_ (class 0), never when it is "other".
- Give each such building a fitting label from what is known: registry use, flats and residents, shops, offices and places inside, the
  OpenStreetMap tag. For example "flats with shops", "offices and shops", "hotel", "church". "Other" disappears from the interface; where nothing at all is
  known, say so in plain words.
- **People:** every building with residents counts for happiness, noise, air and all map views, whatever its label. Check it: residents in the
  happiness data against residents in the building data must match; report houses and people before and after.
- Count labels before and after, by class. Look at a sample by hand for wrong labels.

**Done.** The registry's code 19 means only "another building"; it counted as an answer, so nothing else was asked. Now such a building is asked for like one without a code: the OpenStreetMap
tag, flats, the places inside. Offices are read from OpenStreetMap as well (303 places, new category 24), only to say what a house is used for.

- _Label:_ the card names up to three uses, the most telling first ("flats, shops and offices", "church or place of worship"). Nothing known: "use not recorded"; one flat in a big hall: "a flat or two and
  other use not recorded".
- _Counts_ (17,107 buildings): 1,200 were "other" by code 19, 219 of them with flats. Now none. Classes now: residential 8,935, civic 1,293, commercial 881, transport 812, industrial 390, mixed 268,
  nothing recorded 4,528 (before 4,074: some "others" have nothing behind them, mostly sheds, halls and yards).
- _People:_ 185,842 residents in 9,210 houses, the same number in the census step, the building data, the happiness data and the fire data, before and after: nobody was left out because of a label. A test
  on the built data keeps it so (`test_every_resident_counts_whatever_the_building_is_called`). Noise, air and the map views go by residents, not by the label.
- _Traffic model:_ workplaces moved a little with the classes; the comparison with the city's counts is 0.708 within 25 % (0.70 before, target 0.70), median 0.969.
- _Sample by hand:_ about 60 buildings; one wrong kind found (a 3,380 m² hall with one flat was "flats") and fixed.

## - [x] Part 3: vehicle profiles (user)

- Click a vehicle to open a card, like people have.
- **Cars:** kind of vehicle, who is inside (invented, first names only), from where to where, and sometimes the music radio they listen to, with a link to the station's own
  online player. Real stations with a sourced, working link in a curated file; name as text, no logo, opens in a new tab, nothing is loaded before the click.
- **Trams, buses, metro, trains:** line, direction, next stop, delay against the timetable in the simulation, people inside (estimate, by hour and never over capacity).
- **Service vehicles:** what they are doing now (call, delivery, sweeping, refuse round).
- **Parked cars** (user, 2026-12-26: "make sure that we know which cars are really parked"): their card says that they are parked, not driving to anywhere.
  - [x] Unlit lamps look unlit (they kept a bright white and red without glowing), whoever drives has the lights on by day too, and the simple far model has lamps as well.

**Done.** A click on any vehicle opens its card and draws its way on the map (`ui/VehicleCard.tsx`, `render/agents/pick-vehicle.ts`).

- What it says comes from the simulation itself, nothing is made up for the card: `traffic/profile.ts` (driving, waiting and for what, going to park, making room, sweeping, on a call, being checked, parked
  …; from which street, to which street or garage, how far) and `transit/profile.ts` (line, direction, next stop and when, delay, people by hour, never more than fit; marked as an estimate).
- Who sits inside is invented and says so: first names by generation, the same people when clicked again (`mood/occupants.ts`). Parked cars have nobody inside.
- About every second driver has the radio on (estimate). `data/curated/radio_stations.yaml`: stations by their share of listeners, each with its own player, as a plain link in a new tab. Left out: Impuls
  and Expres FM (their pages refused the check), Prostor (leaves FM at the end of 2026). The players' sound itself was not tested.
- _Tests:_ `vehicle-profile.test.ts` (every vehicle of a busy view has a card), `life.spec.ts` (click a moving and a parked one).
- Parts 1 to 3 and 6 went out in one push: parts 1 and 3 changed the same files of the traffic at the same time.

## - [x] Part 4: stops and metro stations (user)

- **Tram and bus stops:** sign post, shelter where OpenStreetMap has one, name and lines. **Metro:** the entrances that can be seen above ground, with their barriers and sign.
- **Never on a road:** a post or shelter stands on the platform or pavement, off every lane, track, zebra, cycle path and door; no vehicle's swept body touches one. Check it over the whole
  area, and do not simply drop the ones that do not fit: list them.
- **Metro entrances:** people walk round the barriers and go down and come up through the opening, like cars at the underground car parks. Nobody walks through a barrier.
- People wait at the stop, not beside it. Names as text, no logo.

**Done.** 346 of 349 platforms have their post (178 tram, 168 bus) with name and lines, moved 0.8 m at the median and 13.3 m at most; 165 of the 175 shelters of OpenStreetMap stand. Of the 115 metro
entrances 76 are doors in houses (a sign on the wall), 36 are open stairs with barriers that people walk round and go down; 3 have no room. What has no room is listed by `pp.py stops` and in
`docs/m9-todo.md`. Nothing stands on a road, track, zebra, cycle path or door or in the swept body of a tram or bus (first version: 93 did); `tests/unit/stops-pilot.test.ts` checks it on the built city.

## - [x] Part 5: brushes for the street sweepers (user)

Turning brushes at the front and side and a roller below, lowered and turning only while sweeping; a little water and dust. They blend in like all details. Reduced motion: still.

**Done.** Two plate brushes in front, one at the side towards the kerb, a roller below, lowered and turning only while the machine sweeps, with a little water and dust; still under reduced motion.

## - [x] Part 6: the name (user)

This is not Cities: Skylines. Remove the mention everywhere (files, notes, comments, texts) except the legal notes that say it is not that game and only took some
inspiration (`LICENSES.md`, `README.md`, `ATTRIBUTION.md`, one line in `CLAUDE.md`, the line in the game). Found on 2026-12-26: only `docs/ARCHITECTURE.md` lines 4 and 15 go
beyond that; no tracked file is named after it. The project **folder on the PC** still carries the name; a running session cannot rename it, the user gets the steps.

**Done.** The two lines in `docs/ARCHITECTURE.md` are neutral now, its legal line (§9) says the name stands in the legal notes only. A search over all tracked files finds it nowhere else but there and in this task.
Steps for the folder on the PC (when no session and no server runs in it): 1. close the Claude app; 2. rename `cities_skylines_prague` to `praha-sim` in the Explorer; 3. open the new folder in the app; 4. the
notes Claude keeps for this folder lie under its old path: copy the folder `memory` from `.claude\projects\D--Programming-ai-projects-cities-skylines-prague` into the one the app makes for the new path;
5. in `pipeline/` run `uv sync` once (the Python environment holds full paths). Nothing in the repository depends on the folder's name.

## - [x] Part 7: recorded sounds

- Let the game play recorded files as well: `web/public/audio/`, loaded only when needed, at most 3 MB in all, the computer-made sound as fallback, author and licence in `ATTRIBUTION.md`.
- Look into `inbox/sounds/` at the start of every round (`docs/photos-and-sounds.md` tells the user how).
- Sweeper brushes and tram wheels in tight curves get a sound of their own.

**Done.** The game plays recordings from `web/public/audio/` when they are listed in `recordings.json` (loaded when first needed, 3 MB limit checked by a test) and falls back to its own sound. `inbox/sounds/`
was empty, so none is in yet. Sweeper brushes and tram wheels in tight curves have their own sound; what to listen to is in `docs/photos-and-sounds.md`.

## Parts 8 to 14: added by the user on 2026-12-26

Built after parts 1 to 7, in this order (following needs the profiles of part 3; new vehicles need the shape check of part 1, step 2). Each its own push.

## - [x] Part 8: follow people, vehicles and animals (user)

- **Follow** button in the profile of every person, vehicle and animal; a press again, Esc or moving the camera ends it. The camera eases in and out, nothing jumps.
- The camera follows **calmly**: it does not copy each movement. Position and heading are smoothed separately, small turns and stops are ignored, sharp turns are taken as a wide, slow
  swing, with a limit on turning speed. Reduced motion: from above, without turning.
- **Never through a building** (the tricky part): look ahead along the way it will take, rise or come closer early instead of jumping back late. Also bridges, tunnels, trees, the ground.
  If the followed one goes indoors, underground or out of the area, the camera stays and says so.
- **Profiles for animals**, fun and invented (name, character, what it is doing now); invented parts are marked as such. Made so that the zoo's animals fit in later.
- Automatic check: follow many different ones for minutes; camera never inside a body or the ground, turning speed and acceleration under a limit.

**Done.** Follow in every profile; Esc, a second press or moving the camera ends it. The camera plans over a map of roof heights, so it rises before a building comes. Tool `follow.mjs` measures it in the
real city, `chase.test.ts` checks turning speed, hops and clearance. Animals have invented profiles, marked as such. Measured on 8 of them:
it is with them after 3–6 s (once 9), then hops at most 4 cm between frames, turns at most 29°/s and never enters anything; seven were always in sight, one walked in an arcade under a house.

## - [x] Part 9: flyovers (user)

Nice, smooth, meditative; they show the magic and beauty of Prague. Never through buildings.

- **Now:** the current time, season and weather, at changing places, with soft transitions between them.
- **One long flight:** the same without any cut.
- **Through the year:** seasons and times of day change around the camera while it flies on (like the opening of a well-known racing game, where the surroundings change round the car).
- Interface hides, any key or click ends it, the user's own time, season and weather come back afterwards. Reduced motion: slow still views that fade into each other.
- Tiles ahead are loaded early: nothing pops in. Automatic check: distance to buildings and ground along every path, speed and turning, frame time during the flight.

**Done.** Three flyovers (now, one long flight, through the year) over planned paths with wide curves. Measured (`flyover.mjs`, 9 flights): never lower than 33 m over anything, turns at most 11.5°/s (its limit), no jumps, 21–36 ms a frame on the UHD 630 (single
hitches of 0.1–0.9 s while many tiles load).

## - [x] Part 10: more kinds of cars, and rare special ones (user)

- **Everyday:** small city cars, SUVs, estates and saloons in sensible shares; a little less boxy and more detailed, **only if frame time and simulation step do not get worse** (measured).
- **Rare guests**, a seeded random event: a red Italian-style sports car, a 2000s two-tone hypercar, a German sports saloon, a historic British and a historic Italian classic, a small
  open two-seater. Recognisable by shape, but no badges, logos or brand names (hard rule 5).
- **Open cars:** the roof is open or closed by season and weather; when it is open the people inside can be seen. It never changes in plain sight without a movement or a blend.
- Collision shapes follow the new bodies (the shape check of part 1). They can be clicked and followed.
- [x] **Same level of detail for all vehicles** (user, 2026-12-26): the special cars and the new trams must not be hyper-detailed beside simplified everyday ones, the contrast would be too big.
      They use the same building blocks, number of faces, window and lamp style as the others; if one gets more detail, all of them do. Checked by triangle counts per metre of vehicle and by a
      picture with old and new ones side by side.

**Done.** Five everyday bodies (hatchback 31 %, SUV 27 %, small 24 %, estate 11 %, saloon 7 %; estimate) and six rare ones (one car in 260; classics and the open two-seater from April to October on dry roads).
The soft top opens and closes over 4 s by month, hour, rain and temperature. Measured with everything of the round together (25 views, UHD 630, Medium, 1080p): 33.3 ms a frame before, 35.6 now; simulation step 4.5 → 3.7 ms in these views.

## - [x] Part 11: more tram types (user; pictures in `inbox/trams/`, local)

- There are already: T3 alone and as a pair, 15T, and the newest 52T. **Missing: Tatra T6A5 (as a pair) and Škoda 14T** (five sections). Compare the 15T, T3 and 52T with the pictures too;
  for the T3 `8-T3-drawing-side-front-rear.png` is the reference for proportions, the three folding doors, windows, cream and red bands, grey roof and the diamond pantograph.
- Whether T6A5 and 14T still run, and how many, is checked first (`curate-facts`, `tram_fleet.yaml`). A type out of daily service runs as a rare special, and its card says so.
- Section lengths, joints and tail swing go through the tram conflict check (scene C) before they are let onto the network. No logos, no advertisements.
- [x] Same level of detail as the trams already there (the rule in Part 10).

**Done.** Tatra T6A5 as a pair and the five-section Škoda 14T. The T6A5 left daily service on 19 June 2021 and two cars run on the heritage line 23, so it is a rare guest here (one trip in 150) and its
card says so. The 14T is in daily service (55 cars). Same blocks and faces per metre as the other trams, checked by `agent-shapes.test.ts` and by a line-up picture (`tests/e2e/tools/fleet.mjs`).

## - [x] Part 12: people from all over the world (user, 2026-12-26)

- [x] **Tourists** are often from abroad: international first names that suit their country, and the country of origin on their card. Shares by country from the published statistics of guests in
      Prague (ČSÚ, by year), in a curated file with source (`curate-facts`).
- [x] **Residents** are international too, as in real life: names from the mix of the city's population (ČSÚ, foreigners by citizenship in Prague). Their card does **not** say an origin or a
      citizenship (the user was unsure, not to be disrespectful): they live here, that is all the card needs.
- [x] **Skin colour** varies. For tourists loosely by country (each country has a range, not one tone). For residents drawn from the mix of the whole city and only loosely tied to the name: a Czech
      name with darker skin and a foreign name with any skin both occur. No published statistic counts skin colour in Czechia, so the shares are an estimate and are noted as one in the data file.
- [x] No job, behaviour, wealth or mood hangs on origin, name or skin colour. No stereotypes in clothes or texts. The same person stays the same when clicked again.

**Done.** Visitors by the published guests of 2025, names for 26 countries, country on the card. Residents get names from the city's real mix and no origin on the card. Six skin tones: for visitors loosely by
country, for residents from the mix of the whole city; the shares are an estimate and marked as one. Nothing else hangs on them (`skin.test.ts`).

## - [x] Part 13: new events for the "Disasters" buttons (user, 2026-12-26, received while step 4b ran)

**A. Protests in many places**

- [x] Every click on the protest button starts **another** protest somewhere else (today: always the same square). Several can run at once.
- [x] Places from real protests, researched with sources (`curate-facts`): among them Malostranské náměstí in front of the Charles University building (seen by the user; the government quarter is
      near, but the square is tight), Václavské and Staroměstské náměstí, Letná, Národní, Palackého náměstí, the government office, Hradčanské náměstí. Each with its free area.
- [x] The crowd and the scene (stage, banners, police, closed streets) are scaled to the free area: few hundred on Malá Strana, a full Wenceslas Square. People never stand in walls, tracks or cars.
- [x] **Marches:** people walk along closed streets, with a marked beginning and end, on a route that never crosses or touches itself. Trams and cars are diverted, and streets open again behind the march.

**B. A film shoot: secret agent chase**

- [x] A given area is closed: camera cars, vans with equipment, camera people, producers, make-up stands, lights, barriers, onlookers behind them.
- [x] Then the chase, over several streets and long enough to watch (about 60 to 90 s, not instant): the agent's exotic car fires rockets backwards, lays a smoke screen and uses other gadgets; black
      cars follow, crash and explode. The cars drift round tight corners, miss the parked cars and slalom between a few moving film "traffic" cars.
- [x] All on set: no passer-by is hurt, wrecks are cleared, the streets open again. Physically plausible, no jumps, no bodies in each other except in the staged crashes. The follow camera of part 8
      works on both cars.
- [x] No film name, character name, music or brand (hard rule 5): "Film shoot: agent chase".

**C. Sets of real productions that were shot in Prague** (user, 2026-12-26, received while the vehicle cards were checked)

- [x] More film sets beside the agent chase, each in its **own style and mood**, at the real places of the shoot (all of it checked first with `curate-facts`; what the user remembers is the starting point):
  - *Mission: Impossible* (1996): the betrayal at the beginning, on Charles Bridge, Kampa and Old Town Square. An **easter egg: only on a foggy night**. Quiet, blue-grey, few figures.
  - *Casino Royale* (2006): Prague stands in for other cities: National Museum, Danube House, Strahov Monastery. Elegant, warm light, dark cars.
  - *The Bourne Identity* (2002): Kampa park and streets of the centre as Switzerland. An **easter egg: only in winter with snow**. Cold, plain, hand-held cameras.
  - *xXx* (2002): stunts on Charles Bridge and by the river. Loud, many cameras, stunt crew and ramps.
  - *Blade Runner 2099*: by the New Stage of the National Theatre and at metro stations. A small part of the city dressed as a **cyberpunk set**: neon, wet ground, haze, stalls, at night. Decor stands
    where people and trams still get by, and is built and taken down in plain sight or faded, never popping.
  - *Ballerina* (2025): Náplavka and the surroundings of the National Theatre (user, 2026-12-26, received while the events were built; to be checked like the others). Cold blue night, fight crew.
- [x] **Two shoots never overlap** (user, 2026-12-26): of film sets, and of everything else in the streets, only one is on where the grounds touch, even partly. Holds for a button, a random pick and
      the calendar (a yearly event ends a shoot in its way first, then begins).
- [x] Each set has a card with the title, the year, what was shot there and for which place it stood in, and the **real cast and crew** (director, camera, leading actors with their roles, stunts), from published
      credits with source; not complete, and the card says so. Figures on the set can be clicked: "plays …" or their job on the crew.
- [x] Limits: names and titles as plain text facts only. Figures are stylised like everybody else in the game, no likeness of a real person; nothing invented is said about a real person (their thoughts,
      what they do now); no logos, posters, music, dialogue or copied text; no film's own designs rebuilt, only the mood (light, weather, colours, kind of props). Scenes of the shoot are acted by "the
      production", so they are marked as a scene of the game. The rule "no film name" of B stays for the agent chase itself, which is invented.

**C2. Richer sets** (user, 2026-12-27; places, scenes and people are checked on the internet first)

- [x] Every set is unique, stands at the real place of the shoot and has the mood and theme of its film. Only the agent chase of B is invented.
- [x] **Which film it is must be clear at first sight** (user, 2026-12-27, not happy with the first pictures): by one large thing, the light, the cars and the costumes of the real scene, after pictures and
      descriptions of it on the internet. Lorries, tent and lamps of the crew stand in the background, the scene in front.
- [-] *xXx*: a second car chase, on Náplavka, with the car of the film (Pontiac GTO; drawn as an unbranded muscle car, hard rule 5). (On the embankment road instead, as the user corrected.)
- [-] *Ballerina*: Hotel Continental with the fights outside in the street, flashes of light from the windows of the hotel where the fight goes on, and the weapon shop. (The weapon shop was filmed in Kolín, so it is not built: `docs/film-shoots.md`.)
- [x] *Mission: Impossible*: in fog, first of all the betrayal on Charles Bridge; other scenes may be added.
- [x] *The Bourne Identity*: some of the chase and fight scenes, which ones is to be researched.
- [x] *Blade Runner 2099*: the cyberpunk sets.
- [x] *Casino Royale*: research which scene was shot where, and build those.
- [x] No panels that overlap, flicker, are missing or can be looked through (checked automatically for every piece of the sets).
- [x] Rich sets with small easter eggs; people walk about; the director gives directions, starts takes and stops them.
- [x] A panel with facts about the film and the people who worked on this very shoot.

## - [x] Part 14: new events in the calendar (user, 2026-12-26)

Only events that really recur and suit Prague. Dates, routes and sources through `curate-facts`; what is made up for the game says so.

- [x] **4 May, science-fiction parade** through the centre: people dressed as white-armoured troopers, droids, dark and light knights with glowing swords. Costumes are our own simple shapes and the
      name is neutral ("May the Fourth parade"), no logos and no film title.
- [x] **LGBTQ+ parade** (Prague Pride; as a rule on a Saturday in August; date rule and route to be verified): floats, flags, music, a full and cheerful crowd.
- [x] **Mikuláš:** Mikuláš, devils and angels in groups in the squares, children with small bags. The custom is on the evening of **5 December**, the eve of St Nicholas' day (the user said the 6th).
- [x] **More, if the research confirms that they recur** (candidates): Three Kings' procession (January), Masopust carnival (February or March), witch burning (30 April), Navalis with boats on the Vltava
      (15 May), student Májáles (May), Zažít město jinak (September), light festival (October), St Martin's wine (11 November), 17 November on Národní, Christmas markets and tree, New Year.
- [x] Nothing twice: what the calendar already has (marathon, half marathon, seasonal markets) is only completed.
- [x] **A list of all new events for the user** (`docs/events-list.md`): name, date rule, place or route, what one sees, source, how to start it at once.

**Done.** Section C2 was replaced by the user's specification `docs/film-shoots.md`; the sets, their conditions and the menu are listed in `docs/events-list.md`. The set on 17. listopadu
stands on the tram track, so its trams are diverted for the whole shoot, not held briefly.

## Round 1 closes

Report `docs/M9_ROUND1_REPORT.md`: causes, numbers, places to look at, a table of what was not solved. Open points go to `docs/m9-todo.md`.

---

# Rounds 2 and on: one ring at a time

- **A ring** is every cadastral area of Prague that touches the present area, cut at the city limit. The first round works out all rings, writes the list with area, residents and forecast size
  here, and rounds off the parts of Praha 3, 5, 7 and 8 that are only half built today.
- Expected in ring 1 (to be confirmed): the rest of Smíchov, Holešovice, Karlín, Žižkov and Vinohrady, then Dejvice, Bubeneč, Střešovice, Břevnov, Košíře, Nusle, Podolí, Vršovice, Libeň. With it come
  Dvorecký most, Pankrác with its metro D site, Nusle Bridge and Stromovka.
- **D0 ring and metro D in 3D** when the ring that holds them is built.

### All rings (worked out 2026-12-28, `uv run pp.py rings`)

A ring takes every cadastral area that shares a border with what stands before it (corners do not count). Census districts lie inside cadastral areas, so residents stay exact. One exception:
Dejvice and Střešovice touch only the parts of Hradčany and Bubeneč that ring 1 adds; they are taken along, or a notch would stay beside the Castle.

| Ring | km² | Residents | Raw 3D data | Forecast on the site | Area and residents then | Cadastral areas |
|---|---|---|---|---|---|---|
| today | 22.7 | 185,842 | 873 MB (sheets reach beyond the area) | 31 MB (measured) | | |
| 1 | 53.7 | 275,228 | 799 MB | about 60 MB (sum 91) | 76.3 km², 461,070 | Bubeneč, Břevnov, Dejvice, Hradčany, Karlín, Košíře, Libeň, Nusle, Podolí, Radlice, Smíchov, Střešovice, Troja, Vinohrady, Vršovice, Žižkov |
| 2 | 95.2 | 305,260 | 806 MB | about 54 MB (sum 145) | 171.5 km², 766,330 | Bohnice, Braník, Hlubočepy, Hrdlořezy, Jinonice, Kobylisy, Krč, Liboc, Lysolaje, Malešice, Michle, Motol, Nebušice, Prosek, Ruzyně, Sedlec, Strašnice, Střížkov, Veleslavín, Vokovice, Vysočany, Řepy |
| 3 | 104.0 | 280,092 | 517 MB | about 35 MB (sum 180) | 275.5 km², 1,046,422 | Chodov, Dolní Chabry, Hloubětín, Hodkovičky, Holyně, Hostivař, Kbely, Kunratice, Kyje, Letňany, Lhotka, Libuš, Malá Chuchle, Přední Kopanina, Slivenec, Stodůlky, Suchdol, Zličín, Záběhlice, Čimice, Ďáblice, Štěrboholy |
| 4 | 129.5 | 198,826 | 449 MB | about 30 MB (sum 210) | 405.0 km², 1,245,248 | Březiněves, Cholupice, Dolní Měcholupy, Dolní Počernice, Dubeč, Horní Měcholupy, Horní Počernice, Hostavice, Háje, Kamýk, Lochkov, Modřany, Petrovice, Písnice, Radotín, Satalice, Sobín, Třebonice, Třeboradice, Velká Chuchle, Vinoř, Zadní Kopanina, Újezd u Průhonic, Čakovice, Černý Most, Řeporyje, Šeberov |
| 5 | 60.6 | 38,070 | 255 MB | about 17 MB (sum 227) | 465.6 km², 1,283,318 | Běchovice, Hájek u Uhříněvsi, Klánovice, Koloděje, Komořany, Křeslice, Lahovice, Lipence, Miškovice, Točná, Uhříněves, Zbraslav |
| 6 | 26.2 | 17,447 | 19 MB | about 1 MB (sum 228) | 491.8 km², 1,300,765 | Benice, Kolovraty, Královice, Pitkovice, Újezd nad Lesy |
| 7 | 4.4 | 667 | 0 MB | about 1 MB (sum 229) | 496.2 km², 1,301,432 | Lipany, Nedvězí u Říčan |

**Measured with ring 1 (2026-12-29):** the data is 74.9 MB for 76.3 km² (0.98 MB per km²; the ring alone 44 MB, 0.82 per km²), 73 % of the forecast. With the same share for the other rings the sums become about 114 MB with ring 2, 140
with ring 3, 162 with ring 4, 174 with ring 5 and 176 for the whole city; with program, sounds and pictures (24 MB) the site is about 200 MB, under the warning at 350 MB. The first forecast, for comparison:

Forecast (an estimate until part A is measured): about 460 of the 873 MB of raw 3D data may lie inside today's area, which makes 31 MB on the site 6.7 % of it; the outskirts are thinner, so their raw data tells more than their km² (by km² alone the city would need 680 MB).
**The raw 3D data of the whole city is 3.7 GB, above our 3 GB rule for the build server:** from ring 3 on the build must fetch district by district.

### Ring 1 in detail

| Cadastral area | Code | km² to build | Residents | Built before |
|---|---|---|---|---|
| Bubeneč | 730106 | 3.02 | 15,262 | 32% built before |
| Břevnov | 729582 | 5.24 | 25,756 | new |
| Dejvice | 729272 | 7.39 | 23,401 | new |
| Hradčany | 727121 | 0.47 | 1,103 | 69% built before |
| Karlín | 730955 | 1.01 | 2,475 | 53% built before |
| Košíře | 728764 | 3.23 | 16,145 | new |
| Libeň | 730891 | 7.38 | 36,151 | new |
| Nusle | 728161 | 2.62 | 31,001 | 8% built before |
| Podolí | 728152 | 2.38 | 13,611 | new |
| Radlice | 728641 | 2.42 | 1,952 | new |
| Smíchov | 729051 | 3.02 | 7,356 | 57% built before |
| Střešovice | 729302 | 1.55 | 6,592 | new |
| Troja | 730190 | 5.43 | 14,304 | new |
| Vinohrady | 727164 | 1.35 | 11,920 | 64% built before |
| Vršovice | 732257 | 2.94 | 36,836 | new |
| Žižkov | 727415 | 4.23 | 31,363 | 22% built before |

### Round 2 (ring 1) in parts

Marks as above. Every part is pushed on its own when its tests are green. The ring is 2.4 times today's area, too much for one safe push, so it goes live in three parts of neighbouring districts.

- [x] **1. Rings, plan, list of sights** (`sights-by-district.md`: 284 entries, 49 crucial ones without a model, 34 of them in new districts) and the sounds the new districts need.
- [x] **1b. Six fixes the user asked for on 2026-12-28**, done before the city grows because a larger city would show each of them more often; live as a package of their own:
  - [x] Flyover: a change of season leaves the Christmas market and trees of the old one standing; the whole world has to follow, and leaving the flyover brings back season, date and time of before.
  - [x] People seen from far above are boxes; by day it does not matter, at night they shine in full colour.
  - [x] Vehicles stay boxes far too long: trams and buses keep their models all the way, cars, vans and lorries have a simpler shape of their own from 400 m on (user, 2026-12-28).
  - [x] Thin lines of far windows, ornaments and small details flicker while the camera moves (up close they do not): drawing, not the models. (First solved by joining each picture with those before it; that left trails and stripes, so the user had it taken out. Now four looks into every pixel, where a graphics card of its own draws: about half the unrest. The graphics inside a laptop's processor flicker as before: `m9-todo.md`.) The picture must stay sharp in a flyover (user, the same day): `sharpness.mjs`, at least 0.9 of a perfect picture's edges.
  - [x] People at the Christmas markets who turn fast on one spot when others stand around them; some determined people push through a crowd, and nobody pushed ends in a wall, bench, tree, stall or bicycle stand.
  - [x] People who walk in the air beside a bridge, behind its railing: 4,320 of 40,596 places on bridges had nothing under them, now 219 (`pack/peds_deck.py`, `bridge-walk.test.ts`).
  - [x] Cars that cut the corner of a building in a turn: lanes and turns know the room between the houses (`pack/house_room.py`, `house-room.ts`, `house-turns.ts`, `walls-pilot.test.ts`). Left: see `m9-todo.md`.
- [x] **2. Make room**
  - [x] Measured, 25 views on the UHD 630, before and after: see `m9-todo.md` for the first visit (13.4 -> 9.4 MB); frame time and step the same within 0.6 ms.
  - [x] Network, flows, footways, flood closings, walls and kerbs in squares of 1 km (`pack/squares.py`, `web/src/sim/region/`), loaded round the camera; the timetable without its repetitions (1.8 MB -> 0.4 MB, still for the whole city: every line vehicle needs its whole way); the files of fires and floods only when one happens.
  - [x] Furniture and entrances round the camera first (`pack/near.py`), coarse tiles out of sight after the first picture: 11.3 -> 9.8 MB with the whole ring.
  - [ ] Still one file for the area: landmarks (583 kB with the whole ring), homes (345), crossings (251), content (215), projects, staircases. **Ring 2 has 0.2 MB of room in the first visit: cut these first.**
  - [x] Far districts no longer in middle detail (part A had brought the first visit to 12.1 MB and the frame time up by 1.9 ms): middle detail reaches 2.6 km instead of 6 (Medium), where a roof is a pixel or two high, and until the
    city can be used only 1.5 km; the rest is refined after, blending as ever (`tier.ts` `lod1Distance`, `tile-manager.ts`). So neither grows with the city any more, except for the coarse tiles (23 kB each).
  - [x] The simulation holds a region round the camera and lets it grow without a visible change: a second worker builds the larger city, only the differences are laid over the running one. Proof: `region-grow.test.ts`, a world that grew equals one built in one go, table for table. (`?region=all` holds everything from the start.)
  - [x] The game behaves as before on the present area (all tests), step and first visit not above today's.
- [x] **3. The build:** areas by cadastral code; two jobs in CI, `layers` (stages 01 to 12) and `data` (14, 15 and the checks); packing on all processor cores on Linux (`pack/aside.py`; one after another on Windows).
- [x] **4. Part A, east:** rest of Karlín, Žižkov and Vinohrady; Vršovice, Libeň. Facts, crucial sights, checks, look, publish.
- [x] **5. Part B, south:** rest of Smíchov and Nusle; Podolí, Radlice, Košíře; Dvorecký most, Pankrác with metro D, Nusle Bridge.
- [x] **6. Part C, west and north:** rest of Hradčany and Bubeneč; Dejvice, Střešovice, Břevnov, Troja; Stromovka, the zoo.
- [-] **7. Roads drawn too low over others** ("wall under a road"): looked at again with the whole ring; the places are bridge heads, each different, not crossings with one cause. No general rule found; 232 places, `m9-todo.md`.
- [-] **8. New sounds:** the metro inside Nusle Bridge. Not done: zoo, Podolí, chairlift (no free recordings yet); the new churches do not ring (no published times).
- [x] **9. Everything checked, looked at, measured, reported** (`M9_RING1_REPORT.md`), live since 2026-12-29 (`1ecc11b`); `films.spec.ts` passed in its last three runs without a second try. The frame time misses its limit.

### Every ring, in this order

0. **List the sights first** (user, 2026-12-28): `docs/sights-by-district.md` gets every sight, church and point of interest of the new districts, by municipal district (Praha 1, 2, 3 …), in three
   categories: 1 crucial (needs a new model, at most ten a district), 2 important (may be left out when time is short), 3 curiosities. The user adds photos. Check there too which **new sounds** the
   districts need.
1. **Make room first:** network, timetable, flows and people are single files for the whole area today. They must load by district before the area grows, or the first visit and the simulation step
   grow with every ring.
2. **Build** the area with the same stages; facts for its sights, stops, fire and police stations, projects, events.
3. **All automatic checks** run on the new area: walls, tunnels, bridges, landmarks, lights, stops, parked cars, footpaths, deadlock runs.
4. **Look** at the edge to the old area, and at 20 places of the new one.
5. **Measure** size, first visit, frame time, simulation step. Then publish.

### Done when, per ring

- No seam or jump between old and new; the old area is unchanged apart from streets that now go on.
- Census residents match exactly. First visit under 10 MB, site under the limit, frame time in the old area no more than 1 ms up, step under 8 ms.
- `docs/M9_RING<n>_REPORT.md` with places to look at and misses.

---

# Rules for all rounds (user)

- For each fix, look for exceptions, and verify that the fault is really gone.
- Nothing wrong with failing to fix something: write it in `docs/m9-todo.md` and tell the user.
- New or changed sounds that need the user's ear go into `docs/photos-and-sounds.md`.
