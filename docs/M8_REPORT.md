# M8 report

## Part 0: the user's three bugs

### Bug 1. Building windows flicker — solved 2026-12-25

**Cause.** Each house carries a number (its seed) from which the graphics card rolls which windows are lit, curtained or tinted. The card
hands that number to every pixel with a tiny rounding error, and the error changes with the camera. The dice turned the tiny error into
a completely different roll, so windows were lit anew in every frame. NVIDIA cards do this; the Intel chip on which every earlier
check ran returns the exact number, so it was never seen.

**The user's guesses:** lit windows re-rolled: right, though by rounding and not by the simulation. Overlapping surfaces: a small part, on
landmarks far away. Shimmer at a distance: a small part. Bloom and level-of-detail switching: not involved.

**Fix.** Every pixel takes back the exact number first (`facSnap`, `buildings/facade-shader.ts`). Also: seen along a wall, a pixel takes the
mean of many windows; small pieces of landmark models lose contrast before they shrink to a pixel (`landmarks/detail-fade.ts`); the near
plane moves out with height, for finer depth (`camera.ts nearPlane`).

Pixels per million that change visibly under a turn of 1/50 px, which nobody can see (RTX 2070, Medium, 1200 x 675):

| View                                | Before          | After         |
| ----------------------------------- | --------------- | ------------- |
| Wenceslas Square, near, night / day | 84,721 / 15,259 | 2,017 / 2,074 |
| Old Town, night / day               | 53,569 / 5,268  | 4,311 / 4,451 |
| Castle, night                       | 23,680          | 2,881         |
| Middle distance, night / day        | 12,758 / 3,205  | 4,649 / 2,349 |
| Far, night / day                    | 13,031 / 6,327  | 5,793 / 3,738 |

**What is left** is mostly not windows: outlines of roofs, landmarks, thin twigs and lit shop fronts still crawl a little while the camera
moves, as four samples per pixel allow. Smoother edges would cost frame time.

**Frame time** (UHD 630, Medium, 1080p, mean of two runs each, ms): Old Town night 34.5 → 34.9, Wenceslas night 25.9 → 26.2, Old Town Hall
day 40.1 → 40.5, far day 34.9 → 35.3. The runs of one build differ by up to 1.6.

**Check.** `tests/e2e/view.spec.ts` "windows keep their light while the camera moves" (old build 22,269, new 2,253 to 4,005, limit 9,000), on
every push. In full, on a real card: `node tests/visual/window-flicker.mjs --gpu fast`.

### Bug 2. Pedestrians wiggle and flicker while walking — solved 2026-12-25

**Cause.** Three things together:

1. The step aside for others (`passing.ts`) looked only at the nearest person and chose its side anew every other tick: right, left, right.
   It was at work in about nine of ten zigzags.
2. The drawn body was pulled to its point on the path and turned to wherever it had just moved, 95 % of the way within a tenth of a
   second. There was no limit on turning or acceleration, so every small change beside the way became a visible twitch.
3. The legs swung at one pace whatever the speed, and stopped in mid-step when somebody stood for a moment. This is the separate
   animation problem.

**The user's guesses:** the avoidance between pedestrians: right, the main cause. How paths are made and followed: the paths are fine, the
following was the second cause.

**Fix.** One walking model instead of layers (`sim/peds/walking.ts`, `avoid.ts`): people walk the way they face, with limited turning
(2.2 rad/s) and acceleration, after a point a little ahead of them. They predict where others will be up to 3 seconds ahead, choose the
cheapest small change of direction or pace, keep the side they chose until they are past, then drift back to their line. In dense crowds they
slow down or wait. Round a car or a wall they keep going the same way round. The legs follow the real speed (`render/agents/gait.ts`).

Twelve places on the real map, 13:00, per person and minute of walking (`pedwiggle.ts`):

|                                                             | Before       | After            |
| ----------------------------------------------------------- | ------------ | ---------------- |
| Sudden turns (over 25° in a tenth of a second)              | 6.7 to 36.6  | **0** everywhere |
| Turns left and right again (12° or more each, within 1.5 s) | 14.6 to 79.8 | 1.1 to 4.8       |
| Jolts (over 6 m/s²)                                         | 16 to 48     | 0.3 to 2.6       |
| Two people nearer than 0.35 m (seconds)                     | 0.01 to 0.46 | 0 to 0.2         |

**What is left.** Walking round somebody is one turn out and one back, so the second row cannot be zero. At 4× and 16× speed a tick is 0.4 and
1.6 s long, and turns look quicker. A person who sits down still changes from walking to sitting at once, as before.

