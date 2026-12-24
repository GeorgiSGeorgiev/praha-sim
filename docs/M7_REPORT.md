# M7 (weather, seasons, river, air, sound): report

2026-12-24. Plan: `docs/m7-plan.md`; list with every number: `docs/m7-todo.md`. Targets not reached are marked **miss**.
Coordinates are scene metres (x, z) and can be typed into the search field.

## Your points before M7

| Point | Place | Cause | Now | Check that stays |
|---|---|---|---|---|
| Turrets of the Týn Church in the air | 108, -23 | The ring stood at a fixed radius while the spire narrows | Each turret sits on the spire. Loose parts in all 90 landmarks: 11 → 0 (8 Týn, 2 Jan Hus Memorial, 1 Vítkov) | `landmark-floating.test.ts` |
| Two facades clip at the National Theatre | -548, 741 | The fine front stood on a straight line while the real wall steps out by up to 2.4 m, so the plain wall came through | 75 of 1002 fronts had it, 2 are left (below) | `test_data_landmarks.py` |
| Doubled and tripled traffic lights | 406, -861 | One light was made for both ends of each piece of a crossing | Doubled 279 → 0; lights 3140 → 2756 | `lights-pilot.test.ts` |
| Traffic light under the bridge, in the water | 411, -845 | Tram and pedestrian lights were always put on the ground, also for a street on a bridge | In water 5 → 0 | the same |
| Bumpy road at Čechův most | -315, -722 | Each street and track had its own height profile | Bumpy places 1455 → 736 in the whole area, steps between lines 1306 → 26 | `test_data_ground.py` |

## All buildings whose facades or towers changed in the clipping fix

Found by comparing all 90 landmark models before and after. In each, the better facades of the last fix round were kept and moved
out to the real wall; nothing was replaced by a plain one. The see-through check over all landmarks finds 0 holes.

**Changed most, please look at these first**

| Building | x, z |
|---|---|
| National Theatre | -548, 741 |
| Church of Our Lady before Týn (turrets and west front) | 108, -23 |
| Archbishop's Palace (stood 8 to 10 m out in the square) | -1710, -309 |
| Rudolfinum | -408, -271 |
| Straka Academy | -660, -503 |
| Main Post Office | 488, 502 |
| Prague State Opera | 842, 782 |
| Vinohrady Theatre | 1137, 1241 |
| National House in Vinohrady | 1221, 1319 |
| Loreta | -2104, -198 |
| Estates Theatre | 175, 171 |
| St Catherine (Nové Město) | 296, 1544 |

**Smaller changes**

| Building | x, z | Building | x, z |
|---|---|---|---|
| Schwarzenberg Palace (stood in the street) | -1748, -170 | Czernin Palace (stood in the street) | -2241, -140 |
| St Vitus Cathedral | -1478, -374 | St Nicholas, Lesser Town | -1288, -54 |
| St Nicholas, Old Town | -93, -44 | Municipal House | 467, -22 |
| Ramp of the National Museum | 665, 921 | St James the Greater | 280, -93 |
| St Henry and St Kunhuta | 670, 291 | St Peter at Poříčí | 936, -414 |
| Karlov church | 520, 2091 | Emmaus Monastery | -276, 1725 |
| St Gall | 84, 207 | Our Lady Victorious | -1268, 201 |
| Strahov basilica | -2283, 111 | Our Lady beneath the Chain | -1053, 102 |
| Sts Cyril and Methodius, Karlín | 1922, -424 | St John of Nepomuk on the Rock | -188, 1693 |
| Trade Fair Palace | 796, -1532 | Czech National Bank | 526, 97 |
| Jan Hus Memorial (loose parts) | -4, -24 | National Monument on Vítkov (loose part) | 2075, -115 |

**Not solved:** the real wall still comes out in front of the fine one at St Nicholas in the Lesser Town, by 1.0 m at -1253, -65, and at St Gall, by 1.5 m at 67, 202.
The west gable of the New Town Hall (8, 1040) and the west front of St Nicholas in the Lesser Town reach about 4 m into the ground; raised, their backs showed over the wall.

## What is new: where to look

Set date, time and weather in the bar at the top.

