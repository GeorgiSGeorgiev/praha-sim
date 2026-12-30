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

## From ring 1, parts B and C: south, west and north (2026-12-29)

- **Trojský most, north end:** a step of 4.6 m in the tram track and the street at (1030, -2911). The terrain survey (DMR 5G, 2009 to 2013) shows the open building pit of the Blanka tunnel there, at 182 m; the city model has the
  bridge's end at 190.8 m. How high the junction was filled up afterwards is in none of our sources, so nothing was made up. A newer survey, or a measured height of the junction, solves it (`data/curated/dem_patches.yaml`).
- **Deck ends off the ground going on** by over 0.5 m: 59 of 685 (8.6 %), next after Troja (1083, -2167) 4.5 m and (1023, 3329) 3.6 m.
- **Crucial sights still without a model of their own:** Baba estate, O2 universum, Strašnice Crematorium, the arch of Trojský most, zoo (Indonesian Jungle, Valley of the Elephants), Fata Morgana. They stand with their real outline and
  height. Photos would help most here.
- **The 25 new models of the south, west and north:** nearly all heights of eaves, widths of bays and colours are estimates, as marked. Not drawn: the angel on Zlatý Anděl, the star of Hotel International, the garden staircase of Troja
  Château, the waves in the front of Břevnov. The second ČSOB building stands on other ground and follows the city's own rules.
- **Zoo:** the animals, enclosures, visitors, keepers and the chairlift are in since 2026-12-29 (`docs/schemas.md` "zoo.json"); what is open stands under "Prague Zoo (2026-12-30)" below.
- **Bodies in walls** on 76 km²: houses 1,576, garden walls 11, retaining walls 65, parapets 119, walls under a road 224 (part A on 40 km²: 1,138, 5, 47, 122, 146). Largest new places: (-2860, 39), (658, 2714), (-1081, 2797).
- **People in the air** beside bridges: 313 of 78,717 places on 88 walkways, longest (-2010, -420), (4368, 227), (-873, 4224).
- **Twelve traffic lights in houses** (8 before), among them (-790, 3790), (-181, 2876), (-784, 3779), (-502, 4512).
- **Stops close to a passing body:** post Klamovka (-2979, 1771), shelter (-1881, -1550), stairs Hradčanská E5 (-1234, -1102).
- **Agents that go under ground away from a mouth:** the metro at the south end of Nusle Bridge (from its tunnel straight into the bridge), a car park at (3235, 2147), trains at (4240, -1864).
- **Raw data for the build:** 2.8 GB (rule: under 3). Ring 2 will not fit without fetching district by district.
- **First visit:** 9.8 MB of 10 until the city can be used. The next to cut: landmarks (583 kB), homes (345), crossings (251), content (215).
- **Frame time in the old area:** mean 35.4 ms before the ring, 36.8 and 37.1 with it (limit +1; UHD 630, Medium, 1080p, 25 views). What is left is middle detail (LOD 1) of districts that were empty land before: 2.2 ms against 0.6. Every
  further ring adds hardly anything in the middle (beyond 4 km at most 1 to 2 ms), since middle detail ends at 2.6 km. Tried without gain: drawing near to far, LOD 1 in 4 pieces instead of 9.
- **CI, job `layers`:** 35 minutes on the first run with the ring (rule: 30), 15 of them in the terrain stage, which takes 18 s without its downloads; the raw data is cached since. If a run that builds again is still over 30,
  stages 04 and 05 go into a job of their own.
- **Not run on the south, west and north:** `crowdfuzz.ts` (crowds pushing through); `longrun.ts` and `pedwatch.ts` ran at 8 new places each.
- **Houses in other colours:** where the register has no building year, the period is estimated from the shares of the district. Vinohrady, Žižkov, Nusle and Karlín have better sourced shares now, so single houses near them got another
  period and wall colour (seen at I. P. Pavlova and Anděl).
