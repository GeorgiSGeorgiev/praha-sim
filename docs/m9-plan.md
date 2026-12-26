# M9 plan: working traffic, livelier streets, then the whole city ring by ring

Written 2026-12-26 on `9ab0133` (M8 done, CI green without retries, live). Everything marked "user" was asked for on 2026-12-26.
Status marks: `[ ]` open, `[x]` done, `[-]` missed or dropped, with the reason and the number.

## Order

| Round | What | Session |
|---|---|---|
| **1** | Traffic (9 steps), then life in the streets, labels, vehicle profiles, stops and stations, then follow camera, flyovers, more cars and trams (parts 8 to 11) | the first one |
| **2, 3, …** | One ring of neighbouring districts per round | one each |
| **last** | Live data, sharing a view by link, tiers, texts and credits, efficiency report, release | one |

Traffic comes before the rings: every ring adds junctions, and a fault in the rules would grow with each of them.
A look round (2.83 of 4.0) and landmark models after the user's photos (`photos-and-sounds.md`) can run between rounds when the user asks.

## Limits of the free hosting (checked 2026-12-26, docs.github.com)

| Limit | Value | Today | Rule for M9 |
|---|---|---|---|
| Published site | 1 GB | about 25 MB as sent, 28 MB of data on disk | **CI fails above 500 MB**, warns above 350 MB |
| Traffic (soft) | 100 GB a month | first visit 6.5 MB, so roughly 15,000 first visits | first visit stays under 10 MB; far districts load only when looked at |
| Deployment | 10 minutes | seconds | |
| Build cache | 10 GB per repository | 2.2 GB, raw data 0.54 GB of it | raw data under 3 GB; old entries fall out by themselves |
| Artifacts | 500 MB on the free plan; whether public repositories count is not stated | 46 kept packages, 943 MB | keep them 1 day instead of 7 |
| Computing time | free for public repositories with standard machines | | jobs split so none takes over 30 minutes |

Rough forecast: the present area is about 30 km², the city 496 km². Even at the density of the centre that gives about 470 MB; the outskirts are
thinner, so the city fits. Every ring measures its real MB per km² and updates the forecast here **before** it is published. The site must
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
- *Trams:* each tram claimed a 2 m wide middle line, not the room its sections sweep in a curve. Now `transit/track-conflicts.ts` works out
  metre by metre which stretches two trams cannot share, and `transit/track-rights.ts` grants a tram its way only up to a place where it
  stands in nobody's way. It keeps that until its tail has left. Buses settle their way with trams the same way.
- *Buses:* 7 % of the bus-line metres in the built area ran inside an oncoming car lane, and up to 1.3 km in one piece reached into the
  oncoming tram track. `transit/bus-line.ts` moves the lines into their own lane at the start (left: 0.5 %; tool `trackcheck.ts`).
  Parked cars that stood on a bus line are gone from those spaces.
- *Shapes:* the outline test (`collision-shapes.test.ts`) found the sweeper's brushes, the gritter's blade and the washer's spray bar outside
  their boxes. All fixed. The tow bar of the recovery tram stays outside on purpose: it hooks onto the tram it pulls.
- *Numbers:* tram yard (three lines meet, nine trams): 17 of 40 random cases had trams in each other, deepest 4.14 m; now 0 of 140, none
  stuck. Eight places in the city, 400 s each: 23 tram or bus overlaps, deepest 2.1 m; now 0.
