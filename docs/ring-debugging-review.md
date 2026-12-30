# Faults and delays of ring 1 and the work after it

Written so that ring 2 loses less time. Part 1 lists what went wrong, part 2 ranks ideas; none of them is built yet.
"Not known" means that nobody measured it. Ring 1 went live on 2026-12-29; the parks, zoo, gardens, technical
structures and seven problems followed on 2026-12-29 and 30.

## 1. What went wrong

### Building the data

| Fault or delay | How found | Cost | Cause | What would have caught it earlier |
|---|---|---|---|---|
| The same `14_pack` started twice, 3 seconds apart, by two sessions | chance (process list) | about 6 minutes, then one clean run | nothing stops a second build of the same area | a lock file per area with the owner's process id |
| `14_pack` broke off after about 30 minutes: the walls had no column `wood` | noticed 3 hours later, after the sessions' pause | 30 minutes of packing, 3 hours of the night | a new column of the footbridges was not given to the walls | the same stage on the small test area before every full run |
| Stages 03 and 05 were older than their code | reading the times of the outputs by hand | one run of 05 again (7.5 minutes) | a stage does not know which code made its output | a fingerprint of code and inputs per stage; `pp build` lists what is out of date |
| Published while the last stage still ran | all data tests spoke about old data | one round of tests | nothing ties the published files to the finished stages | `pp publish` refuses while a stage is running or out of date |
| The list of gardens was written after the index that names it | by the gardens session, in the picture | not known | order of steps in `pp publish` | a check that the index names every published file |
| 15 has to run before 17 | by reading | not known | the order lives in people's heads | order and dependencies in the stage runner |
| Memory down to 90 to 270 MB while packing | the PC became slow | a pack took 81 minutes instead of 40 to 50 | several sessions with browsers, tests and builds at once | the pack asks for free memory first; one heavy job at a time |
| Four full packs for ring 1, one of them for a number type JSON does not know | crash at the very end | 40 to 50 minutes | written only as the last step | the small test area; write-out checked first |
| The small test area had not been built for weeks and failed in five places | when it was needed | not known | nobody runs it | build it in CI once a week |
| `14_pack` stopped by hand twice in the parks work (after 18 and 4 minutes) | trees stood in the river; a dead straight edge of the wood's floor (both seen in pictures) | about 22 minutes | two sources disagree about where the river is; a tile did not know the trees of the next one | now tests: no tree in drawn water; the wood's floor goes on over a border |
| Asphalt of works' yards drawn as beige ground with thin dark strips | user, then picture | one more shared build | a kind of ground in the technical map (20) was read and never painted | a list of map kinds that nothing draws |
| `07_landuse` failed at once: another tool was reading its old output (Windows locks open files) | the build's own message | 1 minute | a query was started beside the build | read-only tools and builds share the lock; a stage writes beside the old output and swaps at the end |
| A tall tree by a pond stood twice, as a spruce and an alder | comparing with the user's photo | a pack stopped after about 10 minutes, `07_landuse` again (10 minutes) | two surveys place the same tree 4 m apart, the limit was 3 m | a count of tree pairs nearer than their crowns |
| 67 of 72 wooden footbridges not drawn of wood | picture of the finished build | one more shared build (with the next row) | an unmapped width is filled with 7.5 m, and the rule took it for a mapped one | now a test on the count; a stage reports how many things a rule turned away |
| A step of half a metre at both ends of small footbridges | picture of the finished build | the same shared build | the clearance of road bridges was used for every bridge | now a test; heights along a path measured across every bridge end |
| A pit of 4.4 m at a bridge, made by an own fix | data test after the full build | one full pack | bus lanes on tram tracks were taken for graded roads | `pp ground` at all bridge ends before the pack |
| 13 holes in walls (limit 10), made by an own fix | data test | not known | a new rule split walls on slopes | a unit test with a wall on a slope |
| Corrections by hand would not have reached the drawn building | reading the code | none, found in time | hand entry and record were not told apart at the end | a test per class that a hand entry wins to the wall |
| 314 of 34,626 plots (0.9 %) without a way in | report of the stage | one more run of `17_gardens`, about 13 minutes | gates only where the map had one | now a test (limit 0.5 %, 54 plots left) |

