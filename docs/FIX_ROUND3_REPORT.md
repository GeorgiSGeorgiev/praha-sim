# Fix round 3 before M7: report and checklist

2026-12-23. The points are the user's, sent one by one with reference photos. The photos were only looked at:
sizes come from the IPR 3D model and OSM, shapes are our own, and no picture, sculpture or logo was copied.
Compositions and colours are estimates and marked so in the data.

## Checklist

Coordinates are scene metres (x, z), as the app shows them.

| # | Place | x, z | What to check |
|---|---|---|---|
| 1 | St Nicholas, Malá Strana | -1290, -55 | One church, no second building inside; west front, dome, belfry |
| 2 | Prague Castle | -1500, -320 | Slate roofs on the New Palace, red tiles on the middle wing and Old Royal Palace, seven rows of windows, St Vitus with buttresses and rose window |
| 3 | Charles Bridge, west end | -1015, 36 | Two towers with the gate between them, no wall before the entrance |
| 4 | Charles Bridge, east end | -545, 146 | The bridge runs level through the tower: no rail, step or hanging door |
| 5 | St Nicholas, Old Town | -95, -70 | One roof, one dome, two towers, no hole in the middle |
| 6 | Jan Hus Memorial | 0, -25 | A group on a round stepped base instead of one figure |
| 7 | Marian Column | 20, 25 | Steps, balustrade, corner figures, column with the statue |
| 8 | Old Town Hall | -40, 48 | Both clocks free, coloured houses |
| 9 | Hill below the Castle | -1299, -320 | Fountains no longer on the slope or among the vines, one wall fountain |
| 10 | Under the Castle ramp | -1601, -176 | A green slope with bushes instead of paving streaks |
| 11 | Palace gardens | -1076, -328 | No fountain in a building or wall |
| 12 | Gardens and vineyard | -1055, -452 | Level terraces, vines in rows, no green spikes |
| 13 | Faculty of Law | -300, -438 | Own model |
| 14 | Old-New Synagogue | -185, -286 | Stepped brick gables, high roof, low annexes |
| 15 | St James | 277, -95 | One church |
| 16 | Powder Tower and Municipal House | 470, 0 | Two buildings joined by a small arch, each with its own walls |
| 17 | Sacred Heart, Vinohrady | 2110, 1054 | Brick with studs, wide tower, glass clock |
| 18 | Main station, Fanta building | 1000, 475 | The glass arch sits between the towers |
| 19 | National Museum | 695, 954 | Corner domes straight, one fountain, no doors above the roof, ramp |
| 20 | National Theatre | -550, 722 | Gilt studs and railing over the whole roof |
| 21 | Goethe-Institut | -495, 882 | Own model |
| 22 | Dancing House | -505, 1340 | Closed roof and walls, cars keep clear |
| 23 | Týn church | 100, -20 | Spires with turrets, stone, no holes |
| 24 | St Gall | 85, 205 | One church, own colours |
| 25 | St Henry and St Cunigunde | 665, 290 | One church |
| 26 | Jindřišská tower | 635, 265 | Clock, windows, corner turrets |
| 27 | Public transport control centre | 505, 1480 | Dark ribbed blocks on a pale base |
| 28 | St Catherine | 280, 1546 | One church, slim octagonal tower |
| 29 | New Town Hall | 5, 1030 | Tower, stepped gables, hall |
| 30 | Municipal Court beside it | -55, 1042 | Yellow building of its own |
| 31 | St Wenceslas, Smíchov | -1211, 1570 | Two towers, front with a rose window |

## Churches the user did not name

All church and synagogue records were looked at from above and run through the checks. None has two buildings
in one place any more. Changed: Strahov and Our Lady Victorious (tower caps), St Stephen (slate spire with four
turrets), Our Lady beneath the Chain (roof colour), windows on the bare upper walls of 16 churches,
and the Spanish, Jubilee, Maisel, Pinkas and Klausen synagogues (one building with windows on every side).

## Checks that now run by themselves

- **Audit** (`pp.py landmarks`): roof holes, remnants of the measured tower beside a model, doubled parts.
- **See-through test** (`landmark-holes`, in CI): looks at every landmark from 16 sides and fails where one looks
  into a model. It started with about 62 landmarks on its list, most of them walls drawn inside out.
- `?holes=1` in the app paints such surfaces magenta.
- Church, gate and town-hall towers are fitted onto the tower the IPR model measures there.

## General fixes behind the list

- A landmark can carry its own measured building (`body`); the city layer then leaves it out, so two never overlap.
- Car lanes keep clear of house walls (`roads/clearance.py`).
- Fountains need level ground and distance to walls and houses; their water is drawn once.
- Low walls end at the river bank.
- Tile roofs without a measured colour are no stronger than the measured ones (123 roofs, and the recorded ones).

## Numbers

- Tests: 345 web, 477 pipeline, 113 data, 19 browser. All pass.
- Audit: 0 roof holes, 0 remnants, 1 doubled part (the crossing spires of Emmaus, which really cross).
- Mean frame time, Intel UHD 630, Medium, 1080p, against the figures of round 2 (measured earlier the same day, not side by side):

| View | Round 2 | Now |
|---|---|---|
| Old Town Square | 34.7 ms | 32.6 ms |
| Pařížská | 34.8 | 33.2 |
| Mánesova | 27.0 | 24.7 |
| Old Town at night | 35.8 | 34.1 |
| Old Town Hall tower | 37.2 | 35.1 |
| Bridge tower | 38.6 | 35.1 |

- At most 352 draw calls (budget 500). 60 fps on this chip is still missed.

## Still open

- Statues, reliefs and paintings are plain stand-ins on purpose.
- The palace gardens under the Castle are level now, but still busy with many small walls, as in the map.
- St Wenceslas, Smíchov: the IPR roof hides the upper nave windows, so they cannot be drawn.
- The see-through test ignores openings under 2.5 m² and three models that are open by nature (train shed, bridge parapets, Industrial Palace).
- St John on the Rock and the St Martin rotunda passed the checks but still have simple models.
- Municipal Court: architect and years rest on one source.
- The look score was not measured again.
