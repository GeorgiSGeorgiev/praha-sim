---
name: perf-check
description: Measure rendering and simulation performance and capture the visual-benchmark screenshots at fixed camera viewpoints, comparing them against the project budgets. Use after any change to rendering, LOD, facades, agents or the simulation, and before closing a milestone.
---

# Performance and visual benchmark

## Commands (run in `web/`, or delegate to the `test-runner` agent)
```
npm run build && npm run perf          # Playwright: fixed viewpoints × tiers → perf table (JSON + markdown)
npm run bench:visual                   # screenshots → web/bench-shots/<viewpoint>.png
npm run e2e -- --grep popin            # LOD-window pan test (must be 0 pop-ins)
```
Viewpoints and the scoring rubric live in `docs/visual-benchmark.md`, which is the single list.
- The perf script reads `web/tests/perf/viewpoints.json`. It finds each place by name in `search.json.gz`, so no coordinates are hard-coded.
- Manual bookmarks use URL state: `?cam=x,y,z,heading,pitch&t=hh:mm&pause=1&tier=low|medium|high` (`aa=0|1` and `shadow=<size>` are profiling overrides).

**Measuring correctly (learned in M2):**
- Stop any other `vite preview` of this project first: Vite allows one preview per project, so the perf script's own server on port 4174 fails to start ("preview server did not start").
- On Windows, `npm run perf` runs **headed** Edge. Headless rAF pacing is irregular, so its p95 is meaningless. A window opens for a few minutes.
- Edge renders on the dev PC's **Intel UHD 630**, not the RTX 2070. Check the GPU line the script prints, and record it with the results.
- A frame-time p95 at the display interval (~15.2 ms) means vsync is held. ~30 ms means frames are dropped.
- Profile by toggling scene parts on a debug page (`?debug=1` exposes `__praha.app`).

## Budgets (fail the check if exceeded)
| Metric | Low | Medium | High |
|---|---|---|---|
| Frame time p95 (pilot area) | ≤ 33 ms | ≤ 16.7 ms | ≤ 16.7 ms |
| Draw calls | ≤ 300 | ≤ 500 | ≤ 800 |
| Sim tick p95 | ≤ 8 ms | ≤ 8 ms | ≤ 10 ms |
| JS heap | ≤ 1.0 GB | ≤ 1.5 GB | ≤ 2.0 GB |
| Initial download | ≤ 20 MB | ≤ 20 MB | ≤ 20 MB |

## Report format (only this goes back into the main context)
```
| viewpoint | tier | p95 ms | draws | tris | sim ms | heap MB | Δ vs last |
```
Followed by at most 5 lines naming regressions and their likely cause (file or system). Store the full JSON in `web/test-results/perf/` (git-ignored) and the latest summary in `docs/STATUS.md`.

## Visual scoring
After `bench:visual`, ask the `visual-reviewer` agent to score each screenshot against the rubric and the relevant `docs/architecture-of-prague.md` section. Record the scores in `docs/visual-benchmark.md` (history table).

## Visual check after every visual fix (user rule, 2026-12-02)
Before reporting any fix that changes what is drawn, run the hotspot check and look at every sheet:
```
npm run build && npx vite preview --port 4173 &      # in web/
node tests/visual/hotspots.mjs <outdir> --set spots              # places the user reported
node tests/visual/hotspots.mjs <outdir> --set landmarks          # every landmark model, 2 views
node tests/visual/hotspots.mjs <outdir> --set portals            # every tunnel portal, front + above
node tests/visual/hotspots.mjs <outdir> --set markers            # every curiosity / street-art marker
```
For ad-hoc points, `node tests/e2e/tools/look.mjs <outdir> '[["name",x,z,d,h,p],…]'` (VP=phone for a Pixel 7 viewport); `tests/e2e/tools/sheet.mjs` makes a contact sheet of any PNGs. Each hotspots run writes `_sheet-NN.png` contact sheets (12 shots). Add every new trouble spot the user reports to `tests/visual/hotspots.json`. Look for holes, floating parts, doubled domes or towers, see-through openings, stepped or broken tracks and decks, and markers above or inside buildings.

## Lessons (M2b)
- Never use `flat` varyings in building shaders: on Windows, ANGLE (D3D11) rewrites every indexed draw for them, which doubled the frame time on the UHD 630. Values that are constant per quad interpolate exactly anyway.
- `--shots` writes one PNG per viewpoint and each tier overwrites the last, so take benchmark screenshots with a single tier (`--tiers medium --shots`).
- A/B profiling: `npm run perf -- --tiers medium --query facade=0` (facade off) vs `facade=2`; compare means, since p95 is quantised to vsync steps.
- After any visual change, shoot **close, steep views of every touched object** (`--viewpoints <file> --shots --out <dir> --measure 100`, one `--only` run per named place) and look at them as a contact sheet. Wide benchmark shots hid holes, stacked portals and floating statues that the user then found.