- **Not confirmed by a second source:** state of the Šlechta restaurant's repair, coefficients and rents for Praha 6 and Troja, street art in the west and north (none taken in), ringing times of all new churches (they do not ring).
- **Steps on the lanes** (`dropcheck.ts`): 110 places on 5,046 km of lanes (113 on 3,349 km with part A). Largest: (1112, -2650) 6.3 m and (1200, 144) 5.9 m, both there before; new: (-6504, -558) 3.6 m, (-1498, -5389) 3.2 m.
- **Pieces of the walking network that touch no other:** 2,011 with 334 km (822 with 230 km before the ring), most of them at the new edge of the area. **Walkways with a wall on their middle:** 384 of 80,694 (232 of 53,314).
- **Tunnel mouths:** of 71, one shows a fault inside the ring: at (1285, 3640), the tram tunnel at Pankrác, the paving climbs 0.6 m in front of the mouth and hides part of it (trams and buses run through). At (-2795, -149) an embankment cuts into a corner of one opening.
  Three mouths lie outside the area, on the plain land without detail: (-3184, 5816), (-3311, 5906), (6610, 1954). They come right with ring 2.

## Technical structures and the wastewater plant (2026-12-29)

- **Uncertain on purpose:** about 7,300 buildings without a recorded use have too few signs either way. They keep the look they had and the panel says "use uncertain". List by how much one sees of them: `pp use --report DIR` (`uncertain.csv`); corrections go in `data/curated/building_use.yaml`.
- **Technical structures missed:** with their use hidden the rules find only 6 to 9 of 100 again, and 8 of the 9 seen by eye among 200 stay uncertain. That is the price of taking no home for a tank.
- **Two low annexes of the 200** ((-6057, -1), (1402, -3760)) looked like part of a home by eye and are drawn as garages.
- **Halls** have gates and a high strip of windows, but no roof lights or vents of their own yet.
- **Outside the built area, so not checked:** Malešice incinerator and heating plant, Kačerov metro depot, Michle gasworks. The rules apply there as soon as a ring reaches them.
- **Wastewater plant:** what the four grey tanks, the white silo with the red band, the middle buildings and the long hall are for stands in no source found; the panel says so. The old line is shut for rebuilding since October 2026, yet drawn as in the aerial photo (turning bridges, water in 11 of 19 basins). The bridges turn faster than real ones, the drained basins have shallow floors. Its models cost 0.5 ms of frame time on average over six views of the plant (35.7 against 35.2 without them; again 38.9 against 38.4), at most 1.4 (medium, UHD 630, 1080p, four runs with and four without, the PC not quite quiet).

## Gardens and plots (2026-12-29)

- **Steep plots:** no terraces or retaining walls are generated. What stands there comes from the technical map (13,751 steps and the walls); other steep gardens are plain slopes with the things set on the ground.
- **Generated fences:** 30 % of the length (401 of 1,338 km). Their kind (mesh, planks, bars, hedge) follows the type of house, not the real fence: the technical map has the line but seldom the look.
- **Residents** mow, sit, play and hang out washing by hour and weather, up to 90 in view, the nearest first. Not made: coming home through the gate, watering, the sound of a mower.
- **House heights that do not fit the floors:** 3,037 houses with a ridge above 7 m a floor + 4 m, and 661 with one below 2.2 m a floor. The panel says "to the ridge" since; which of the two sources is wrong is open for each.
- **Garden steps lie flat:** the 13,744 mapped flights are drawn as a grey surface with lines, not as steps that rise. On a level terrace they look like a stain, for example at the Petschek Villa, (-1136, -1412).
- **54 of 34,626 properties** (0.16 %) have a closed fence without a way in; the test allows 0.5 %.
- **Exact spot of the photo of Juliska** (planked fence, chestnut, white garage) not found; the comparison uses Na Pískách, a similar street there.
- **Outside the built area:** Spořilov and Stodůlky; checked at Břevnov and Střešovičky instead.

## Seven problems of the user, and bus lanes and stops (2026-12-29)

