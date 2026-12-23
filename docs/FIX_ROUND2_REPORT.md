# Fix round 2 before M7: report

2026-12-23. Follows `docs/FIX_ROUND_REPORT.md`; the points are the user's of the same day. All shapes are our
own geometry. No photo, sculpture or logo was copied, and no new data source was added.

## Fixed

| Point | What was wrong | Now |
|---|---|---|
| Dip and V-hole above the terrace wall (942, 868.8) | A low garden wall on top of the big wall took its foot from the big wall's smeared slope | Such feet are lifted: 29 walls, up to 9.6 m (`pack/step_smear.py`) |
| Similar cases | A 14 m slot at the end of the station wall (1117, 689); walls left open where a path only bends at their edge, 13 m at (-1639, 1272); a 10 m pit in the station's tracks (1177, 212) | Fixed in general rules, 21 walls closed (`step_core._join`, `step_terrace.py`) |
| Tunnel ends with a step over 1 m | One was really broken: the ramp at (-1634, 1822) ran from a bridge straight into a tunnel with no ground between | It gets 1.2 m of ground and a portal |
| Čechův most tracks | Every track piece was paved on its own | One surface; small slivers remain |
| Trains stuck and blinking at (876.8, 921.8) | Trains kept waiting for cars and people, and lost their lag at the tunnel | No stops and no jumps there in the check run |
| Cars fading in view | Cars stuck in a queue were removed | 4 in 24 agent-minutes at 4x speed (34 in 30 before); 8 more left by parking or at a real exit |
| Zebras | Two overlapping sets of stripes | One set of even bars per crossing |
| Vineyards | A flat texture | Rows of vines on posts, on every mapped vineyard |
| Senate garden | No wall on Letenská | A 4.5 m wall (height and exact line are estimates) |
| Gardens | Plain lawns | Hedges, flower strips, plain figures and fountains in the formal gardens of `formal_gardens.yaml` (planting is an estimate) |

## Buildings

- Colours of buildings and roofs are 30 to 38 % stronger; colours that are already strong gain less. Trees, grass, roads and vehicles are untouched.
- New building parts: walls composed in storeys (arches, columns, pediments, cornices), gilt roof rails, ribbed domes, lanterns, clock faces.
- Rebuilt: Wallenstein Palace, St Nicholas (Malá Strana), Old Town Hall as separate coloured houses with the clock, Nová scéna, National Theatre, U Hybernů, Czech National Bank, Fanta building, National Museum.
- About 27 more churches and palaces have composed fronts from shared patterns.
- Every composition is an estimate read off the look of the building, and marked so in the data.

## Checks

- Tests: 339 web unit tests, 457 pipeline tests, 112 data tests, 19 browser tests (0 vehicles popping in or out in the pan test). All pass.
- Frame time against the version before, measured one after the other on the Intel UHD 630 (Medium, 1080p):

| View | Before | Now |
|---|---|---|
| Overview | 22.3 ms | 23.3 ms |
| Old Town Square | 35.5 | 34.7 |
| Pařížská | 35.4 | 34.8 |
| Národní | 39.8 | 38.4 |
| Mánesova | 28.3 | 27.0 |
| Old Town at night | 35.0 | 35.8 |
| Old Town Hall tower | 37.3 | 37.2 |
| Bridge tower | 37.0 | 38.6 |

- At most 350 draw calls (317 before, budget 500). Both versions were about 10 % slower than in the morning's runs, so only the two columns can be compared. 60 fps on this chip is still missed.
- Mean simulation time per tick in these views is 2.0 to 4.4 ms, as before. The 25-second tick test of round 1 was not repeated.
- Pictures of about 50 landmark models from two sides: no doubled fronts or domes, no holes seen. The rest were not looked at again.
- The look score was not measured again.

## Still open

- Footpaths: 7,429 m still differ from the ground by more than 1 m on paper. Paths are drawn onto the ground, so most of it cannot be seen. Places with a visible jump over 1 m: 209 (232 before).
- Five other tunnel ends still measure over 1 m. They are ground beside ramps or at the edge of the area, not steps in the road.
- Čechův most: slivers between the tracks, and rough ground round the tram ramp at (-366, -689).
- The terrace street at (942, 869) has small teeth in the paving along the wall.
- The upper auditorium walls of the National Theatre keep the old window grid; the stage block of the State Opera is blank.
- The zebra at (-497.5, 1156.4) ends about 3 m short of the west pavement, as in the map data.
- Smaller sights outside the lists above still have simple models.