### CI

| Run | How far it came | Cause | Cost until the next run | Caught earlier by |
|---|---|---|---|---|
| 28 Dec 19:29 | `web` | a car lane and a wall 1 step too near on CI's newer map data | 36 minutes | local run with CI's map data |
| 29 Dec 01:44 | `data` | wall tops: 6.60 % rough samples, the limit was set on local data | 37 minutes | the same |
| 29 Dec 02:25 | `e2e (fairs)` | waited 180 s for a second load | 38 minutes | one shared waiting time for slow machines |
| 29 Dec 03:09 | `e2e (sim)` | pop-in test did not count skipped frames | 19 minutes | the test run under slowed-down CPU before the push |
| 29 Dec 09:49 | `e2e (life)`; `layers` 35 minutes (rule: 30) | the air lens test looked at a text that comes later | 86 minutes | the same |
| 29 Dec 11:27 | `e2e (smoke)` | start took longer than 7 minutes on that machine | 24 minutes | the same |

Four of six failures were tests with too little patience, not faults of the city.

### In the picture

| Fault | How found | Cost | Cause | What would have caught it earlier |
|---|---|---|---|---|
| Panels in the air instead of water at (1087, -2958) | user | not known | water level taken from the wrong ground | now a test: no water floats over its ground |
| Trees near the camera gone after they were split into squares | picture | about an hour | a city square's group is frozen; new parts never got their place | now a test |
| A wrong claim of 4.3 million triangles saved | own check of the picture | a wrong message to the user | the trees counted were not drawn | compare the number of drawn trees before and after |
| Plants sown again in every frame | review of the code | not known | nothing compares the work of two frames | a test that counts work while nothing moves |
| Brown strips beside the park paths | user, picture | one more pack | the city's map and OSM have the path in two places | a count of path ground beside drawn paths |
| Pictures of half loaded squares taken for faults | second look | three rounds of pictures | the picture tool gave up after 15 seconds | the tool says when a view was not finished (now it does) |
| Browser loses its graphics when several run at once | crashes | about ten repeated pictures | one small graphics chip for five sessions | one queue for all browsers |
| All seven faults the user reported for ring 1 (bus in the river, bumpy streets, cars circling, bus on the pavement, stops turned wrongly, benches out of reach, blind spots at bridges) | user | not known; the bumps took longest | nothing measured them over the whole city | now citywide counts in the data tests, for example the share of bus routes over the kerb (15.9 % before, 1.0 % after) |
| Fountains' basins and resting ducks missing on ponds | picture | not known | the code asked for water class 14, drawn water has 31; the function always answered "no pond", and its test used an invented class | tests that use the numbers of the real data |
| 4 to 5 seconds of standstill at the start | measuring the start | not known; one wrong guess (I blamed the ground's noise) | far trees' pictures were drawn in 552 steps, now 2 | the length of the longest pause at the start as a fixed number in the perf run |
| A ring at 280 m round the camera where the lawn changed its colour | picture | not known | near and far ground had two formulas | a picture pair from both sides of every change of detail |
| Double fences round the zoo's yards | picture | one shared build | zoo and gardens did not know each other's outlines | now a test |
| Animals behind blank walls, signs in rocks | picture | two zoo builds of about 2 minutes | search radius too short; thickness of walls not counted | now tests with the drawn thickness |
| Ground of the polar bears turned to lawn | picture | web fix only | it relied on the grey ground under it | same places in pictures before and after every shared build |
| Residents in gardens never seen | picture | not known | the limit of 90 was used up far away | a test that the nearest come first |
| Pictures taken before gardens were laid, read as "the drive is missing" | comparing with the orthophoto | about 15 minutes, nearly a wrong fix | the tool waited for tiles only | it now waits for the gardens too |

### Main lesson

Most faults of the first kind (wrong in the city) were found by the user or in a picture, not by a test, because no
test measured the whole city. Most lost hours of the second kind came from one cause: five sessions shared one PC,
one folder and one build of about an hour and a half, with nothing in the tools that knew about the others.

### Checked by hand again and again

- Which stages must run after a change, and in which order.
- Which messages between the sessions had arrived: several arrived about an hour late, after they had been acted on.
- Whether another session is building, testing or using a browser.
- The same 8 to 10 views of parks after every change.
- Whether CI's log hides a second try (`retry #1`).
- Which changed files belong to whom before a commit.

## 2. Ideas, best first

| # | Idea | Saves per ring (estimate) | Effort (estimate) |
|---|---|---|---|
| 1 | `pp build` knows what is out of date (fingerprint of code and inputs), runs only that in the right order, with a lock per area; `pp publish` refuses otherwise | 3 to 5 hours | half a day |
| 2 | Every changed stage first runs on the small test area, by itself, before the full run (about a minute) | 1 to 3 hours | 2 hours |
| 3 | `14_pack` in parts (`--only transit`, `--tiles`), with the prepared inputs kept on disk | 3 to 6 hours | 1 to 2 days |
| 4 | e2e tests share one waiting rule and are run once against a slowed-down browser before the push | 2 to 3 hours of CI waiting | half a day |
| 5 | One queue for heavy work on the PC (pack, browser, data tests), used by all sessions | 1 to 3 hours | 2 hours |
| 6 | Limits in data tests get a margin and compare with the last build ("worse by how much, and where") | 1 to 2 hours | half a day |
| 7 | A fixed set of picture spots, taken before and after, with a sheet of the differences | 1 to 2 hours, and faults before the user sees them | half a day |
| 8 | A general check for things in the air and gaps between neighbours (water, banks, decks, props over their ground) | not known; most faults only the user saw were of this kind | 1 day |
| 9 | Test area built in CI once a week | up to 1 hour | 1 hour |

The savings are estimates from the table above, not measurements.

## Added on 2026-12-30: the frame rate at the end of the parks

| Case | What happened | What would have caught it |
|---|---|---|
| Frame time 38 → 67 ms, seen only in the last full run | Trees were judged by pictures for a day, frame rates were left for a quiet PC | One fixed view (30 s) after every change to a shader or a model |
| "Old Town Square 301 ms is a disturbed run" | It came back: shaders of the gardens were made at first use. Alone the view was fine | Never call a number a disturbance before the same sequence was run again |
| Slow only in winter | The perf run takes today's date, the profile was set to summer | The profiler takes the views and the date of the perf run |
| First visit 12.5 MB, limit 10 | Gardens loaded before the city was ready; the visit check ran last | `visit.mjs` after each new kind of data |
| Test copy served old data for 10 minutes | The build copies the data once | Check the date of `index.json` before judging a picture |
| Cars vanish in view (1 or 2 in 25 s of a fast drive) | The way finder's tables were made with the first tick; a city opened paused grew before that, and cars were sent onto streets that do not join theirs. My first guess (the view of a moment ago) and "that code has not changed" were both wrong | The growth test also from a paused start (now there); log what happens before guessing |
| A clean run that proved nothing | The port was taken by another session's older build; my server had failed to start | Tools print the build they talk to |
| CI failed after 100 minutes, nothing went live | The city loaded 15 % slower without a graphics chip, and three e2e groups had been near their limits already | `buildings` and `films` against the live build in software (3 minutes each) before a push |
| Garden streets twice as slow, not in the 25 views | The views lie in the old area; the new districts had none | Two views per new district in `viewpoints.json` |
| Savings that did not show | Frames wait for the screen: means stick to steps of 13 ms | `--novsync` for comparing (now there) |
| Two sessions measured at once, three times | Turns were given by message | One lock for all (`slot.sh` in the notes folder) |
| "Target crashed" twice at the same step | My own time limit ended the browser | Print the time a run was cut at |