Whole map; "before" is the build of ring 1.
- **Streets and tracks:** 258 bumps over 30 cm (432 before) and 70 places where two streets meet at different heights (71). The worst joints lie on steep slopes and at tunnel mouths: (-1636, 592) 11.6 m, (-1457, 557) 9.0 m, (-1730, 611) 7.9 m, (-1323, 539) 6.9 m, (-2882, 29) 6.7 m, (1208, 149) 6.4 m.
- **Footpaths** are measured for the first time: 2,964 bumps over 30 cm, 13 joints, 118 path ends off their street. Most lie in steep parks and at walls; the worst is (-1852, -767).
- **Buses over the edge of the road:** 1.0 % of their way (15.9 % before), at 655 places. Worst: (-860, 4006), (-782, 4142), (-861, 3471), (451, -498), (-864, 3940). Not looked at one by one.
- **The triangle at (-1301, -2283):** 8 jams instead of 29 in the same test; 10 streets driven again instead of 20.
- **Lines of buses away from any road:** `buses_away_from_any_road` in the pack report lists them; the longest stretch is 684 m at (-4802, 4176). Not looked into.
- **A slope over a tunnel mouth** at (-1657, 1818) stands 2.3 m over the mouth's street level: a park with a path, no street; allowed in the test.
- **The new tram and bus bridge** round (-849, 4177) to (-878, 4216): its tracks are there twice at two levels, and the ground stands up to 3.6 m off the deck's end. Why they are doubled is not found.
- **One bus shelter of 532** stands askew: (3898, -482), 68 degrees. Two stop posts are 24 and 31 degrees off: (2166, -2534), (1391, 2551).

## Prague Zoo (2026-12-30)

116 enclosures with 797 animals of 138 species (149 with those that live only in pavilions); `pp zoo --build` finds no problem, `web/tests/unit/zoo*` hold the rules.
- **Nearly all barriers are estimates:** kinds and heights are read from photos or chosen to suit the animal; the panel says so. Numbers of animals are estimates too, except where the zoo names them.
- **Two crowds:** the city's pedestrians come to the zoo as to any sight; its own visitors appear and dissolve softly at the four entrances. Nobody walks from the bus stop or the car park through to an enclosure.
- **Trees keep their mapped place:** at a few enclosures (moose, parrots, polar bears north) a trunk stands right before a place where one looks in.
- **Below a retaining wall:** some places to look in lie on a lower path, with the wall and the glass above it (gorillas of Centrum Méfou). Not counted.
- **Reeds** grow along the concrete pools of the polar bears, as along any pond (`render/worker/shore.ts` knows no zoo).
- **Houses of the zoo** that are not drawn by it have the city's facades, some of them in blue or grey panels; not compared with photos one by one.
- **Insides** of the pavilions are not modelled; the card of a pavilion lists what lives there.
- **Sounds:** no free recordings of the animals yet.
- **Waterfalls:** the elephants' western yard and the sea lions have one; height and place are estimates. The elephants' eastern yard has none, as the map shows no water there.
- **Frame time** (medium, UHD 630, summer, zoo views; before = without zoo, new trees and gardens): whole zoo 31 to 45 ms, lower part 37 to 48, Gobi 41 to 63, elephants 31 to 54, sea lions 33 to 63, savanna 42 to 61. Trees take 3 to 20 ms of it (most at the sea lions), the zoo's fences and rocks 1.6, its animals and nets nothing that can be measured.
- **Arktida** is a building site until its opening (expected July 2028, not certain); the shoebill's place is closed until May 2027. Both need a look at the zoo's website then.

## Parks, trees and waters (2026-12-30)

