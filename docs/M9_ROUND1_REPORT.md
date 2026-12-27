# M9, round 1: report

Plan and every single point: `docs/m9-plan.md`. What is left: `docs/m9-todo.md`. Coordinates are scene metres (x, z); type them into the
search field of the game.

## In short

- **Traffic:** in 2000 runs of crowded junctions and 32 runs of the real city nobody stayed stuck for good, and nobody was taken away in sight. Small touches are
  left (below), and at twice the usual traffic long queues.
- **New:** every vehicle has a card, "other" buildings have a use, stops and metro stairs stand where they belong, sweepers have brushes, the camera follows
  people, vehicles and animals, three flyovers, more cars and trams, visitors from 26 countries, protests in 13 places and on 7 routes, film sets, an agent
  chase and 11 yearly events (`docs/events-list.md`).
- **Missed:** the simulation step in the widest view takes 8.5 ms (limit 8; 8.9 before).

## What was wrong, and why

| Seen | Cause | Now |
|---|---|---|
| A, B: everybody waits for everybody | A waiting circle was only looked for in pairs and stopped at people. Entry to a junction looked at directions, not at the ways | Circles are found with everybody in them and let out in turn |
| C: trams through each other | A tram claimed the middle line of its track, not its width or its swing | The whole swept body is claimed |
| Left turns in the green of the oncoming traffic | Lights went by the directions of the streets | Lights by movement; every junction is checked |
| Rules at crossings without lights | They compared streets, not ways: four cars from four sides waited for each other | Czech rules per way, with roundabouts |
| Cars drove in circles | The end of a small inner street counted as a way on (8.9 % turned back in a junction) | 2.9 %, where there is no other way |
| Buildings called "other" | The registry's code 19 means "another building" and counted as an answer | 1,200 buildings have a use now |
| People at the markets slid | Their legs got no movement any more after the change of the figures | Every step follows the ground covered, at any pace; a test measures the foot |
| People at the markets had no card | They were drawn as a crowd without persons | Name, age, home and what they do; two thirds from abroad in the Old Town (estimate) |
| The river was dark red on winter nights | It gave up its own colour for the mirrored sky, at night more than it had | Dark blue; a test in the browser looks |
| People, cars and things beside the roads hung 25 cm in the air | Roads are drawn 25 cm over the terrain, and everything was lifted by as much, on squares and lawns too | Everybody asks what is drawn where they stand; 0–3 cm |
| The followed one was lost when far away, or the camera crept over the roofs | On its way the camera did not see them yet, and who is not seen is taken away | Who is followed stays, and the camera comes in from above |
| Words did not fit their signs | Each sign guessed the size of its letters | One place writes them all, measures them first, and a test reads every sign |
| Film fights looked like people waving | Every player moved alone, with no link to the other | One plan for both: who strikes, where it lands, how the other gives way |
| Shots at nothing, guns pointing past people | Pose and target were not connected | Eyes and barrel go to the target; flash, then a visible hit |
| A van drove through a wall in Divadelní | Nothing checked the ways of film cars | The pipeline reports every way through a house or a thing of the set |
| Parked cars looked as if they drove | Unlit lamps were bright white and red | They look unlit, and who drives has the lights on by day too |

Why the tests had not seen it: they had no people beside vehicles, no trams against trams in curves, and used the shapes the driving code used itself.

## Traffic in numbers

| | Crowded junctions | Real city, 8 places |
|---|---|---|
| Runs, simulated time | 2000, 44 h | 32 of 500 s, 4.4 h |
| Deadlocks found, all resolved | 1357 | 618 |
| Taken away | 0 | 0 in sight; 13 at the outer edge or the end of a dead-end street |
| Longest stand | 165 s | 479 s in a queue at (434, -608), twice the usual traffic; 380 s at the usual |
| Longest wait at green (people) | - | 95 s once, otherwise at most 36 s (377 before) |
| Contacts | 13 runs, at most 0.34 m | 1.2 m at (514, -641), 0.9 m at (769, 161), the rest under 0.3 m |

## Where to look

| What | Where |
|---|---|
| Your roundabout | (-23.9, -271) |
| Stop posts, shelters, metro stairs | Malostranské náměstí, Národní, Náměstí Republiky |
| Follow | click a tram, a person or a dog, then **Follow** |
| Flyovers | the button in the left bar |
| Protests | **Disasters**; each click on the demonstration button is another place |
| Film shoots and the chase | **Film shoots** (key 9): start, restart, go there, stop |
| People at a market | click one: name, age, home, what they do |
| A film set close up | its card, **About the film**, then **Look through the film camera** |
| Yearly events | **What's on**, then **Visit** |

## How fast it draws

UHD 630 (the weak graphics chip of the dev PC), Medium, 1080p, mean of 25 views, build before the round against now:

| | Before | Now |
|---|---|---|
| Time per frame | 33.3 ms | 35.6 ms (7 % more) |
| Largest differences | | Old Town Square close 41.6 → 44.9, Národní 44.4 → 48.2, Pařížská 42.1 → 45.3 |
| Triangles | 2.2 million | 2.3 million |
| Simulation step in these views | 4.5 ms | 3.7 ms |

- People have twice the detail now. That alone cost up to 20 % in crowded views, so people farther than some 50 m are drawn with half the faces; one dissolves into the other.
- A protest of 1,500 people on Wenceslas Square: 40 ms a frame before it, 67 when all are there. Pride with 1,650 people is the same.
- Flyovers: never lower than 33 m over anything, turns at most 11.5°/s, no jumps, 21–36 ms a frame, single hitches up to 0.9 s while tiles load.
- Follow camera, 8 people, cars and animals: with them after 3–6 s (once 9), then no hop over 4 cm between frames, turns at most 29°/s. Seven always in sight, one walked in an arcade under a house.
- Explosions, waves and shoot-outs of the film sets: 43–44 ms a frame before, during and after the bang.

## Not solved

| Point | Number | Where it stands |
|---|---|---|
| Simulation step, widest view | 8.5 ms, limit 8 | m9-todo |
| Contacts between vehicles | above | m9-todo |
| Stops without room | 3 posts of 349, 10 shelters of 175, 3 metro stairs of 115 | `uv run pp.py stops --area pilot` |
| Radio stations left out | Impuls and Expres FM (their pages refused the check), Prostor (leaves FM at the end of 2026) | the players' sound was not tested |
| Recorded sounds | none yet, `inbox/sounds/` was empty | the game makes them itself; what to listen to: `docs/photos-and-sounds.md` |
| Film sets | 24 at their real places. What is confirmed, estimated, simplified or invented is in the film report with pictures. Not built: Háje, St Gabriel, Koh-i-noor, Žižkov tunnel | `docs/film-shoots.md`, `m9-todo.md` |
| Majáles | left out: date and route not certain | `events-list.md` |
| Marches | people walk at their real pace, so 1 km takes about 13 minutes; the clock of the game runs 60 times faster. The card shows how much of the way is done | on purpose |
| A test in CI | "riding along" needed a second try on a slow machine (the tram had come 18.1 of the 20 m asked for in 90 s) | it may take 180 s now |
| Another one | the card of somebody at a market: the test clicked one person only, who stood behind the roof of a stall | it tries the next ones, as one would by hand; the film test now runs in CI too |

## The folder on your PC

It still has the old name. When no session and no server runs in it: close the Claude app, rename `cities_skylines_prague` to `praha-sim`, open the new folder in the
app, copy the folder `memory` of the old path (in `.claude\projects\`) to the one the app makes for the new path, and run `uv sync` once in `pipeline/`.
