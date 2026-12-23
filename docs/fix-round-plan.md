# Fix round before M7: plan

Written 2026-12-22. Work goes in this order; each part ends with lint, tests, a commit and a push.
Results and misses go to `docs/FIX_ROUND_REPORT.md`.

## Part 1: reported spots
| Spot (x, z) | Cause found | General rule |
|---|---|---|
| Road disconnect (1122, -1154) | The deck's land end took its height from the DEM, which dips at the cutting's edge (191.0 m; IPR deck 192.3, ramp 192.2) | A land end takes IPR's deck height when the ground line just past the end agrees with IPR |
| Trucks in the bridge (1146, -1158) and people on a hill (1160, -1170) | The DEM under a bridge is interpolated, so the bank of the upper streets spills over the lower road under the deck | A retaining wall (terrain step) along a road's edge under a deck where the ground beyond stands over 2 m higher |
| Asphalt above the tunnel (1151, -711) | IPR's land-use map gives the road over the tunnel its own polygons with the form "Tunel", and we dropped every polygon with a form, so the ground there had no surface | Polygons of the forms "Tunel" and "Podchod" are painted as ground; bridges and passages fill only what nothing else covers |
| Cars on the tram line (1151, -531) | The tram tunnel's mouth stood under the edge of the slip road, so the road's edge fell into the cutting | A mouth right under a street that crosses behind it moves out from under the street (up to 9 m) |
| Old Town Hall turret | Our four turrets stood 1.2 m outside IPR's own four, so both showed | Turrets are fitted to IPR's, IPR's tops are clipped; done for every tower with turrets |
| HolKa footbridge dip | Not found: the deck rises evenly 185.7, 188.0, 189.8 m in the data and in six pictures along it | none |

Each rule logs how many places it changed. Before and after pictures from the headless helpers.

## Part 2: simulation tick
Profile the three views over 8 ms with `simbench`, fix the largest costs, compare versions. Then the tunnel
and ramp ends with a step over 1 m, the bump before the Čechův most tunnel, and the count of vehicles that
fade out in view.

## Part 3: era and roof colours
Read the licence page of each candidate source first and record it in `ATTRIBUTION.md`. Tune on the training
split only; held-out labels are used once per reported version. Report accuracy per era with sample size.

## Part 4: motorbikes, scooters, bikes
Own models, sizes and speeds; cycle paths and lanes from OSM; parked ones at OSM parking; same LOD window and
cross-fade as cars. Shares have a source or `estimate: true`.

## Part 5: homeless people, drunk people at night, buskers
By time and place, never by district reputation; small and short effects on others.

## Part 6: traffic volumes
Find what limits the 44 % match before tuning. A fixed share of count sites stays out of the calibration.

## Part 7: Prague look
Score with `perf-check` and `visual-reviewer`, fix what costs the most, score once more.
