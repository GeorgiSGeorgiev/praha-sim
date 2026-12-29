# M9 round 2, ring 1: report (2026-12-29)

The first ring of neighbouring districts. Coordinates are scene metres (x, z); type them into the search field of the game. What is left stands in `docs/m9-todo.md`.

## In short

- **The city is 3.4 times as large:** 76.3 km² instead of 22.7, 461,070 residents instead of 185,842, 53,935 buildings.
- **New:** the rest of Karlín, Žižkov, Vinohrady, Smíchov, Nusle, Hradčany and Bubeneč; all of Vršovice, Libeň, Podolí, Radlice, Košíře, Dejvice, Střešovice, Břevnov and Troja. Praha 3, 5, 7 and 8 are no longer half built.
- **It still starts fast:** a page no longer loads the city but the part round the camera. 9.84 MB until the city can be used (limit 10), after 15 s; the rest follows quietly, 17 MB in all after 40 s.
- **Not solved:** see the table at the end. The largest are bodies in walls, the north end of Trojský most, and sights without a model of their own.

## Places to look at

| Place | x, z | What is there |
|---|---|---|
| Dvorecký Bridge | -633, 4142 | open since 17 April 2026: trams, buses, people on foot and on bicycles, no cars |
| Nusle Bridge | 667, 2434 | the deck over the valley, the metro inside it (one hears it) |
| Pankrác, metro D site | 1590, 3920 | the building pit of today; the finished station with "finish construction" |
| Pankrác towers | 1071, 4130 | City Tower and V Tower |
| Podolí waterworks | -97, 3448 | the hall by the river |
| Zlatý Anděl | -1213, 1845 | without the angel on the glass |
| Nusle town hall and tenements | 1358, 2786 | street after street of tenements |
| Vítězné náměstí | -1965, -1376 | the round square, the General Staff, the "fourth quadrant" to finish |
| National Technical Library | -2186, -1828 | |
| Hotel International | -2005, -2431 | |
| Baba | -2571, -2955 | white villas with flat roofs, by the era rules |
| Ořechovka | -2900, -900 | brick and high roofs round the square |
| Müller Villa | -3059, -566 | |
| Břevnov Monastery | -4636, 305 | |
| Strahov Great Stadium | -2396, 780 | |
| Troja Château | -596, -3215 | garden with its axes, the vineyard behind |
| Stromovka | -300, -2000 | ponds and the alleys |
| Karlín, Invalidovna | 2889, -828 | |
| Libeň Château | 3577, -2237 | |
| O2 arena | 5181, -1922 | |
| Stadium of Slavia, Eden | 3598, 2227 | |

## How the districts differ

Streets of brick and stucco tenements in Nusle and Vršovice, white flat-roofed villas on Baba, high tiled roofs in Ořechovka, long blocks round Vítězné náměstí, halls and towers in Libeň and on Pankrác. The styles come from
`district_style_priors.yaml` and the dates of 24 new entries in `era_labels.yaml`; heights and roofs from the city model.

## Facts added (all with sources in `data/curated/*.R1A`, `R1B`, `R1C`)

88 sights, 36 of them with a model of their own, 33 curiosities, 34 companies, 20 building projects, 25 yearly events, 6 works of street art, 27 facts about the zoo.

## What was changed so that a larger city fits

- Network, flows, footways, walls and kerbs come in squares of 1 km round the camera, in the simulation too; a region grows while it runs, without a visible change (`web/src/sim/region/`).
- Benches, lamps, bins and entrances of the squares round the camera come first (`render/props/near-first.ts`), and coarse districts out of sight only after the first picture.
- Middle detail reaches 2.6 km instead of 6, blended as ever.
- Buses drive on Milady Horákové and Patočkova again: over the Blanka tunnel they went underground in the middle of the street. Now they do so only at a tunnel's mouth.
- The build server fetches only the sheets of 3D data that touch the area (31 instead of 48) and deletes what no stage needs (`pp prune-raw`); it works in four jobs.

## Numbers

| What | Before the ring | Now | Limit |
|---|---|---|---|
| Area | 22.7 km² | 76.3 km² | |
| Residents (census, exact) | 185,842 | 461,070 | exact |
| Published data | | 74.9 MB, 0.98 MB per km² (the ring alone 0.82) | |
| Whole site | | 99 MB | 350 warns, 500 fails |
| Forecast for all of Prague | | data 176 MB, site about 200 MB | 500 |
| First visit until usable | 9.4 MB | 9.84 MB | 10 MB |
| Frame time in the old area, 25 views (UHD 630, Medium, 1080p) | 35.4 ms | 36.8 and 37.1 ms (two runs) | +1 ms: **missed by 0.4 to 0.7** |
| Slow frames (p95) | 51.6 ms | 48.7 and 51.6 ms | |
| Simulation step, widest view | 12.6 ms | 3.0 ms | 8 ms |
| Simulation step, slowest view | 12.6 ms | 6.4 ms | 8 ms |

Both builds were measured on the same day. The first try with the ring cost 3.6 ms more. Won back: small things of the streets (stops, doors, zebras, arrows) are drawn by squares and only where they can be seen, whole tiles
outside the picture are skipped, far tiles are one piece. The rest is the new city itself: the same program with the data of the old area is faster than before, by about 1 ms in four views. Nerudova looked at empty land beyond
Petřín; now 47 more pieces of houses stand there.

## Not done, not solved

| What | How much | Where it stands |
|---|---|---|
| Bodies of vehicles in walls | houses 1,576, garden walls 11, retaining walls 65, parapets 119, walls under a road 224 | on 3.4 times the ground of the 1,000 or so before; no general rule found for "wall under a road" |
| North end of Trojský most | a step of 4.6 m at (1030, -2911) | the terrain survey shows a building pit; today's height is in none of our sources |
| Crucial sights without a model | 7: Baba, O2 universum, Strašnice Crematorium, the arch of Trojský most, two pavilions of the zoo, Fata Morgana | they have outline, height and roof of the city model; photos help most here |
| Details of new models | the angel, the star of Hotel International, the stairs of Troja, the waves of Břevnov | most sizes of the new models are estimates, marked as such |
| Zoo | no animals to see or hear | 27 facts wait; no free recordings found |
| New sounds | only the metro inside Nusle Bridge | the new churches do not ring: no published times found; Podolí's pools and the zoo's chairlift are silent |
| Frame time in the old area | 35.4 ms before, 36.8 and 37.1 now (limit +1) | see "Numbers" |
| Old area unchanged | single houses near Vinohrady, Žižkov, Nusle and Karlín have another colour | their building year is not in the register; the period is estimated from district shares, which are better sourced now |
| Metro D and D0 | metro D as the site at Pankrác and a project; D0 is not in this ring | ring 2 and later |
