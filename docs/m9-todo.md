# Left over from M9, round 1

What round 1 (`m9-plan.md`) could not fully solve, with its number and what is known about it. Coordinates are scene metres (x, z).

## Traffic

- **Bicycles in a tight group** overlap by up to 0.7 m, about 1000 s of contact in eight places of 280 s each (step 6). People keep apart from each other; the
  bicycles of a group do not.
- **Footways and squares that cars use too:** contacts of about 0.2 s between a slow car and somebody on foot. Also in crowded junctions, up to 0.65 m in about 2 % of the crowd runs.
- **Two dense groups of zebras,** (522, -588) and (501, -578): queues of up to 219 s at twice the usual traffic. They move, but the people take most of the room. The same at (-353, 158), where
  two zebras follow one another.
- **A height step in our data at (1089, 203):** the tram tunnel comes up from 193.7 m to 199 m within 3 m at a junction on three levels. Tram and cars look as if they touched there.
- **A street of 1.2 m at (964, 148)** (links 782 and 783): the data has a tiny link between two junctions, and cars turning there swing into the oncoming lane. Jams there clear at one pair in about
  20 s; the longest wait was 251 s.
- **The slowest knot of the crowd runs** (`crowdfuzz.ts plain 86`): seven vehicles, among them two lorries, get out after 180 s and several tries. All others of its kind take 38 s or less in nine of
  ten runs.
- **Small contacts** in the last long runs: in 13 of 2000 crowd runs up to 0.34 m, mostly the tail of an 18 m lorry at a standing neighbour (`corner` 83 and 166, `wide` 6); in the city 1.2 m between a car
  and a cargo bicycle at (514, -641), 0.9 m between a van and a tram's third section at (769, 161).
- **Long queues at twice the usual traffic:** the longest stand 479 s at (434, -608), 457 s at (900, 200) behind the 1.2 m street, 380 s at (511, -582). None is locked, they move in turns.
- **Simulation step in the widest view:** 8.5 ms, limit 8 (8.9 at the start of the round, same PC and day).
- **Trams that share a lane with oncoming cars** near (-3425, 3229) and (-3461, 3200): the track lies in the lane of the cars that come the other way, contacts of up to 4 s.
- **Trains of both directions on one drawn track** at (1056, 496), south of the main station: standing and passing trains overlap (50 contacts, 318 s in 480 s). The metro likewise at (678, 847)
  and (900, 500), under ground, seen in the x-ray view only.
- **Cars and people on foot at (900, 500)**, twice the usual traffic, 17 h: 148 short contacts in 480 s, about a quarter of a second each, up to 1.2 m deep. The last eight long runs found no lock-up left open; longest
  stand 418 s at (-1060, 60).

- **Vehicles that cut into walls, parapets and the sides of ramps:** 370 pieces of 0.7 m left of 4,640, in 66 places (166 before). (The 6,710 first written here also counted walls that are not drawn, at
  tunnel mouths, and those in the edge beyond the area.) Deeper than half a metre: 210 (car, lorry, bus and tram counted apart). `walls-pilot.test.ts` fails when it gets more; `bodycheck.ts` lists all. By cause:
  - **A road over another is drawn too low** ("wall under a road", 182 pieces): what passes below meets the head of the wall that carries the upper road. Trams (1257, 171), (-529, 1609), (-940, 692); cars and lorries
    (1154, -647), (1099, -2116), (2666, -2063), (-536, 1324), (1134, -1159); buses (-2066, 2127), (2607, -1760). The heights of both roads would have to be settled together.
  - **No room between two roads** (retaining walls, 82): a wall that would have to step back more than 2.6 m stays, 132 m in all. Buses (-75, -597), (117, -627), (223, -635); cars (-1643, 1621). At a deck's end and beside a
    tunnel mouth's cutting the walls stay where they are too: moved, the street beside them sagged.
  - **Parapets at tight bends of bridges** (85): buses (1094, 196), (1151, -1325), (1165, -1327), a tram (1096, -2654); lorries by 0.2 to 0.9 m at the ends of ten decks, e.g. (-1620, 1751), (1156, -1273), (1199, -38).
  - **Garden walls** (21): mostly one lane, (-1453, -183), 0.2 m.
- **Wall tops and bumps:** the walls that stepped back left the ground tests within their limits (`test_data_finish.py`, `test_data_ground.py`).