**Frame time** (UHD 630, Medium, 1080p, 13:00, mean of two runs each, ms): Old Town Square 40.8 → 41.2, bridge tower 37.0 → 37.1, Wenceslas Square
29.2 → 29.0. **Simulation step:** 4.0 → 4.1, 3.8 → 3.9, 3.8 → 4.1 ms.

**Check.** `tests/unit/sim/ped-walk.test.ts` on every push: empty pavement, head-on, overtaking, a crossing with two streams, a crowd at a stop. The
old build fails four of the five (turns of 43° to 85° in one tick, limit 20°).

### Bug 3. Vehicles still deadlock — solved 2026-12-25, with a remainder

**Cause.** Four things:

1. The old rule (`deadlock.ts`) looked only for closed rings of waiting vehicles, and its last resort was to let one car dissolve. No car
   could back up, pull aside or take turns.
2. Many jams were made by the map: where a street divides into two halves, both lay on top of each other for the first metres, and turns
   began inside the next lane. Vehicles touched before they met anyone, and then no way out existed.
3. Cars looked straight ahead at a bend, so they saw the wrong neighbours and missed the right ones.
4. Stops without an end: buses past their last stop crept on at 6 cm/s with a queue behind them (two rules took turns, one stopping what the other set off), and
   the police stop described below.

**Fix.** `sim/traffic/jams.ts` with `rings`, `jam-plan`, `drive-plan`, `retreat`, `acts`: a ring is found, every way out is driven through
beforehand pose by pose against all bodies and houses (steering limits, turning circle, trailers), and the cheapest is taken: go past,
move to the edge, turn off, back up with the queue behind from its last vehicle on, and last the kerb. The one who gives way keeps doing
so until the other is past; nobody new enters meanwhile. Trams never steer or reverse. No vehicle is taken away for being stuck.
Street halves got room (884 links, `track-room.ts`), turns start in their own lane (`path.ts`), sensing follows the curve (`swept-sense.ts`).

Eight places, 17:00, five minutes each, same start (`tests/e2e/tools/jamwatch.ts`):

|                                              | Before      | After       |
| -------------------------------------------- | ----------- | ----------- |
| Bodies in each other (seconds, all vehicles) | 812         | 3.9         |
| Pairs that touched: cars / with tram or bus  | 50 / 36     | 0 / 2       |
| Jumps                                        | 13          | 0           |
| Taken away in view because stuck             | 7           | 0           |
| Traffic part of the step / whole step (ms)   | 0.29 / 3.51 | 0.40 / 3.59 |

**The long run:** the same eight places at twice the measured traffic, half an hour each (458 vehicle hours): no jump, nobody taken away, 411
stand-offs met, 18 times no way out was found at first (it is tried again every 4 s). Bodies in each other: 130 s in
all, 15 pairs of cars and 18 with a tram or bus, 0.4 to 0.6 m deep. It also found one jam that would have lasted for ever: a lorry stopped by
the police in a one-lane street, with the police car stuck in the queue behind it. Six minutes on, with the police still stuck, the lorry now drives on
(`scenes.ts`, `police-stop.test.ts`); in the repeat that queue was gone.

**Frame time** (against the build before all three bugs; UHD 630, Medium, 1080p, 13:00, mean of two runs each, ms): Old Town Square 42.5 → 42.2, bridge tower 38.4 → 37.7, Wenceslas Square
29.8 → 29.7.

**What is left.**

- A few grazes of about 0.4 m, mostly a car's corner and a tram.
- At twice the traffic two pairs of cars stood in each other's way for more than eight minutes, at (-127, -376) and (511, -582).
- At 4× and 16× speed a tick is 0.4 and 1.6 s long: bodies touch now and then, and at (1181, -140) two cars stood 586 game seconds at 4×.
- Queues behind a zebra with a steady stream of people lasted up to 18 minutes at twice the traffic. That is waiting, not a deadlock.
- People: a car's nose brushes somebody about once in two minutes per place (29 times in 8 places in 5 minutes, 0.3 s each). It was
  the same before; found with the new check, not solved.
- The annoyance of people who step aside for a car on the pavement comes with part 6.

**Check.** On every push: `standoff.test.ts` (head-on, queues on both sides, car and tram, bus and car, blocked junction, and an ordinary
queue that must not trigger anything), `turn-path.test.ts`, `fork-room.test.ts`, `transit-runout.test.ts`.

### Shadows glide with the sun (asked by the user) — done 2026-12-25

**Cause.** The shadows are kept in pictures seen from the sun, drawn anew whenever it had turned by 0.04°: about six times a second at 1×, every
ten seconds in real time. Each new picture moved every edge at once.

