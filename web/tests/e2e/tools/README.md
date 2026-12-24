# Dev tools (debugging without reading code or data)

Pick the tool below instead of opening its source. Each script's first comment lines give its usage.

Run them in `web/`. Most need a preview of the current build: `npm run build`, then `npx vite preview --port 4173` (start it from Bash in the background). They drive the installed Edge, headed, on the real GPU. Output is compact: one JSON line per viewpoint, or PNG contact sheets. Read the lines or the sheet; never paste whole JSON dumps into the context.

## Which tool for which question

| Question                                                                                                           | Tool                                                                                                                                                           | Output                                           |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| What does the place look like?                                                                                     | `look.mjs` (scene points), `../../visual/hotspots.mjs` (known spots, landmarks, portals), `screenshot.mjs` (a URL query), `shot-search.mjs` (a searched place) | PNG shots and a contact sheet                    |
| Does it match reality?                                                                                             | `ortho.mjs` (ČÚZK orthophoto beside the scene), `street.mjs` (Panoramax photo beside the scene)                                                                | contact sheet (local only, never committed)      |
| Where is the ground, a step or a portal floor?                                                                     | `ground.mjs`, `portal-floors.mjs`                                                                                                                              | heights along lines; bad openings                |
| Close-ups of live agents                                                                                           | `agents.mjs`                                                                                                                                                   | shots per kind                                   |
| Which sim system costs how much?                                                                                   | `simprof.mjs` (browser, per system); `simbench.ts` (Node, deterministic A/B, `--cpu-prof`)                                                                     | ms per system and phase                          |
| Which part of the scene costs frame time?                                                                          | `frameprof.mjs`                                                                                                                                                | ms saved per hidden part                         |
| Cars inside trams; collisions and touches                                                                          | `incidents.mjs`                                                                                                                                                | per-minute counts by cause and kinds             |
| Odd traffic moves near a place                                                                                     | `carprobe.mjs`                                                                                                                                                 | per-tick rows and rule breaks                    |
| Gridlock: who waits for whom                                                                                       | `jamprobe.mjs`                                                                                                                                                 | waits over a minute, chain heads                 |
| Is it watchable: stuck, sideways, through parked cars or poles, in water, vanishing in view                        | `soak.mjs` (env MIN, SPEED, PLACES, SCEN fire\|flood, ROWS=1)                                                                                                  | one JSON row per place (`simQuery('anomalies')`) |
| Cars wiggling through turns                                                                                        | `wiggle.mjs`                                                                                                                                                   | zigzag rad/km, worst spots                       |
| Cars inside buses, trams, lorries                                                                                  | `overlap.mjs`                                                                                                                                                  | overlaps by depth                                |
| Vehicles appearing or vanishing in a phone view                                                                    | `appear.mjs`; pop-ins of everything: `popprobe.mjs` (still view), `phonepan.mjs` (panning)                                                                     | first-seen rows; pops per minute                 |
| People pacing while they wait                                                                                      | `pedpace.mjs`                                                                                                                                                  | reversals per person                             |
| Do people pace, wait for ever, stand in cars or walls, overlap?                                                    | `pedwatch.ts` (Node, the real simulation at a place; its header has the usage)                                                                                 |
| Is the middle of every walkway free of walls and water?                                                            | `midfree.ts` (Node)                                                                                                                                            |
| Where would cars fall or jump in height?                                                                           | `dropcheck.ts` (Node, every lane and turn of the city)                                                                                                         | worst places                                     |
| How does a landmark model look alone, seconds after an edit?                                                       | `lmview.mjs` (needs a file of `pp.py landmarks --out FILE`)                                                                                                    | contact sheet                                    |
| Buses and trams jumping along their route                                                                          | `busjump.mjs`                                                                                                                                                  | jumps over J m in one tick                       |
| Who breaks the rules of the street: reds, waits on green, people in trams or on the road, trams through each other | `watch.ts` (Node, the real simulation; its header has the usage)                                                                                               | counts per place, examples                       |
| Tram signals: stop lines, red runs, heads                                                                          | `tramsig.mjs`                                                                                                                                                  | stats and shots                                  |

## Debug hooks in the app

Use `?debug=1`. The hooks are on `window.__praha`:

- `look(x, z, dist, heading, pitch)` and `find(name, kind)` move the camera.
- `sim()` returns the stats: tick ms, per-system ms and counters.
- `simQuery('window' | 'traffic' | 'transit' | 'peds' | 'signals' | 'incidents' | 'bodies' | 'anomalies')` queries the sim. `simQuery('links-near:x,z,r')` lists the traffic links whose node lies within r metres (`[link, valid, node, from, to, edge flags]`), and `simQuery('link:<id>')` describes one link (its edge, class, flags, links in and out). Use them when cars vanish or never come (flags: 1 one-way, 2 bridge, 4 tunnel, 8 tram, 128 narrow).
- `pops()` returns the pop-in counter.
- `ground` gives drawn heights.
- `heli(t)`, `animalStats()` and `animalAt(kind, x, z)` show the air ambulance and find animals. `look.mjs` runs such a call before its pictures: `RUN='window.__praha.heli(93)'`.
- `app` is the app.

Coordinates are scene metres: x east, z south, origin at Old Town Square. A right click in the app copies the coordinates of the point under the cursor.

## Pipeline side (in `pipeline/`)

- `uv run pp.py deck-profile <way> [--step M]`: the packed height along a way against the DEM. `<way>` is an OSM id (`w123`), an exact name, or a scene point after `--` (`-- "-700,2325"`: every way within 3 m). Bridges print their group, land ends and members; ground roads and tracks print their graded profile; footways print their level for terrain steps. The profiles are the stage's final ones (deck-end ramps included) and the report lines show the largest deck-end gaps and the ends lifted to IPR's deck model. Use it before reading `grading.py`, `steps.py` or `deck_*.py`.
- `uv run pp.py steps-near -- "x,z" [--radius M]`: the terrain steps (retaining walls) of the last pack near a point, with their source and top and foot levels: a terrace lifting a street or a track shows here.
- `uv run pp.py inspect <layer> --where "..."`: rows by attribute (geometry is only summarised; find places with `deck-profile` and a point).
