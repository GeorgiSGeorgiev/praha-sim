# Fix-up round for M9 round 1: report (2026-12-28)

The nine points of the task and what the user added on the way. Coordinates are scene metres (x, z); type them into the search field of the game. What is left stands, with its
number, in `docs/m9-todo.md`.

## In short

- **Fixed:** closed film sets, police stops only with police, the film camera, everything people hold, readable film scenes, trees and lamps out of the lanes, benches, bins and picnics in use, real stairs,
  sky and lightning, a full Charles Bridge, lives on the personal cards.
- **Not fixed:** vehicles still cut into walls and bridge parapets in some 150 places (found only now, older than this round); 11 trees and 21 lamps still stand in a vehicle's way; 425 mapped staircases do not fit
  our terrain and stay strips of paving.

## Are staircases marked in OpenStreetMap? Yes

`highway=steps`, very well in Prague. In our area:

| | |
|---|---|
| Mapped ways | 1,640 (20.6 km); 1,820 pieces after they are cut at crossings |
| … with the number of steps | 982 ways |
| … with a handrail told (yes or no) | 1,135 |
| … with the direction (up or down) | 1,490 |
| … with a width | 109 |
| Drawn as real steps before | 0 (ribbons on a slope; Kampa's stairs were a model) |
| Drawn as real steps now | 928, with 19,261 steps on 12.4 km |
| Not drawn | in tunnels 202, level in our terrain 324, under our terrain 101, inside a house 125, escalators 59, indoor 29, on bridges 25, too short 11, too steep 16 |

By name: Staré zámecké schody 228 steps, Zámecké schody 209, Nuselské schody 181, Malé Albertovské schody 145, Velké Albertovské schody 149, Radnické schody 71 and 28, Šalounovy schody 35, Schody k
sokolovně 48. A step is 15.5 cm high in the middle (11.9 – 19.3). Where the number is not mapped, it follows from the height: an estimate.

"Under our terrain": the map leads the stairs through ground our height data does not show open. They were first built, and lay in the hill; the bridge and wall checks found it before the push. They stay strips of paving.

541 more footways are steeper than 35 % without steps in the map. We found no source for them and left them as slopes.

## Point by point

| | Wrong | Why | Now, measured | Where to look |
|---|---|---|---|---|
| 1 Film sets | On average 37 strangers, 22 cars and 0.6 trams were inside the 24 sets together | Only roads were shut, and only near the actors | Every street, walk, stair and passage is shut by barriers and guards: 0 cars, 0 trams, 0.1 people | any scene in the menu "Film shoots" |
| 2 Police | A lorry was held "by the police" with no police there | The stop began before the patrol came, and did not end if it never came | Police stand beside every stopped vehicle 99.5 % of the time (0 % before); worst queue 35 (61), longest wait 144 s (419 s) | |
| 3 Film camera | It broke when the picture was dragged; no way back; legs stretched on stairs | The camera had no state of its own; the leg reached for the step at any length | Holds in all 22 sets tried, a button leads back; stretched legs 133 of 137,420 frames → 0 | |
| 4 Bourne | The case floated beside the hand; signs hung in the air | Things were placed beside the body, signs before the wall line of the map | The fist closes on the handle, 1 mm; signs moved to the real wall, by up to 2 m | Bourne, Kampa Park |
| 5 xXx | Binoculars before the face, held by nobody | The same | All held things up to 1 mm from the fist (447 mm before) | xXx, Charles Bridge |
| 6 Scenes | One could not tell what happens | Blows without a victim, doors that did not open, clothes that changed by themselves | 21 scenes looked at, five rebuilt: Ballerina's crash, Liechtenstein Palace, Danube House, Panská 7, Kampa Park. A test: who is struck plays a part | |
| 7 Trees | 316 of 58,859 trunks stood in the way of a car, lorry, bus or tram | Trees and lanes never knew of each other | **11**; 626 moved by 1.1 m (most 6 m), 4 left out for want of room; low crowns over lanes 1,535 → 10 | (140, -612), (477, -569) |
| 8 Benches | None drawn, nobody sat | Not read from the map | 4,095 mapped benches, 1,275 bins, 2,139 lamps; our own, marked as such: 794 benches, 244 bins, about 12,400 lamps. People sit, get up and go on; two never share a place | Old Town Square (6, -14) |
| 9 Stairs | see above | | | (-1000, -510), (-1780, -134), (400, 1998) |

### Added by the user on the way

- **Solid things.** Trunks, benches, bins, lamps, traffic lights, stops, statues, stairs and parapets stand in the way of people. On Charles Bridge people spent 212 s inside a statue in four minutes; now 3 s with more than twice the
  people. Nobody goes through a parapet. No bench or bin stands in a vehicle's way, no shelter either.
- **People on Charles Bridge.** Counted: 2,748 an hour (city road administration, November 2018), some 390 on the bridge at a time. Three causes kept it empty: counts were levelled out; the people allowed at once were
  spread evenly over a kilometre round the camera; after a jump of the camera every walkway got one new person a tick, a lane of 20 m as much as the bridge of 500 m, and the streets in the window filled in the order of the map. Two seconds after a jump there are now some 450 people on it (146 before the last fix). Now the streets near the camera are full and far ones thinner. The
  number of people at once and of vehicles is as before.
- **Crowds.** With more people, two faults came to light and are gone: whoever came after the 24th at a crossing stood inside the others (3,323 s of touching → 86), and people heard of a shop they could not reach and stood
  where the way ended, all on one point (1,425 s → 535 with half as many people again).
- **Sky.** Smooth clouds without squares, a real horizon, branched lightning that lights the clouds and the ground, better rain, storm and fog.
- **Trams and buses vanished after a slow frame** (found by the browser tests on CI, older than this round). A frame of half a second or more was taken for a move of the time slider: every tram of the city
  was put down anew elsewhere, and whoever rode along was thrown off. Now only a time somebody chose counts as one (`slow-frames.test.ts`). The view of a rider also closed the gap by a share of each frame and fell behind on a
  slow PC; it now goes by time (`ride.test.ts`). Measured with software rendering: a ride ended after 13 to 130 m before, and lasts the whole 50 s, 730 m, now.
- **Picnics.** On dry warm days from May to September groups of two to five sit round a blanket on level grass in 26 big parks (371 places, all our own). Nobody picnics alone; they come and go together. Younger people sit at the side of stairs.
- **Lives.** A personal card tells who somebody lives with, what they do, where they go and why, and what lifts or lowers their mood. All invented, and marked so.
- **People on film sets** can be clicked without losing the picture.

## Frame rate

The live version before this part and the new one, 25 views, same PC (UHD 630, Medium, 1080p) and hour:

| | Before | Now |
|---|---|---|
| Frame time, mean | 34.5 ms | **34.5 ms** |
| Slowest 5 % of frames | 49.2 ms | 48.1 ms |
| Simulation step (without the start-up view) | 3.3 ms | 3.5 ms |
| Draw calls | 200 | 207 |

At first it was 37.3 ms: with more people near the camera the drawing of people cost up to 10 ms. People more than 125 m away (some 18 pixels high) are now drawn as a simple outline that dissolves in.
Benches, lamps, stairs and sky cost nothing one can measure. Slower than before by 3 to 5 ms: Old Town Square near, the museum, the town hall tower; faster by 5 to 6 ms: Pařížská, Národní. Right after the
start the Old Town Square view still stutters for some seconds (slowest frames 73 ms, 45 before).

## Checks that keep it so

`test_furniture.py`, `test_staircases.py`, `test_solids.py`, `test_footfall.py`, `test_gatherings.py` in the pipeline; `waiting`, `solids`, `people-share`, `seats`, `staircases`, `sky-look`, `life`, `set-solid` in the web tests; `bodycheck.ts`,
`pedwatch.ts`, `setcheck.ts`, `islands.ts`, `limbs.mjs`, `filmcam.mjs` on the real city.

## Sources

- [Novinky: Charles Bridge](https://www.novinky.cz/clanek/cestovani-prazsky-karluv-most-galerie-pod-sirym-nebem-40309717): tens of thousands of people a day.
- [Best Prague Guide](https://bestpragueguide.com/en/blog/prague-volunteering-responsible-tourism): more than 30,000 a day, without a source of its own; not used for the numbers.
- [befores & afters on Ballerina](https://beforesandafters.com/2025/08/20/look-closer-what-you-might-have-missed-in-these-vfx-shots-from-ballerina/): the crash in Divadelní.
- OpenStreetMap contributors (ODbL): stairs, benches, bins, lamps.
