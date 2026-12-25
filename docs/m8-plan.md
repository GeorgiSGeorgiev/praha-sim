# M8 plan: residents, happiness, city feed, constructions

Written 2026-12-25 on `1e286a5` (CI green, live). Started by the user the same day with **option A** (below) and three bugs that come
first (part 0). ★ = asked for by the user. Status marks: `[ ]` open, `[x]` done, `[-]` missed or dropped, with the reason and the number.

**Goal (ARCHITECTURE §11):** pressing "Finish building" changes the street network, people's happiness and the ways lorries take.

## What the player gets

1. Click a person: who they are, where they live, where they are going, what bothers them.
2. Every house and district has a happiness value, with its reasons. ★ Jams annoy people.
3. A city feed with short posts by made-up residents about what is really happening in the simulation.
4. The real construction sites of today, with fences, cranes and half-built shells.
5. ★ "Finish building": the site grows into the finished project in a short time-lapse. Streets, trams, lorries and moods
   change with it, and people comment. "Undo" brings today's state back.
6. ★ The D0 ring from Ruzyně past Suchdol to Březiněves, with its effect on lorries in the city.
7. New map views: happiness, rent, reach of public transport, reach of green areas, flood risk, construction sites.

## Where the projects lie

The built 3D area reaches from about Smíchov station to Holešovice. Several projects lie outside it. Positions were checked
against the area's limits with approximate coordinates; statuses come from a first web search, and part 1 checks every one again.

| Project | In the 3D area | Status found | In M8 |
|---|---|---|---|
| Masaryk station platform and Florenc | yes | under construction since 2024, planned end 2027 | site → finished |
| Smíchov City | yes | under construction | site → finished |
| Smíchov terminal | yes, at the edge | planned end 2030; whether work has started: to check | site → finished |
| Rohan City and Nový Rohan (Karlín) | yes | being built, by two developers | site → finished |
| Tram on Wenceslas Square | yes | track planned for summer 2027; sources disagree | planned → finished, trams run on it |
| Vltava Philharmonic Hall | yes | permit applied for, start planned 2028 | planned → finished |
| Bubny–Zátory | yes | to check | planned → finished, plain massing |
| Main station rebuilding | yes | in preparation, design not final | planned → finished if a design is published |
| Railway bridge at Výtoň | yes | reports disagree: repair (February 2026) or a new bridge (autumn 2026) | only once part 1 finds a clear answer |
| D0 ring, sections 518 and 519 ★ | **no** | preparation; start named between 2027 and 2028 | on the overview map (option A) |
| Metro D | **no** (Pankrác is about 1 km south) | Pankrác–Olbrachtova under construction; further dates conflict | on the overview map (option A) |
| Dvorecký most | **no** (about 1 km south) | **opened in April 2026** for trams, buses, cyclists and people on foot | nothing left to finish; comes with M9 as an existing bridge |

**After part 1 (2026-12-25):** 17 projects researched, every record in `data/curated/constructions.*.yaml`. Eleven are shown:
Masaryk station and Florenc (now to the end of 2028), Smíchov City (2032), Smíchov terminal (rail works under way; the city's
terminal not begun, 2033), Rohan City stage 2, the Wenceslas Square tram (**under construction**, opening June 2027), the
Philharmonic Hall (2028–2033), three sites found by the search (MUSE7 and SO-HO 2 in Holešovice, Rezidence Na Plzeňce in Smíchov),
the D0 ring (works 2028, opening 2031) and Metro D (first part 2032). Six are left out, each with its reason in the record
(`left_out`): Florenc21, Bubny–Zátory, main station and Vinohradská 8 have no plan with dimensions; Nový Rohan lies just east of the
3D area; at Výtoň a new bridge is decided, but permits and the dispute over the protected old one are open.

Part 1 also looks for sites missing from this list. At most 12 projects are built; the best documented ones come first.

## Decided by the user: projects outside the 3D area (option A)

The D0 ring and Metro D appear now on a simple overview map of all Prague, with their own "Finish building" button. Their effects
inside the area are real: other traffic at the area's edges, fewer lorries, happier people. The road, tunnels, Suchdol bridge and
stations are built in 3D in M9, when the whole city exists. No separate 3D piece around Suchdol in M8.

## Parts, in order

One part = one push: lint, tests, CI green without a retry, live, then the next.