**Now** there are two such pictures at a time, one for where the sun was a moment ago and one a small step on, and what is shown goes from the first
to the second as the sun turns (`shadows.ts`, `shadow-shader.ts`). Another time of day blends over in 0.4 s. The maps are drawn a third as often.

Share of the shadow movement that comes in jerks (`tests/visual/shadow-glide.mjs`), and the largest change in one frame against the usual one:

| View                        | Before           | After             |
| --------------------------- | ---------------- | ----------------- |
| Old Town, 1×                | 96 % (404 / 1.4) | 0 % (19.8 / 19.2) |
| Old Town, real time         | 65 % (356 / 0.3) | 0 % (0.5 / 0.3)   |
| Wenceslas Square, 1×        | 89 % (102 / 1.2) | 0 % (7.2 / 6.4)   |
| Wenceslas Square, real time | 23 % (112 / 0.6) | 0 % (1.2 / 0.6)   |
| Far, 1×                     | 74 % (128 / 1.3) | 0 % (3.7 / 3.5)   |

**Frame time** (UHD 630, Medium, 1080p, mean of four runs, ms): Old Town Square 42.2 → 43.4, Old Town with a low sun 40.8 → 41.8: about 1 ms, for
looking into two pictures. **What is left:** at 4× and 16× the steps between the two pictures are longer, and long shadows blend rather than glide.

**Check.** `tests/unit/shadows-glide.test.ts` on every push: no frame moves the shadows more than three times what the sun turned.

## Part 1: facts

- 17 construction projects, 14 mood factors and 7 age tables with their sources (`docs/m8-facts.md` has the format,
  `pipeline/prague_pipeline/content/construction.py` checks it: two sources per record or a low-confidence mark with the reason).
- Positions: 16 of 17 confirmed on the map; the 17th (Bubny–Zátory) is not shown.
- **D0 ring: less clear than hoped.** The published street figures compare a 2040 model of the *whole* ring with 2015 counts. They are not
  a with/without test of the northern part. Lorries fall strongly (Kbelská 8,800 → 1,500 a day), but the EIA expects 2,600 *more* cars a
  day on the north–south highway. Nothing was found for V Holešovičkách, Argentinská or the Karlín embankment.
- Nearly all heights and the state of the shells are estimates. So are household sizes by district (only the city's share of one-person
  homes is published) and all weights of the mood factors.

## Parts 2 to 4: the switch, the sites, the finished city

Pushed together: the site, the time-lapse and the finished houses share their code.

- **Places** (scene x, z): Masaryk deck 1007, -73; Wenceslas tram 487, 724; Smíchov City -1126, 2582; Smíchov terminal -929, 2981;
  Rezidence Na Plzeňce -866, 2526; Philharmonic 1277, -1278; MUSE7 1200, -2185; SO-HO 2 2418, -1714; Rohan City 2547, -1041.
  See them all with `node tests/visual/projects.mjs <outdir>` (today, half-way, finished, undone).
- **Undo gives back the very same edits document** (unit test, in any order), so the city from before. Tiles cross-fade; the site
  dissolves only once the finished houses are drawn.
- **Fences:** the stage now stops when a fence stands on an open street, track or path. The check found three faults at once: 8 m at
  Masaryk station and 4 m on Wenceslas Square (streets whose edge, not middle, reached into a site; the ends of streets; mitred corners).
- **Walkways under a new house are shut** in the simulation, with the way out that floods and fires use. Nobody walks through it.
- **Simplified:** the finished houses are plain volumes with our own fronts. Streets and staying houses cut their outlines: the
  Philharmonic keeps 56 % (the real project moves the road and the tram there, the game does not), the Masaryk deck 81 %.
- **Frame time** (Intel UHD 630, mean of 3, previous build → now): Smíchov with the biggest site in view 34.6 → 35.5 ms, Wenceslas Square
  28.6 → 28.7 ms, Old Town without a site 42.0 → 41.8 ms. The limit of 1 ms is just kept. Simulation step unchanged (2.3 ms).
- **Not solved:** a fire cannot be started in a new house (the simulation has no such body), and cars do not see the building sites
  (none stands on a street).

## Part 5: new traffic, the ring and metro D

- **What each project changes** is worked out by the traffic model beforehand (`demand/projects.py`) and laid over today's flows when the
  project is finished. New car trips a day: Smíchov City 7,149, Rohan City 1,570, Philharmonic 1,494, SO-HO 480, Na Plzeňce 403, MUSE7 368.
  Adding up all projects differs from one full calculation by 1 % on average; 99.8 % of the main-road length is within the 10 % the plan allows.
