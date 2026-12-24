# M7 plan: weather, seasons, river, air, sound

Written 2026-12-24. The points and their numbers are in `docs/m7-todo.md`. One part = one push: lint, tests, CI green
without a retry, live, then the next. A part that is not finished stays out of the build.

## Rules for every part
- **One place for artistic values:** `render/weather-config.ts` beside `light-config.ts`; decorations in their curated YAML.
- **Nothing pops:** every weather value, stall, light, boat and bird fades (`render/fade.ts`), also when the user switches.
- **Facts** from `data/curated/` (`weather.yaml`, `air_noise.yaml`, `seasonal.C1/F1.yaml`, `boats.B1.yaml`, `birds.B1.yaml`), estimates marked.
- **Simulation** only in `web/src/sim/`, seeded, no Three.js; weather reaches it as one message (kind, strength, surface, temperature, wind).
- **Reduced motion:** no falling streaks, swaying or flashing; the state stays readable (wet ground, snow cover, icon).
- **Frame time** is measured against the build before, same view, in turn, on the Intel UHD 630 (Medium, 1080p). Tick: Node bench.

## Order, budget, finish test

| # | Part | Budget over the build before | Finish test |
|---|---|---|---|
| 0 | **A** the user's seven points | none | each check fails on `ac50a42` and passes now; pictures from several sides |
| 1 | **B11–B13** speed, then B1–B8, B10 | frame time at least 5 ms lower at both reference views, same picture | picture difference to the old build inside noise; tick under 8 ms in three 25 s runs |
| 2 | **C1 + B9** weather, leaves day by day | rain or snow ≤ 2 ms, fog 0 ms, clear 0.3 ms | all kinds at 4 times of day; no step in a 1 s fade; clear weather equal to the old picture |
| 3 | **C2** reactions | tick +0.3 ms | same seed, dry against rain, snow, heat: speed, headway, people outside, umbrellas, share on transit, crash rate all move the way the sources say |
| 4 | **C3** Christmas, Easter | ≤ 1.5 ms on Old Town Square, 0 elsewhere | dates from the calendar; stalls stand clear of tram tracks, doors and lanes; people gather there |
| 5 | **C4** festivals, farmers' market | ≤ 1 ms at Náplavka | open and closed by date and hour; no stall in the water or on a road |
| 6 | **B14–B17** behaviour leftovers | tick +0.2 ms | one check per system |
| 7 | **C6** boats | ≤ 0.7 ms, tick +0.1 ms | no boat on land or through a pier; locks take their time; none in a flood or in closed season |
| 8 | **C7** birds | ≤ 0.3 ms | flocks by month and hour; none inside a building |
| 9 | **C5** air and noise | tick +0.1 ms, lens only when open | grid against the station means (within a factor of 1.5); winter above summer; louder at main roads than in yards |
| 10 | **C9** sound | ≤ 0.3 ms, voices ≤ 24 | every emitter has a source object; silent until the first user action; volume, mute, subtitles |
| 11 | **C10** stop announcements | none | text equals the timetable's next stop; browser voice, else subtitle only |
| 12 | **C8** aircraft, helipads | ≤ 0.2 ms | approach paths and heights sourced; helicopter lands on a mapped pad |
| 13 | **B18** look score, report, close | | `docs/M7_REPORT.md` with places to look at |

## How each part is built
- **Weather state** (`core/weather.ts`): a day's weather drawn from the month's climate with a seeded generator, or chosen by the
  user. It keeps slow stores: wetness, puddles, snow on ground / roofs / trees, ice, so a street dries after rain.
- **Looks:** falling rain and snow as one instanced draw round the camera, held out under roofs by a height map; wetness and
  snow as uniforms in the existing materials (darker, smoother, puddles in low spots of the ground); cloud cover scales the sun, the
  sky's colours and the shadows' strength in `light-state.ts`; fog uses the haze that is already there.
- **Leaves:** a day-of-year uniform mixes two palettes with an offset per tree, and crowns thin out by the same offset.
- **Reactions:** factors from `weather.yaml` in one table (`sim/weather-effects.ts`): free speed, headway, crash rate, walking,
  outdoor seats, trip mode, umbrellas. Ploughs start by snow on the ground, not by date.
- **Markets and festivals:** one generic "event site" (stalls, tree, stage, lights, crowd) placed from curated layouts; the
  pipeline checks every stall against roads, tracks, water and buildings.
- **Boats:** routes on the river's centre and pier lines, one-dimensional following like trams, locks as timed gates.
- **Birds:** flocks as instanced two-triangle wings on seeded curves; pigeons and gulls on real squares and quays.
- **Air and noise:** one 100 m grid in the simulation worker, updated a few rows per tick.
- **Sound:** Web Audio, synthesised in the browser. Emitters are taken from what is drawn or simulated, never placed by hand.

## If time runs short
Whole parts are dropped from the end (12, 9, 8 first), never thinned out. B19–B21 only if everything else is done.