| # | Part | Finish test |
|---|---|---|
| **0** | **The user's three bugs**, one at a time, each its own change (next section) | the "done when" of each bug |
| 1 `[x]` | **Facts:** `constructions.yaml` (status, dates, outline, effects, sources), traffic forecasts for the D0 ring, mood factors, age groups | every record has two sources or a low-confidence mark; every position checked on the map |
| 2 `[x]` | **Project switch:** one project = one bundle of changes (houses, streets, tracks, model), on and off | finish and undo gives back exactly the city before; nothing pops |
| 3 `[x]` | **Construction sites** as they stand today | no fence on a lane, track or footpath that is open; no floating part |
| 4 `[x]` | **Finished states** and the time-lapse for the projects in the area | the landmark checks (holes, loose parts, fronts in walls) pass for every new model |
| 5 `[x]` | **New traffic:** flows for each project, D0 ring and Metro D on the overview map | with the ring, lorries passing through fall as the sources say; deliveries stay |
| 6 `[x]` | **Happiness** of houses and districts, with reasons | each cause alone moves the value the right way: jam, noise, bad air, lost tram, new park, finished site |
| 7 `[x]` | **Map views** | legend, source and "estimate" mark on each; colours safe for colour-blind people |
| 8 `[x]` | **Click a person** | the same person always gives the same profile; the journey told is the one the person walks |
| 9 `[x]` | **City feed** | no post without its cause in the simulation; no repeats within a game day; can be switched off |
| 10 `[x]` | **Finish test of M8**, look score, report `docs/M8_REPORT.md`, close | below |

**Finish test of M8:** for one project in the area and for the D0 ring, one automatic test measures before and after:
streets and lines open, lorries on the main roads, average happiness nearby.

## Part 0: three bugs of the user, before anything else

For each one: reproduce it, find the root cause, tell the user briefly what it was, fix it, verify the fix. One at a time, as separate
changes. The causes named are the user's guesses, not findings.

### - [x] Bug 1. Building windows flicker (2026-12-25, `docs/M8_REPORT.md`)
The windows of many buildings flicker when the camera moves or zooms. Most noticeable at night, because the lit windows flicker.

- **To check:** window surfaces overlapping the walls (z-fighting); small bright windows shimmering at a distance (aliasing, possibly
  amplified by bloom); level-of-detail switching; lit windows being re-randomised.
- **Done when:** windows are stable during slow and fast pans and zooms, day and night, near and far. A window's light changes only
  when the simulation switches it on or off. Distant buildings still look lit at night.

### - [x] Bug 2. Pedestrians wiggle and flicker while walking (2026-12-25, `docs/M8_REPORT.md`)
Many pedestrians rapidly change direction, rotate or go back and forth, which breaks the immersion. Suspected: the avoidance between
pedestrians, or a bug in how paths are made and followed. The collision must stay active, but look ahead instead of reacting at the
last moment.

- Most pedestrians have a destination and a path they try to stick to. Tourists and dog walkers may wander, stop and change their
  mind, but also smoothly.
- They predict where others will be in the next few seconds and adjust early, with a small change of direction or speed.
- Once they choose a side to pass on, they keep to it, then return to their path.
- Turning speed and acceleration are limited, with no instant direction changes.
- In dense crowds they slow down or wait instead of jittering.
- **Also check** whether the flicker is a separate rendering or animation problem.
- **Done when:** no visible left-right jitter on empty pavements, in head-on encounters, at crossings, or in crowds at tram stops, and
  pedestrians still don't walk through each other.

### - [x] Bug 3. Vehicles still deadlock (2026-12-25, `docs/M8_REPORT.md`)
When two vehicles meet where they cannot pass each other, they get stuck forever. They should manoeuvre their way out, like real drivers.

Preferred order:
1. One waits while the other passes, if there is room.
2. One or both move closer to the edge of the road, if this is collision-free.
3. One reverses until there is enough space, then the other passes.
4. As a last resort, a vehicle goes slightly onto the pavement, slowly and only if that space is clear. Nearby pedestrians step aside
   and get slightly annoyed.

Corner cases:
- Exactly one vehicle yields, and the decision sticks. They must not both reverse, or both move forward again, in a loop. Choose by who
  has the shorter and safer way back.
- Queue behind one or both: the side that can clear more easily backs up, starting from the last vehicle.
- Three or more vehicles block each other in a circle, e.g. at a junction.
- Trams cannot steer or leave their rails, and should not reverse to resolve this. Other vehicles make way for them.
- Long vehicles (buses, trucks) need more space and swing out when turning.
- Reversing vehicles check for pedestrians, parked cars and traffic behind them, and don't back into a junction or onto tram tracks
  unless they can clear them.
- Vehicles waiting normally (red light, tram stop, traffic jam) are not deadlocked and must not trigger this.
- New vehicles should not enter a narrow section until it is resolved.

Movement must be physically plausible: steering geometry and minimum turning radius, limited steering speed, acceleration and braking.
No sideways sliding, rotating on the spot, wiggling, teleporting, passing through things, or removing stuck vehicles.

- **Done when:** a long run with heavy traffic has no permanent deadlocks and no collisions. Also small repeatable test scenes: a head-on
  meeting in a narrow street, the same with queues on both sides, a car against a tram, a bus against a car, and a blocked junction.
- **Seen while planning (2026-12-25):** `sim/traffic/deadlock.ts` looks only for closed rings and in the end lets one car dissolve, also in
  view (`LAST_S` 75 s); its own comment says no car reverses. That removal has to go, not only become rarer. `patient.ts`,
  `escape.ts` and `make-room.ts` touch the same problem; read them before adding a new system.

