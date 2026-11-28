# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M0 — Setup (almost done)
**Done when:** the public Pages URL loads the "hello Prague" page, and you have reviewed the licence documents.

## Done (2026-11-28)
- Plan approved and copied to `docs/ARCHITECTURE.md`.
- Claude setup created first:
  - `CLAUDE.md`
  - `.claude/settings.json` (read denies, allow-list, format hook)
  - 6 skills, 5 agents
- Docs: `STATUS`, `schemas` (tile and facade record draft), `visual-benchmark` (25 viewpoints and rubric), `architecture-of-prague` (skeleton plus verified facts), `efficiency-log`.
- Licences: `LICENSE` (PolyForm Noncommercial 1.0.0, official text), `LICENSES.md`, `ATTRIBUTION.md`, `README.md`.
- `web/`: Vite + TypeScript + Three.js + Preact.
  - The placeholder scene uses the real Prague sun, an origin marker, a north arrow and an en/cs toggle.
  - Shared core: `coords.ts` (local Transverse Mercator; matches pyproj to < 1 cm), `rng.ts`, `sun.ts`.
  - Unit tests 16/16, ESLint (with sim-folder guardrails), build, and Playwright smoke test (Edge) all pass.
- `pipeline/`: uv project on Python 3.11.
  - `pp.py` CLI with `stats`, `build` (stub), `inspect` (stub) and `validate-curated`.
  - `areas.py` defines the frame and areas.
  - pytest 8/8, ruff clean.
- `.github/workflows/deploy.yml`: pipeline tests → web lint, tests, build and e2e → Pages deploy (on `main`).
- Local `git init -b main` (nothing committed yet).

## Next steps (in order)
1. **You:** review `LICENSE`, `LICENSES.md` and `ATTRIBUTION.md`; confirm the name "Praha Sim"; set the copyright holder name in `LICENSE` if you want your own.
2. **You:** `gh auth login`, then say go. Claude commits, creates the public repo `praha-sim`, pushes, and enables Pages (Settings → Pages → Source: GitHub Actions).
3. Check that the Pages URL loads, then close M0.
4. **M1** in a fresh session (plan mode first):
   - pilot pipeline stages 01_boundaries, 02_terrain, 03_buildings, 09_population
   - fixture area first
   - OSM `.pbf` read through pyogrio (GDAL); DEM read with tifffile

## Blockers / decisions for you
- Licence review, project name, GitHub login and publish go-ahead (see above).
- Windows **Smart App Control** blocks some native binaries (osmium, rasterio, `*.exe` launchers; probably also Playwright's Chromium, which was not tested). Workarounds are already applied (see CLAUDE.md). If more libraries get blocked in M1, the options are running the pipeline in WSL2 or relying on CI (Linux). Keep Smart App Control on: it cannot be turned back on without reinstalling Windows.

## Latest perf / benchmark
- n/a (placeholder scene only). Build warns that the main chunk is over 500 kB (Three.js); code-splitting comes in M2.