| What | Where | When |
|---|---|---|
| Christmas market with the big tree | -16, 11 | 28 November to 6 January, evening |
| Christmas market, náměstí Míru | 1088, 1335 | 20 November to 24 December |
| Carp sellers | 551, -134 | 20 to 23 December, by day |
| New Year's Eve crowd | -16, 11 | 31 December, from 18:00 |
| Saturday farmers' market, Náplavka | -509, 1878 | Saturday 8 to 14, February to 19 December |
| Beer festival on the Náplavka | -509, 1878 | Friday and Saturday nearest 19 June |
| Wine harvest, Grébovka | 1891, 2067 | weekend nearest 18 September |
| Beer garden, Riegrovy sady | 1294, 814 | April to September, 13 to 22 |
| Leaves turning tree by tree | Petrín, parks | October, let the days run |
| Snow, storm, fog | anywhere; trees in the wind at Karlovo náměstí | weather control; people and cars react, crowns bend and rock |
| Gulls, swans and ducks | weir -733, 314 (gulls), -501, 1947 (swans, ducks) | winter by day |
| Rooks flying to roost | above Petrín | winter, at dusk |
| Air ambulance | -460, 1700 | button in the Sound panel, or about every third day |
| Railway signals | 1184, 302 | always; one ahead of a train turns green |
| School classes | pavements of the centre | weekday 8:30 to 13:00 in term time |
| Air and noise lens | lens menu | worse in winter and near main roads |
| Sound | after the first click; key M mutes | bells, trams, weir, crowds, birds, sirens, buskers |
| Ride along | "Get on the nearest tram or bus" in the Sound panel | next stop spoken and written |

## Finish test

- **Weather and season change behaviour: passed.** The same afternoon in different weather, measured by a test:

| | People out | Cars, mean speed | People on their way to a tram or bus stop |
|---|---|---|---|
| Fine | 1452 | 29 km/h | 1 % |
| Storm | 1002 | 27 km/h | 16 % |
| Snow | 1077 | 22 km/h | 17 % |
| Heat (parks 0.2 → 11 %) | 1227 | 29 km/h | 5 % |

- **No sound without its source: passed.** Every sound belongs to a thing in the city and is placed there; a test holds that.

## Speed (Intel UHD 630, Medium, 1080p)

Rain costs 1.8 ms a frame, snow 2.3, fog 1.7, storm 1.2; boats, birds and lenses together 0.7. **Miss:** 36 to 43 ms a frame at the two heaviest
views (60 fps needs 16.7). On the RTX 2070: 13.3 ms, the limit of the display. The work of playing sound was not measured on its own.

## Misses

- **Look score 2.86 of 5** (target 4, 2.89 before M7), 12 of 19 views below 3. Lowest: Wenceslas Square 2.17. Most is lost on ground floors, the same window grid on
  every house, and grey blocks at Wenceslas Square, Národní and Anděl. M7 did not work on facades.
- **Nobody has listened to the sounds.** They are all synthesised; tests only show when, where and how loud they play. Please judge them.
- Without a Czech voice in the browser the stops are written, not spoken.
- Noon and evening bells and most strike notes are estimates; the two churches of St Nicholas stay silent.
- In heat people go to parks only, not to river banks and pools; misting stations are not drawn.
- Ten festivals without a fixed place are left out (Pride and majáles parades, Signal, Navalis, United Islands, Tylovo, Žižkov masopust, Mikuláš, Three Kings, lamplighter).
- Two parks are 2 to 6 dB too quiet in the noise lens.
- No police flights (no source). Planes pass 6 to 7 km away, as in reality, so they are small.
- Bus lanes and tow trucks (B14), flood pumping, fixed flood walls and shelters (B15): the free data does not carry them.
- From the older list, not worked on: vehicles fading in view (4 in 24 agent-minutes), 9 of 41 tunnel mouths with a piece of ground at a corner, 209 footpaths with a
  jump over 1 m, upper parts of St Peter at Poříčí and the Hanavský Pavilion, building era (67.4 %), traffic volumes (70.8 %), long source files.
- Deck ends over 0.5 m off their road: 37, worst 1.5 m. Ten walls at deck ends are 1.5 to 2.5 m low (1377, -1240; -756, 2335).
- Only Charles Bridge has drawn piers.

## Estimates to know about

How weather changes people and traffic, looks and number of stalls, share of couriers (a tenth of cyclists), school classes (at most two in view),
drinking drivers (0.3 % of night trips), when signals turn green, bird numbers, boat timetables, rhythm of the air ambulance.
