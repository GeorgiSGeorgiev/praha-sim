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

- **Vehicles that cut into walls, bridge parapets and the sides of ramps** (measured for the first time on 2026-12-28, older than that): 6,710 of 167,841 pieces of 0.7 m, in about 150 places
  for cars (deeper than half a metre), 47 for buses and 31 for trams. Worst: (1228, -518), (1149, 101), (1154, -649), (-1635, 1691), (-2491, 1252), (-2279, -318), (1110, -505), (269, -435); buses
  (669, 2316), (1067, -2686), (-89, -595), (1056, 265), (-868, 1341); trams (1151, -1325), (1133, -2564), (1113, 2160). Causes: decks drawn narrower than the lanes on them, and garden walls mapped
  closer to small streets than our two lanes. `bodycheck.ts` lists all.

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