## What stands beside the lanes (`web/tests/e2e/tools/bodycheck.ts`, `uv run pp.py furniture`)

- **Trunks:** 11 of 58,856 still in the way of a body (316 before), worst (-1796, -742), (-1803, -734), (-1383, 2478), (-1668, 1494). Four mapped trees had no free place within 6 m and are left out: (1220, -479),
  (1003, -2647), (1011, -2649), (1019, -2651). 10 crowns still hang low over a lane.
- **Lamps:** 21 of 14,565, worst (357, 593), (193, 1552), (2862, 1323), (-919, 60), (1658, -2472). **Stop post:** (-512, 1228), 0.1 m, lorries only.
- **No free place found:** 37 of 4,132 mapped benches, 116 of 1,391 bins, 251 of 2,390 lamps.
- **Bollards** are not drawn at all.

## Staircases (`uv run pp.py staircases --area pilot`)

- 928 of 1,820 mapped staircases have real steps. Not built: 101 that would lie under the ground we draw (the longest: (392, 2721), (-2028, 3058), (2971, -431), (2237, -254)), 324 where our terrain is level (the height data does not show the drop, e.g. (1166, -319), (-795, 707), (1198, -321), (1332, -1353)), 202 in tunnels, 125 inside a
  house, 59 escalators, 29 indoor, 25 on bridges, 11 too short, 16 too steep. At 18 built ones the slope covers a side by more than 0.6 m.
- 541 footways steeper than 35 % have no steps in OSM, e.g. (-2401, -484), (-1903, -757), (-1896, -719), (858, 873). Without a source they stay slopes: a steep path is not proof of steps.
- 673 step numbers and nearly all widths are our estimates (mapped: 255 numbers).

## People

- **Old Town Square right after the start** stutters for some seconds: slowest frames 73 ms against 45 before the fix-up round (three runs: 119, 105, 73); evenly fast afterwards.

- **Crowds at a pinch:** at the Kampa end of Charles Bridge (-930, 60) and the crossing by the Old Town Bridge Tower (-490, 150) people still touch now and then (under 1 % of the time).
- **Pieces of the walking network that touch no other** (gated courts, the edge of the area): 822, with 230 km. Nobody is sent from one to another any more; whoever is in one stays there. `islands.ts` lists them.

## Stops, shelters and metro entrances without room

`uv run pp.py stops --area pilot` lists them with what is in the way.

- **Posts (3 of 349):** Jiráskovo náměstí (-571, 1299), Laurová (-1525, 2910), Zborovská (-1002, 1676). People still wait there.
- **Shelters (10 of 175):** Jana Masaryka (1394, 1556), Na Knížecí (-1017, 2225), Ve Smečkách (348, 1132), Laurová (-1694, 2932) and (-1658, 2932), Brusnice (-2112, -608) and (-2133, -605), Malostranská (-795, -363),
  Újezd (-1176, 794), Botanická zahrada (-175, 1804).
- **Metro stairs (3 of 115 entrances):** Jiřího z Poděbrad E4 (2882, 1075) and E5 (2881, 1065), Národní třída E2 (-74, 895).

## Follow camera

- Somebody in an arcade or a passage under a house is hidden: the camera then looks from above, on the roof.

## Film shoots (`docs/film-shoots.md`)

- **Trams on 17. listopadu** (Bourne) go another way for the whole shoot (4 hours of the clock): the set stands on the rails. Hradčanská
  touches a siding (15 m). The road race and the chase close their rails for the whole shoot.
- **Charles Bridge** is closed over its whole width while they film there (since 2026-12-28): who wants to cross waits or takes another bridge.
- **Hradčanská:** the real set was on the platform, 43 m down. One sees only the crew.
- **Not built:** Háje, St Gabriel, Koh-i-noor and the Žižkov tunnel (nothing published on what was filmed there, or under ground).
- **Protests of 1,500 people** cost 27 ms a frame on the weak graphics chip (40 → 67).
- **People at the markets:** two thirds from abroad in the centre is an estimate from hotel guests (81 % foreign in 2025) and passers-by in Celetná; nobody has published a count for a market.

## From the six fixes of 2026-12-28 (round 2)