### - [x] After the bugs: shadows glide (asked by the user 2026-12-25; `docs/M8_REPORT.md`)
In real time and at 1× the shadows of the buildings move on in small steps as the sun turns. They should glide.
- **Done when:** from one frame to the next the shadows move no more than the sun does; look and frame time as before.

### For all three
- Not by fewer pedestrians or vehicles, and not by switching off collision checks.
- Performance about the same; frame rate measured before and after each bug.
- What cannot be fully solved is told to the user, not hidden.

## How it is built

- **Project switch:** the world editor can already remove houses, add and cut streets and tracks, and cross-fade the changed tiles.
  A project becomes such a bundle plus its own models. The finished set is kept in the browser.
- **Traffic flows:** today's hourly flows are fixed per street. The pipeline works out the change each project makes, and the browser adds
  the changes of the finished ones. A test compares the sum with a full calculation for the likeliest pairs; if a pair is
  more than 10 % off on main roads, it gets its own calculation.
- **D0 ring:** it changes how much traffic enters at the edges of the area. The amounts come from published forecasts, not from a guess.
  If none is free to use, they are marked as an estimate.
- **Trams on a new track** take over parts of existing lines by the published line plan, marked as an estimate where there is none.
- **Happiness:** from 0 to 100 per house. Fixed parts (walk to school, doctor, park, stop; flood risk; rent) are worked out by the pipeline.
  Moving parts (jams, noise, air, cancelled trams, events, building noise) are updated a little per step in the simulation. Every weight is an
  estimate and lives in one file. The panel always shows the three strongest reasons.
  As built: jams are the rush-hour delay of the published speeds around the house plus the queues seen now (vehicles standing over 100 s, and
  people made to step aside for a car on the pavement). Flood counts fully with water at the house and by a part inside the hundred-year
  flood. "Rising prices" is in the facts but weighs nothing: prices do not change in the game. No project brings a new park with a
  published outline; the cause is built and tested, and waits for one.
- **Rent** is known per district only, so the view shows districts, never single houses.
- **People:** first name only, never a surname, so no profile can match a real person. Ages and households follow the census.
  As built: the profile is drawn from the person's number and the place where they came out, so it stays for as long as they are in the
  simulation. Tourists, pupils, the police, buskers and homeless people get no invented life, only what they are doing.
- **Feed:** our own sentences in English and Czech, with made-up names. No real people, parties or complaints about named companies.
  As built: the simulation decides that and what a post is about (`sim/feed/`), the words are i18n strings. Each of the 110 wordings comes
  at most once in a day of the game; when all fitting ones are used, nobody writes. The feed is a drawer with a count, no pop-up.

## Limits to know now

- Finished buildings are **our own simplified versions**. Designs such as the Philharmonic Hall are protected works, so they are not copied;
  height, outline and rough form follow published figures. The panel says so.
- Happiness is a game value, not a survey, and says so.
- The traffic model fits 70.8 % of the counted streets, but only about 55 % of those left out of the tuning, and lorries 18 %. The effect of the
  ring shows the direction, not an exact number.
- Opening dates change often; each project shows the date its facts were checked.

## Budgets

| What | Limit over today's build |
|---|---|
| Frame time (Intel UHD 630, Medium, 1080p) | at most 1 ms with all sites in view; 0 ms with none |
| Simulation step | at most 0.3 ms more, and under 8 ms in total |
| Download | at most 2 MB more; models load only near their site |

## Not in M8

- Look of the ordinary houses (2.86 of 5): proposed as its own round before M9.
- Extending the 3D area, airports, live data, sharing a view by link: M9.
- Leftovers from M7 (`[-]` in `docs/m7-todo.md`), except where a part touches the same place.

If time runs short, whole projects are left out from the end of the list. The effects, the D0 ring and "Undo" stay.

## Sources of the first status check (2026-12-25)

- Dvorecký most: https://pid.cz/dvorecky-most-bude-otevren-18-dubna-rada-tramvaji-a-autobusu-zamiri-do-novych-tras/
- Philharmonic Hall: https://www.estav.cz/cz/14891.vltavska-filharmonie-stavba-za-12-33-miliardy-ma-zacit-v-roce-2028-ma-zazadano-o-povoleni
- D0 518/519: https://www.denik.cz/podnikani/prazsky-okruh-sever-20250930.html
- Metro D: https://ct24.ceskatelevize.cz/tema/metro-d-851
- Masaryk station, Smíchov, Rohan: https://cc.cz/podivejte-se-co-a-za-kolik-letos-praha-stavi-zacit-by-se-melo-s-projekty-za-padesat-miliard/
- Trams: https://pid.cz/sest-novych-tramvajovych-trati-pro-150-tisic-cestujicich-denne-jak-to-pojede/
- Výtoň: https://www.ceskenoviny.cz/zpravy/na-vytoni-vznikne-novy-zeleznicni-most-stavajici-propoji-chuchli-a-modrany/2910572
