---
name: perf-check
description: Measure rendering and simulation performance and capture the visual-benchmark screenshots at fixed camera viewpoints, comparing them against the project budgets. Use after any change to rendering, LOD, facades, agents or the simulation, and before closing a milestone.
---

# Performance and visual benchmark

## Commands (run in `web/`, or delegate to the `test-runner` agent)
```
npm run build && npm run perf          # Playwright: fixed viewpoints × tiers → perf table (JSON + markdown)
npm run bench:visual                   # screenshots → web/test-results/benchmark/<viewpoint>.png
npm run e2e -- --grep popin            # LOD-window pan test (must be 0 pop-ins)
```
Viewpoints and the scoring rubric live in `docs/visual-benchmark.md`, which is the single list. Bookmarks use URL state (`?cam=x,y,z,yaw,pitch&t=hh:mm&weather=...`).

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