- **Thin far lines still flicker on the graphics inside a processor** (UHD 630 and the like). What was tried: joining pictures over time (calm, but trails beside towers and stripes in the sky
  when the light changes: the user prefers the flicker), two looks per pixel (+6 to +9 ms a picture), fading small landmark pieces earlier (1 to 9 % calmer, not worth the lost detail). The
  worst places are floodlit landmarks at 300 m and more (National Museum, St Nicholas) and bare trees in winter. `render/steady.ts` is still there, switched off (`?fx=%2Bsteady`); it can go.
- **People beside bridges:** 219 of 40,596 places on 51 walkways still have nothing drawn under them (4,320 before), 52 of them in the middle of the way. Where: (2648, -1771), (-2010, -420), (938, 367),
  (415, -861); no deck is drawn at all at (410, -859), (1043, -2772), (-2014, -419), (2402, -1229), (-337, -689), (-336, -691).
- **Seven traffic lights stand in a house** (`lights-pilot.test.ts`): for cars (1568, 36), (-515, 1334); for trams (-485, 170); for people (-160, 1281), (-1178, -121), (-270, -1316), (-1200, 344).
- **Streets whose own line runs through a house without an opening**, so cars drive through its wall: (1540, -1342), (-2765, 1732), (458, 349), (-1061, 288), (-1124, -44), (-1217, 457), (-324, 105),
  (490, 1509), (712, 1460), (-2126, -231), (1620, -728), (517, -195), (-1356, 1513). Each needs a look at what is really there: a passage, or a line drawn beside its street.
- **Buses and trams cut houses** at about 40 places, because their line comes from the timetable's own shape: the embankment (-455 to -205, 1300), (-1234, 2114), (1214, -1300), (-1450 to -1590, 20).

## From making room for the city (round 2, 2026-12-28)

- **The first visit was larger than written before:** 13.4 MB with the files the workers fetch, not 10.2 (only the page's own requests had been counted). Now 9.4 MB until the city is usable, 11.1 MB
  half a minute later with the surroundings (`web/tests/e2e/tools/visit.mjs`, which counts where the files are given out).
- **Growing holds the simulation up** for 130 to 240 ms, once per growth, on the simulation's own thread (the picture runs on). Most of it is taking over the changes.
- **After a jump far away** the streets there come alive about 8 s later: the houses are there at once, cars and people not.
- **Numbers over the whole city** (streets closed in a flood) count the part of the city the simulation holds.
- **Property tax coefficients** in `districts_econ.E1.yaml` (1.5 and 2.0) may be out of date; the ordinance could not be read by the research, so Praha 9 and 10 have none.

## From ring 1, part A: the east (2026-12-29)

- **A road over another drawn too low** ("wall under a road"): looked at again. The ten listed places are not crossings but heads of bridges, where a deck ends and the wall below carries the street that goes on. The rule for
  crossings (`pack/overpass.py`) does not reach them, and a general one was not found: both streets' heights would have to be settled together with the wall between them.
- **Buses of one line graze the outer railing** of the ramp at Most Barikádníků, (1770 to 1860, -3120), up to 1.4 m: their line comes from the timetable's own shape. Cars and lorries keep clear there.
- **One stop post stands in a car's turn** by 0.2 m: Nemocnice Bulovka - onkologie, (2974, -3273). The pack knows lanes and lines, not the turns the game draws.
- **An eighth traffic light in a house:** for people at (2788, 2265).
- **Pavements that run into a wall** (`midfree.ts`): 232 of 53,314 walkways, the longest beside V Holešovičkách and Povltavská, (2519, -2156), (2574, -2899), (3350, -1950). People keep to the free part.
- **Trams and metro trains of both directions on one drawn track** also at (3807, -1820), (2174, -569), (4972, -2039): under ground, seen in the x-ray view only.
- **Bicycles at Jiřího z Poděbrad** (1863, 1167) wait in one knot for up to a minute.
- **No gravestones:** Olšany and the other large cemeteries have their paths and (estimated) trees, but stand without graves.
- **Census:** one small census district (342068) has no row in the published table and counts no residents.
- **Not confirmed by a second source:** some addresses of notable houses, two legal graffiti walls (placed roughly), how many visitors the stadiums draw on a match day (estimates, marked as such). No published ringing times
  for the bells of Libeň and Vršovice were found, so these churches do not ring yet.