- **Tree cover** (`pp trees`): the surface model has trees over 38.3 % of the ground without houses, the simulation draws 34.3 % (6.4 % before) and stands where the real ones stand for 81 %. 49 of 7,585 squares of 1 ha still differ by more than 20 points (5,174 before). Forest .94 real, .85 drawn; parks .49 and .45; residential .43 and .30. Crowns are drawn a little smaller than measured, and trees in houses, doors and lanes are left out.
- **The largest "missing" squares** ((1141, 491), (1127, 392), (1055, 603)) lie along the main station, where roofs stand over the tracks that the building data lacks: by its position a fault of the comparison, not checked on the photo.
- **Kinds of trees:** from the city's survey, OSM, the memorial list and the park's sign; every other tree gets one by the sources' mix for its park, its height and its shape. Weeping willows by the ponds have no open position.
- **Estimates:** which bridge of Stromovka has the bent handrails (all three wooden ones over water have them), depths of the ponds, months of the water plants, the height of the Šlechta restaurant.
- **Divoká Šárka** lies outside the built area; its trees and sights are researched (`data/curated/parks/divoka-sarka.yaml`) for the ring that reaches it.
- **Not made:** people who read or feed the birds, roots above the ground, the small bumps of a meadow finer than the 5 m height data.
- **People at play** are drawn near the camera only and do not walk home; where a group stands is an estimate.
- **Frame time** (medium, UHD 630, winter, 25 views): mean 43 ms against 38 before the parks. Close to the houses, with the eye among bare crowns, 9 to 17 ms more (parizska-near 62 against 45): the layers of twig pictures, which the shader pays for whether it draws them or not. Fewer would show.
- **Streets full of trees and gardens** (2026-12-30, medium, UHD 630, winter, `--novsync`): Juliska street 26 ms before parks and gardens, 47 now (50 at worst); Petschek garden 30, 43; low flight 26, 35; zoo sea lions 31, 60. In the street, hiding all trees saves 11 to 12 ms, all gardens about 5, all ground 4 (9 at the sea lions). No single cause is left: the far cards take 2.5, the soft edges of the ground 1, its near detail under 1. Trees behind the camera are no longer drawn (-2 to -4). Next to try: far cards in smaller squares and only those in the picture; fewer corners for bare trees near by.
- [ ] **CI job `data` took 35 minutes** (limit 30): stage 14_pack alone 32. It runs only when the pipeline or its data change; to be split or sped up before the next ring.
- **First visit:** 9.9 MB until the city can be used, limit 10 (`visit.mjs`). The next addition has to come after the first picture (`core/usable.ts`).
- **Footbridge at the zoo's sea lions** (-732, -3160): mapped as a wooden bridge, but what it crosses is not in the data, so it lies over a paved path.
- **Trees that changed while the camera turned:** solved 2026-12-30. Every tree has its own level (`render/trees/tree-levels.ts`), up and down lie 20 to 28 % apart, a finer model is kept 2.5 s, one change ends before the next, and the lighter models are the full one with fewer, larger sprays. Tests: `tree-levels.test.ts`, `view.spec.ts`.
- **Speed of the new trees** (2026-12-30, medium, 1920 x 1080, ms a picture, four hard views: street, villa, low flight, sea lions; first of two readings, summer): UHD 630 42.5 / 39.3 / 30.0 / 59.9 before, 40.9 / 38.9 / 28.4 / 49.6 now; RTX 2070 Max-Q 8.9 / 8.4 / 7.9 / 16.2 before, 7.6 / 7.1 / 6.6 / 16.3 now. Windows gives Edge the UHD 630 unless its graphics settings say otherwise; the app's settings now tell so.
- **Coarser picture while it is slow** (`render/auto-res.ts`, a switch in the settings): 100, 90, 80 % each way. At 80 % the four views take 32 / 28 / 22 / 43 ms on the UHD 630. The 60 pictures a second asked for are reached there in none of them, on the RTX 2070 in all four on average.
- [ ] **Of the user's list for parks not done:** skipping what stands hidden behind a wood or a house, leaving out things of 1 to 2 pixels, a simple shape for whole distant woods, distances of haze, the view straight down, the table of ten views with videos.
- [ ] **Not yet by the same rules** as the trees: garden shrubs (soft by distance, so a standing camera can keep one half way; their shadow changes form at a hard 102 m), grass and reeds (soft by distance), people, animals and vehicles (own soft changes, not checked for going to and fro).
- [ ] **A ride in a tram that did not start:** once a test pressed the button and the view stood still. 22 more rides, 9 of them slowed down six times, did not show it again. Weak point: `ui/ride.ts` `getOn` picks the vehicle before the stops' names are loaded and does not look again; one about to end its line can be picked.
