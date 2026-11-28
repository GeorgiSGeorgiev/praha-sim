# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M1 — Pilot pipeline (not started)
**M0 closed 2026-11-28.**
- Live: https://georgisgeorgiev.github.io/praha-sim/
- Repo: https://github.com/GeorgiSGeorgiev/praha-sim (public; CI and Pages deploy are green)

## Done in M0 (2026-11-28)
- Plan approved and copied to `docs/ARCHITECTURE.md`.
- Claude setup created first:
  - `CLAUDE.md`
  - `.claude/settings.json` (read denies, allow-list, format hook)
  - 6 skills, 5 agents
- Docs: `STATUS`, `schemas` (tile and facade record draft), `visual-benchmark` (25 viewpoints and rubric), `architecture-of-prague` (skeleton plus verified facts), `efficiency-log`.
- Licences: `LICENSE` (PolyForm Noncommercial 1.0.0), `LICENSES.md`, `ATTRIBUTION.md`, `README.md`.
- `web/`: Vite + TypeScript + Three.js + Preact.
  - The placeholder scene uses the real Prague sun and has an en/cs toggle.
  - Core: `coords.ts` (local Transverse Mercator; matches pyproj to < 1 cm), `rng.ts`, `sun.ts`.
- `pipeline/`: uv project on Python 3.11.
  - `pp.py` CLI with `stats`, `build`/`inspect` stubs and `validate-curated`.
  - `areas.py` defines the frame and areas.
- CI (`.github/workflows/deploy.yml`) runs pipeline tests → web lint, tests, build and e2e (Chromium on Linux) → Pages deploy (on `main`).
- Commits use the GitHub no-reply email: repo-local `git config user.email`; the global config is unchanged.

## Next steps (in order)
1. **You:** restart the Claude desktop app once. This session started before Node, gh and uv were installed, so they aren't on its PATH and the format hook can't run.
2. **M1** in a fresh session (plan mode first):
   - pilot pipeline stages 01_boundaries, 02_terrain, 03_buildings, 09_population
   - fixture area first
   - OSM `.pbf` read through pyogrio (GDAL); DEM read with tifffile
   - CI: cache the raw downloads and build data in the pipeline job

## Blockers / decisions for you
- Optional: the copyright holder in `LICENSE` is "The Praha Sim authors"; change it if you want your own name there.
- Windows **Smart App Control** blocks some native binaries (osmium, rasterio, `*.exe` launchers; probably also Playwright's Chromium, which was not tested). Workarounds are applied (see CLAUDE.md). If more libraries get blocked in M1, run the pipeline in WSL2 or rely on CI (Linux). Keep Smart App Control on: it cannot be turned back on without reinstalling Windows.

## Latest perf / benchmark
- n/a (placeholder scene only). Build warns that the main chunk is over 500 kB (Three.js); code-splitting comes in M2.