- **D0 ring:** lorry kilometres in the area fall by 33 %, all traffic grows by 0.3 % (the published 2,600 and 2,700 more cars a day on the
  highway and in the Strahov tunnel). Deliveries stay. **Miss:** on Strakonická lorries fall by 39 %, the source says 43 %; more
  would have to take lorries that deliver in the area.
- **Trams on Wenceslas Square** run once the track is finished: lines 6, 14 and 29 by the plan PID published, stop by stop, 921 trips
  in the timetable. **Not modelled:** the changes of lines 2, 4, 11, 21, 24 and night line 90. Line 14 ends at Na Knížecí.
- **Metro D** changes no car traffic: no source says how many trips it replaces. Homes near its stations get a better public transport value.
- **Not solved:** speeds on streets with changed flows stay as they are.
- The traffic, noise and air views now follow the finished projects too.

## Part 6: happiness

- 9,210 houses with 185,842 people have a value from 0 to 100, now between 49 and 69, mean 57 (Praha 3: 55, Praha 8: 60). 13 causes, each with
  its source; every weight is an estimate. The card shows the three strongest reasons, the rest on request.
- **Test:** `tests/unit/sim/mood.test.ts`, on every push: queue, people pushed aside by a car, noise and air, tram line cut, tram line lost, flood, fire,
  building site, finished project, new park. Each alone moves the value the right way, moves no other cause, and goes back. `mood-pilot.test.ts` does
  it on the real data.
- **Cost:** 0.06 to 0.10 ms per simulation step (limit 0.3). Download: 0.13 MB.
- **Rest of bug 3 done:** people who step aside for a car on the pavement count as part of the jam at the houses there.
- **Weak spots:** the noise is that of the street front for the whole house. Ways to school and doctor are straight lines times 1.3. The way to work is one city-wide guess
  stretched by the jams around the house. "Rising prices" weighs nothing, because prices do not change in the game. No project brings a new park
  with a published outline, so that cause is only tested.
- New houses of finished projects have no value of their own.

## Part 7: map views

- Six new views: happiness, rent, public transport reach and green reach (the houses are coloured), flood risk and building sites (the ground is
  coloured). Each has a legend, its sources as links and the mark "estimate".
- **Rent** colours whole districts and never a single house. The four known districts lie close together (about 480 to 500 CZK/m2), so the steps are
  small. The legend says so. Areas without a figure stay grey.
- **Colours** are checked by `tests/unit/map-views.test.ts`, on every push: every two neighbouring steps stay apart for the three common kinds of
  colour blindness.
- **Weak spots:** green reach is a straight line, not a walk. The transport reach is by day only. The views of the ground are drawn on a
  1,024-pixel map of the area, so their edges are a few metres rough.

## Part 8: click a person

- A click on anybody within 300 m opens a card: first name, age, household, work, the house they live in, what they are doing, where they go and how
  far it still is, and what bothers them at home. A ring marks them, a line on the ground shows their way.
- **The same person always gives the same card** (`tests/unit/people-pilot.test.ts`, everybody in the window asked twice, and `life.spec.ts` with real clicks).
- **The way told is the way walked:** 423 people on the real map were followed for 40 seconds after their way was told. None was more than 10.5 m from it
  (the width of a pavement with people stepping aside).
- **Nobody real:** a common first name of the generation, never a surname; age, household and work are drawn from the 2021 census of the district.
  Tourists, pupils, the police, buskers and homeless people get no invented life.
- **Weak spots:** a person who leaves the simulated window is gone, and their card closes. The house is one near the place where they first appeared.

## Fire units stuck on the way (found by the tests of part 5)

- **Cause:** fire engine and ladder could block each other at a junction (seen in Žitná, scene 575, 1225), far from the fire. Nothing freed them there, so the
  fire burned on for ever. Seen in 3 of about 20 fires.
- **Fix:** a unit that is late and has not come 25 m further in 60 s is taken out and sent again. `tests/unit/sim/fire-response.test.ts` fails without it.

## Part 9: city feed

- A drawer on the left (key 7) with short posts by invented residents: first name, age, street, time, and a link that takes the view there.
- **Causes:** events and their end, crashes, stops by the police, queues, cars on the pavement, the weather, finished and undone projects; in
  between, what is good or bad about the writer's own house (the same values its card shows).
- **Test** (`tests/unit/feed.test.ts`, on every push, on the real map): for every post its cause is looked up in the simulation at the moment it appears. No wording comes
  twice within 24 hours of the game. Switched off, nothing is written, and nothing is told afterwards. All 110 wordings exist in both languages.