- *Left for steps 4 to 6:* a car driving into the side of a tram that noses across a fast street, e.g. (1090, 204).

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
- *Check* (`tests/unit/signals-pilot.test.ts`, second by second, judged by the drawn lines and not by the program's own measure): 330 junctions, 2886 pairs of ways that cross, 0 together;
  everybody gets green in every cycle. The check caught a fault in the first version (156 pairs in the stage for people).
- *Numbers:* eight places, 380 s each: people who waited over 30 s at green 134 before, 57 now; the traffic that gets through is about the same. The rest of both is standing cars (steps 5 to 8).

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
- *Tests:* `right-of-way.test.ts` (six scenes, among them two opposite left turns and cars and a lorry from all four sides).
- *Numbers,* eight places, 380 s each, before and now: longest circle of waiting 318 s and 58 s; circles still closed at the end 3 and 1; step time 0.2 to 0.5 ms lower.

### - [ ] Step 4b: Roundabouts (user, 2026-12-26; the text is the specification)
Implement proper roundabout logic, following Czech rules. First check how roundabouts currently work in the simulation, find all of them on the map, and tell the user briefly what is missing.
Example that is far too slow today: (-24, -271), 50.089936, 14.420865: vehicles wait too long until they enter. The zebras work as usual there, vehicles give way to people.

**1. Basic rules**
- [ ] Traffic goes one way only, counter-clockwise. Vehicles enter by turning right.
- [ ] Vehicles inside have priority. Entering vehicles give way (assume a yield sign at every entry).
- [ ] Vehicles signal right before leaving, but not when entering.
- [ ] On roundabouts with several lanes, vehicles choose a lane that suits their exit, move to the outer lane in time, and never cut across another vehicle. If they can't reach their exit
  safely, they go around once more.
- [ ] Long vehicles need more space. Check the whole area their body sweeps.
- [ ] Drivers give way to pedestrians on zebras at the entries and exits.

**2. Entering in normal and heavy traffic**
- [ ] If the way is clear, drivers slow down and enter without stopping.
- [ ] In heavy traffic, they enter at the first gap that fits their vehicle and leaves a safe distance to the next vehicle approaching the entry point.
- [ ] Judge the gap by time, using that vehicle's speed and the entering vehicle's length and acceleration. A truck needs a bigger gap than a car.
- [ ] Vehicles inside should not have to brake hard because someone entered.
- [ ] Ignore vehicles that will leave before reaching the entry point, once this is clear from their signal and movement.
- [ ] Drivers differ slightly: some accept smaller gaps, but always safe ones.

**3. Jammed roundabout: zip rule**
- [ ] If traffic inside is moving slowly or in stop-and-go, and vehicles at an entry have no usable gap for a while, use the zip rule (zipper merge): a vehicle inside leaves a gap, one
  vehicle enters, then the next one inside goes.
- [ ] Return to normal priority when the jam clears.
- [ ] The zip rule must not fill the roundabout until it locks. A vehicle enters only if there is room for its full length. If traffic inside is not moving at all, nobody enters until
  vehicles inside can leave.
- [ ] Vehicles inside don't block exits. If one exit is jammed, vehicles going to other exits should still get past where there is room.

**4. Trams crossing a roundabout**
- [ ] Trams have priority over all cars, both inside and entering (assume "give way to trams" signs). Where there are traffic lights, everyone follows them, including trams.
- [ ] Cars stop before the tracks, early enough to brake smoothly.
- [ ] A car never stops on the tracks. It crosses only if there is room for its full length on the other side. This also applies in a jam and to the zip rule.
- [ ] Cars wait until the whole tram has passed, and check for a second tram, also from the opposite direction.
- [ ] A tram still brakes if something is on its tracks, and never drives through it.

**5. Fit with the existing logic**
- [ ] Use the existing collision checking, deadlock detection and debug view. Show for each waiting vehicle whether it waits for a gap, a tram, a pedestrian, a zip turn or a full roundabout.
- [ ] A roundabout where everyone waits in a circle is a deadlock and must be detected and resolved.
- [ ] Don't change how normal junctions behave.

**Done when** these repeatable test scenes work:
- [ ] light traffic: vehicles enter without unnecessary stops
- [ ] heavy traffic: vehicles use safe gaps
- [ ] a jammed roundabout: every entry keeps moving in turns
- [ ] one blocked exit: the roundabout does not lock up
- [ ] trams from both directions during heavy traffic and during a jam
- [ ] a truck or bus entering and leaving
- [ ] Long automated tests with heavy traffic and different random seeds: no collisions, no wrong-way driving, no cars stopped on tram tracks, no permanent deadlocks, and no entry that waits
  forever while others move. Report the longest and average waiting time per entry. Also check that normal junctions did not get worse.

The earlier rules still apply: physically plausible movement, no teleporting, no reducing traffic, no disabling collision checks, frame rate about the same. What cannot be solved is told.

### - [ ] Step 5: Keep junctions and zebras clear
- A vehicle enters a junction only if it can also leave it: there must be room for its full length beyond the junction, even if its light is green.
- Before entering, it checks the whole area its body will sweep while turning, especially trucks and buses. This must not conflict with vehicles
  already in the junction or cleared to enter.
- Vehicles already inside have priority to leave. A new green light does not let others drive in until their path is clear.
- Most drivers also avoid stopping on a zebra. A few may still misjudge it.

### - [ ] Step 6: Pedestrians at blocked zebras
In a traffic jam, people wait for a long time even when their light is green. Find out why.
- If the zebra is blocked by stationary cars, people with green walk around them or squeeze through the gaps, as in real life.
- They do this only where the gap is wide enough and the vehicles are standing still. Drivers don't move off until the people next to them are clear.
- While squeezing, people may slow down, turn sideways and lightly brush cars, objects or each other. A very small overlap (a few centimetres) is
  allowed. They must never visibly walk through anything.
- No overlap is allowed with moving vehicles, or between vehicles.

### - [ ] Step 7: Detect deadlocks
- Track who is waiting for whom, for any number of vehicles, including trams and pedestrians. A closed circle of waiting is a deadlock.
- As a backup, treat any vehicle that is stopped for too long without a valid reason as stuck. A red light, a tram stop, or a queue that will
  move is valid. A queue whose front is deadlocked is not.

### - [ ] Step 8: Resolve deadlocks
- Handle the whole blocked group together, not each vehicle or pair separately. Hold new traffic outside the junction while this happens.
- Choose one vehicle whose move frees the others most easily, usually one at the edge with free space behind it. The others hold still and leave it room.
- Plan a complete, collision-free path for it, forward and reverse, including multi-point turns. Then move the next one, until the junction is clear.
- If a plan fails or makes no progress, try another vehicle or path. Never repeat the same failed move, and never give up and wait forever.
- If nothing works, allow smaller safety gaps at walking speed, and ask vehicles further back in the queue to make room. Still no contact.
- Last resort: a vehicle still stuck after 3 simulated minutes may be removed, but only off-camera and never a tram. Log each removal as a failure.

### - [ ] Step 9: Leaving the pavement
- A vehicle may go onto the pavement only if it already has a planned way back to the road. The pavement is never a place to stop and wait.
- Getting back to the road has priority: other vehicles leave it a gap.
- A car and a pedestrian must not wait for each other forever. The pedestrian steps away, then the car moves.

### Done when
- [ ] Scenes A and B resolve by themselves within about 30 simulated seconds, and the trams in C no longer overlap.
- [ ] These scenes also work: two opposite cars both turning left, cars arriving from all sides without lights, a zebra blocked by a traffic jam.
- [ ] An automatic check of all signal-controlled junctions finds no conflicting greens and no direction or zebra that never gets green.
- [ ] Many long automated runs with heavy traffic and different random seeds end with no permanently stuck vehicle, no removals and no collisions.
  Report: number of runs, simulated hours, deadlocks detected and resolved, removals, the longest time any vehicle was stuck, the longest time
  any pedestrian waited at a green light.
- [ ] Any failure is saved as a new test scene, fixed, and run again.

Earlier rules still apply: physically plausible movement, no sideways sliding, no teleporting, no reducing traffic, no disabling collision checks,
trams do not reverse, frame rate about the same. What cannot be fully solved is told to the user.

**Known before the start:** M8 left 130 s of overlap in its long run, up to 0.6 m deep, 18 pairs with a tram or bus; two pairs of cars stuck for over eight
minutes at (-127, -376) and (511, -582); queues of up to 18 minutes at zebras. The simulation step is 8.5 ms in the widest view (limit 8):
this part should bring it under the limit again, since the rings will add to it.

## - [ ] Part 2: "Other" buildings, and their people (user)
Many buildings are labelled "Other" although their description shows offices, shops and flats.
- **Cause seen in the code:** `pack/classes.py` maps the registry's use codes 19, 22 to 27 and 30 ("jiná stavba" and similar) straight to class 7, "other". Places
  inside a building are only asked when its use is *unknown* (class 0), never when it is "other".
- Give each such building a fitting label from what is known: registry use, flats and residents, shops, offices and places inside, the
  OpenStreetMap tag. For example "flats with shops", "offices and shops", "hotel", "church". "Other" disappears from the interface; where nothing at all is
  known, say so in plain words.
- **People:** every building with residents counts for happiness, noise, air and all map views, whatever its label. Check it: residents in the
  happiness data against residents in the building data must match; report houses and people before and after.
- Count labels before and after, by class. Look at a sample by hand for wrong labels.

## - [ ] Part 3: vehicle profiles (user)
- Click a vehicle to open a card, like people have.
- **Cars:** kind of vehicle, who is inside (invented, first names only), from where to where, and sometimes the music radio they listen to, with a link to the station's own
  online player. Real stations with a sourced, working link in a curated file; name as text, no logo, opens in a new tab, nothing is loaded before the click.
- **Trams, buses, metro, trains:** line, direction, next stop, delay against the timetable in the simulation, people inside (estimate, by hour and never over capacity).
- **Service vehicles:** what they are doing now (call, delivery, sweeping, refuse round).
- **Parked cars** (user, 2026-12-26: "make sure that we know which cars are really parked"): their card says that they are parked, not driving to anywhere.
  - [x] Unlit lamps look unlit (they kept a bright white and red without glowing), whoever drives has the lights on by day too, and the simple far model has lamps as well.

## - [ ] Part 4: stops and metro stations (user)
- **Tram and bus stops:** sign post, shelter where OpenStreetMap has one, name and lines. **Metro:** the entrances that can be seen above ground, with their barriers and sign.
- **Never on a road:** a post or shelter stands on the platform or pavement, off every lane, track, zebra, cycle path and door; no vehicle's swept body touches one. Check it over the whole
  area, and do not simply drop the ones that do not fit: list them.
- **Metro entrances:** people walk round the barriers and go down and come up through the opening, like cars at the underground car parks. Nobody walks through a barrier.
- People wait at the stop, not beside it. Names as text, no logo.

## - [ ] Part 5: brushes for the street sweepers (user)
Turning brushes at the front and side and a roller below, lowered and turning only while sweeping; a little water and dust. They blend in like all details. Reduced motion: still.

## - [ ] Part 6: the name (user)
This is not Cities: Skylines. Remove the mention everywhere (files, notes, comments, texts) except the legal notes that say it is not that game and only took some
inspiration (`LICENSES.md`, `README.md`, `ATTRIBUTION.md`, one line in `CLAUDE.md`, the line in the game). Found on 2026-12-26: only `docs/ARCHITECTURE.md` lines 4 and 15 go
beyond that; no tracked file is named after it. The project **folder on the PC** still carries the name; a running session cannot rename it, the user gets the steps.

## - [ ] Part 7: recorded sounds
- Let the game play recorded files as well: `web/public/audio/`, loaded only when needed, at most 3 MB in all, the computer-made sound as fallback, author and licence in `ATTRIBUTION.md`.
- Look into `inbox/sounds/` at the start of every round (`docs/photos-and-sounds.md` tells the user how).
- Sweeper brushes and tram wheels in tight curves get a sound of their own.

## Parts 8 to 11: added by the user on 2026-12-26
Built after parts 1 to 7, in this order (following needs the profiles of part 3; new vehicles need the shape check of part 1, step 2). Each its own push.

## - [ ] Part 8: follow people, vehicles and animals (user)
- **Follow** button in the profile of every person, vehicle and animal; a press again, Esc or moving the camera ends it. The camera eases in and out, nothing jumps.
- The camera follows **calmly**: it does not copy each movement. Position and heading are smoothed separately, small turns and stops are ignored, sharp turns are taken as a wide, slow
  swing, with a limit on turning speed. Reduced motion: from above, without turning.
- **Never through a building** (the tricky part): look ahead along the way it will take, rise or come closer early instead of jumping back late. Also bridges, tunnels, trees, the ground.
  If the followed one goes indoors, underground or out of the area, the camera stays and says so.
- **Profiles for animals**, fun and invented (name, character, what it is doing now); invented parts are marked as such. Made so that the zoo's animals fit in later.
- Automatic check: follow many different ones for minutes; camera never inside a body or the ground, turning speed and acceleration under a limit.

## - [ ] Part 9: flyovers (user)
Nice, smooth, meditative; they show the magic and beauty of Prague. Never through buildings.
- **Now:** the current time, season and weather, at changing places, with soft transitions between them.
- **One long flight:** the same without any cut.
- **Through the year:** seasons and times of day change around the camera while it flies on (like the opening of a well-known racing game, where the surroundings change round the car).
- Interface hides, any key or click ends it, the user's own time, season and weather come back afterwards. Reduced motion: slow still views that fade into each other.
- Tiles ahead are loaded early: nothing pops in. Automatic check: distance to buildings and ground along every path, speed and turning, frame time during the flight.

## - [ ] Part 10: more kinds of cars, and rare special ones (user)
- **Everyday:** small city cars, SUVs, estates and saloons in sensible shares; a little less boxy and more detailed, **only if frame time and simulation step do not get worse** (measured).
- **Rare guests**, a seeded random event: a red Italian-style sports car, a 2000s two-tone hypercar, a German sports saloon, a historic British and a historic Italian classic, a small
  open two-seater. Recognisable by shape, but no badges, logos or brand names (hard rule 5).
- **Open cars:** the roof is open or closed by season and weather; when it is open the people inside can be seen. It never changes in plain sight without a movement or a blend.
- Collision shapes follow the new bodies (the shape check of part 1). They can be clicked and followed.
- [ ] **Same level of detail for all vehicles** (user, 2026-12-26): the special cars and the new trams must not be hyper-detailed beside simplified everyday ones, the contrast would be too big.
  They use the same building blocks, number of faces, window and lamp style as the others; if one gets more detail, all of them do. Checked by triangle counts per metre of vehicle and by a
  picture with old and new ones side by side.

## - [ ] Part 11: more tram types (user; pictures in `inbox/trams/`, local)
- There are already: T3 alone and as a pair, 15T, and the newest 52T. **Missing: Tatra T6A5 (as a pair) and Škoda 14T** (five sections). Compare the 15T, T3 and 52T with the pictures too;
  for the T3 `8-T3-drawing-side-front-rear.png` is the reference for proportions, the three folding doors, windows, cream and red bands, grey roof and the diamond pantograph.
- Whether T6A5 and 14T still run, and how many, is checked first (`curate-facts`, `tram_fleet.yaml`). A type out of daily service runs as a rare special, and its card says so.
- Section lengths, joints and tail swing go through the tram conflict check (scene C) before they are let onto the network. No logos, no advertisements.
- [ ] Same level of detail as the trams already there (the rule in Part 10).

## - [ ] Part 12: people from all over the world (user, 2026-12-26)
- [ ] **Tourists** are often from abroad: international first names that suit their country, and the country of origin on their card. Shares by country from the published statistics of guests in
  Prague (ČSÚ, by year), in a curated file with source (`curate-facts`).
- [ ] **Residents** are international too, as in real life: names from the mix of the city's population (ČSÚ, foreigners by citizenship in Prague). Their card does **not** say an origin or a
  citizenship (the user was unsure, not to be disrespectful): they live here, that is all the card needs.
- [ ] **Skin colour** varies. For tourists loosely by country (each country has a range, not one tone). For residents drawn from the mix of the whole city and only loosely tied to the name: a Czech
  name with darker skin and a foreign name with any skin both occur. No published statistic counts skin colour in Czechia, so the shares are an estimate and are noted as one in the data file.
- [ ] No job, behaviour, wealth or mood hangs on origin, name or skin colour. No stereotypes in clothes or texts. The same person stays the same when clicked again.

## Round 1 closes
Report `docs/M9_ROUND1_REPORT.md`: causes, numbers, places to look at, a table of what was not solved. Open points go to `docs/m9-todo.md`.

---

# Rounds 2 and on: one ring at a time

- **A ring** is every cadastral area of Prague that touches the present area, cut at the city limit. The first round works out all rings, writes the list with area, residents and forecast size
  here, and rounds off the parts of Praha 3, 5, 7 and 8 that are only half built today.
- Expected in ring 1 (to be confirmed): the rest of Smíchov, Holešovice, Karlín, Žižkov and Vinohrady, then Dejvice, Bubeneč, Střešovice, Břevnov, Košíře, Nusle, Podolí, Vršovice, Libeň. With it come
  Dvorecký most, Pankrác with its metro D site, Nusle Bridge and Stromovka.
- **D0 ring and metro D in 3D** when the ring that holds them is built.

### Every ring, in this order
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
