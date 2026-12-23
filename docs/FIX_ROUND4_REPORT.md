# Fix round 4 before M7: places, search, light

2026-12-23. Points and photos from the user. The photos were only looked at; sizes come from the IPR 3D model and OSM,
shapes and colours are our own estimates.

## Checklist
Coordinates are scene metres (x, z). They can be typed into the search field, as can GPS.

| # | Place | x, z | What changed |
|---|---|---|---|
| 1 | Embankment under Letná | -315.6, -504.4 | Ramps in the air removed |
| 2 | Powder Tower | 469, 29 | No yellow strips of the Municipal House on it |
| 3 | Jindřišská tower | 634, 265 | Joint to the neighbour closed |
| 4 | Car park entrance at the main station | 937.8, 611 | Barriers, walls and dip gone; the ground is level (simplified, see below) |
| 5 | Tunnel mouths south of the station | 843, 909 and 900, 921 | Walls reach the portals, no dip |
| 6 | National Museum | 696, 955 | Tower under the dome, no wall beside the entrance |
| 7 | Goethe-Institut | -503, 885 | Curved front, balconies, gable with sun, figures, door |
| 8 | Dancing House | -503, 1344 | Rebuilt: glass tower, stone tower with crown, wavy fronts |
| 9 | Municipal Court | -57, 1040 | One dark cupola, no grey remains |
| 10 | St Catherine | 296, 1544 | Upper tower and spire whole |
| 11 | Sacred Heart | 2113, 1054 | Orb and cross instead of two small domes |
| 12 | St Wenceslas, Smíchov | -1180, 1569 | Both helmets whole |
| 13 | Maisel Synagogue | -168, -146 | New front |
| 14 | St John on the Rock | -188, 1693 | New model |
| 15 | Rotunda of St Martin | 26, 2652 | Limestone, round windows, tile roof, lantern, cross, portal |
| 16 | St Procopius, Žižkov | 2103, 378 | Tower to the ground; found by our own checks |
| 17 | Underpass at Čechův most and the ramp at 96, -1184 | -352, -692 and 96, -1184 | The street no longer slopes across the opening; found by looking at all 41 tunnel mouths |
| 18 | Vyšehrad basilica, Spanish Synagogue | -238, 2567 and -26, -318 | Bare parapets beside a tower removed; found on the way |

## General rules behind it
- `landmarks/audit.py` lists broken tops: a tier above its walls, a gap between storeys, a roof inside the walls, a part
  left out because it is lower than the measured one. Two known cases stay (St Peter at Poříčí, Hanavský Pavilion).
- A wall front is never higher than the roof drawn behind it (`fronts.drawn_roof`).
- Car park ramps need free ground over their whole width: outside buildings, portals and other lanes. 12 are drawn, all
  12 were looked at.
- Walls at tunnel mouths reach the level of the street beside them (`pack/approach_joins.py`).
- Building colours about 8 % stronger, with slightly more contrast.
- Search takes `x z`, `x=… z=…` and GPS.

## Light
See `docs/lighting.md`. Frame time against the build before the light work, same view (Old Town Square, 1080p, Medium,
Intel UHD 630), averages of both measuring orders:

| | Before (ms) | After (ms) | |
|---|---|---|---|
| Noon, 21 June (at screen refresh) | 34.5 | 36.3 | +5 % |
| Golden hour, 21 March (at screen refresh) | 35.3 | 39.2 | +11 % |
| Golden hour (uncapped) | 32.8 | 35.8 | +9 % |
| Dusk, 21 March (at screen refresh) | 35.3 | 36.4 | +3 % |

The official tool (`npm run perf`, 14:00 in the Old Town), mean of 4-5 runs each: Old Town Square 38.1 -> 41.6 ms (+9 %),
Lesser Town bridge tower 40.3 -> 44.4 ms (+10 %). The PC ran slower than on the day of round 3: that version, measured
again the same day, reads 36.5 and 39.4 ms instead of 32.6 and 35.1.

- The aim was at most 10 %: golden hour is right at that limit.
- Cost of single effects, from interleaved tests of an earlier build: soft shadow edges 1.2-2.6 ms, haze 1.8 ms, glints
  0.2 ms, grade about 0. A last test in the finished build could not tell any single effect from noise (1-3 ms).
- Sunset played at 1x, 4x and 16x: the largest brightness step between two frames is 0.02, 0.12 and 1.6 of 255.

## Still open
- Tunnel mouths: 9 of 41 keep a small piece of ground at a corner, where two walls share one 5 m grid cell. Older fault.
- St Peter at Poříčí and Hanavský Pavilion have upper parts that come from the IPR model, not from ours.
- The covered service lane at the main station (row 4) is drawn level; the real one dips 2.5 m under a cover.
- Leaf colours change with the month, not day by day.
- 60 fps on the Intel UHD 630 is still missed, as before.