- The way to work is written about only by people who work; "round the corner" only within 150 to 400 m.
- **Weak spots:** a fourth fire within a day of the game gets no post, because all its wordings are used. Markets, boats and the aircraft are not written about.

## Part 10: the finish test

`tests/unit/m8-finish.test.ts`, on every push, on the real map. The same simulation is measured today, with the project finished, and undone:

| | Today | Finished | Undone |
|---|---|---|---|
| **Tram on Wenceslas Square:** fenced pieces of ground | 8 | 0 | 8 |
| ... trams of the new lines seen on the new track in 5 minutes | 0 | 6 | 0 |
| ... happiness within 300 m | 55.9 | 61.7 | 55.9 |
| ... lorry km a day on the main roads | 98,712 | 98,712 | 98,712 |
| **D0 ring:** lorry km a day on the main roads | 98,712 | 64,597 (-35 %) | 98,712 |
| ... all vehicle km a day there | 2,570,539 | 2,582,758 (+0.5 %) | 2,570,539 |
| ... happiness along the lorry roads (within 120 m) | 54.75 | 54.87 | 54.75 |

The ring changes happiness very little: most of the noise and exhaust on these roads comes from cars, and those stay.

## Frame time and simulation step at the end of M8

Intel UHD 630, Medium, 1080p, mean of three runs each in turn, build before M8 against now:

| | Before M8 | Now |
|---|---|---|
| Smíchov, the biggest site in view (-1126, 2582) | 34.6 ms | 35.5 ms |
| Wenceslas Square, site in view (487, 724) | 28.2 ms | 28.2 ms |
| Old Town, no site (-200, 0) | 40.6 ms | 40.9 ms |

- **Limits:** +1 ms with a site in view is kept (+0.9). Without a site the limit was 0; +0.3 was measured, which is less than the runs differ among themselves (39.9 to 41.2).
- **60 fps is still not met** on this graphics chip; that was so before M8.
- **Simulation step:** residents, happiness and feed cost 0.05 to 0.1 ms. For the first 30 s after loading it is 1 ms, while noise and air are worked out for every house, and
  the very first step takes about 0.3 to 0.5 s longer (it runs beside the picture, which goes on).
- **Miss, found at the end: the limit of 8 ms is broken in the widest view** (the one the game opens with; 1,650 vehicles, 5,000 agents). In the browser the step
  there takes 8.5 ms, before M8 it took 6.8 (mean of two runs each). Nearly all of it comes from the fixes for the vehicles that blocked each other and for the
  people who wiggled (bugs 2 and 3); their sections above measured close views only, where the step stays at 2.3 to 5 ms. Skipping what a car cannot reach gave
  0.3 to 0.4 ms back, with every counter of the simulation the same. The rest is spread over a dozen small functions. The step runs beside
  the picture and has 100 ms, so it costs no frames.
- A single screenshot came out white where the city should be. It never came again: 3,600 frames in a row, read back one by one, had none.

- **Download:** the whole site grew by 0.5 MB as sent (24.4 → 24.9 MB); 2.2 MB on disk. First visit 6.5 MB.

## Look score

**2.83** (19 views, reviewer of 2026-12-24 gave 2.86): flat, as no work was done on facades. **The target of 4.0 is not met**, 13 of 19 views are below 3. Best: castle
panorama 3.5; weakest: Wenceslas Square 2.1. It costs most that ground floors cannot be read from 300 m and that window grids repeat. The large building sites
(Smíchov, seen from Anděl; Wenceslas Square) are mostly bare ground with a fence, and look empty from above: open. The fences on Wenceslas Square were looked at again: each crossing has its gap.

## Misses and open points of M8, in one list

1. Simulation step in the widest view 8.5 ms (limit 8), 1.7 ms more than before M8 (bugs 2 and 3).
2. Look score 2.83 of 4.0; 60 fps not met on the Intel chip. Both older than M8.
3. Six of 17 projects are not shown (no plan with dimensions, outside the area, or disputed).
4. Lorries on Strakonická fall by 39 %, the source says 43 %. Changes of lines 2, 4, 11, 21, 24 and 90 are not modelled; speeds are not worked out again.
5. No project brings a park with a published outline; rising prices weigh nothing; new houses have no happiness value and cannot burn.
6. Outlines cut by streets and staying houses: Philharmonic 56 %, Masaryk deck 81 %. Big sites look empty.
7. Parts 5 to 8 went out in one push instead of one push each: the fire units found by the tests of part 5 were settled first.
