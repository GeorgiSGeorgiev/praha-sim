# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M1 — Pilot pipeline (part 1 of 2 done)
Done when (ARCHITECTURE §11): pipeline v1 for the pilot (boundaries, terrain, buildings, roads, land use, POIs, population) and `pp stats` matches the ČSÚ ZSJ totals exactly.
- Live: https://georgisgeorgiev.github.io/praha-sim/ · Repo: https://github.com/GeorgiSGeorgiev/praha-sim
- **M1 commits are local only, not pushed yet.**

## Done in M1 part 1 (2026-11-28/29)
- Framework (`pipeline/prague_pipeline/`):
  - `context.py`, `runner.py`, `stages/__init__.py` (importlib discovery, topological order)
  - per-area build dirs `data/build/<area>/<stage>/` with `report.json` (counts, warnings, input sha256s, output content hashes)
  - `pp build|fetch|fetch-index|stats|inspect --columns --sort`
- Fetch (`fetch/`):
  - `sources.py` holds every URL and version.
  - `common.ensure` caches to `data/raw/<source>/MANIFEST.json`.
  - `checksums.json` pins 36 immutable files.
  - `sm5_sheets.json` lists 132 SM5 sheets with IPR 3D item IDs (owner-checked).
- Stages:
  - `01_boundaries`: RÚIAN SHP → MČ, KÚ, ZSJ. Areas are unions of whole ZSJ. Pilot = 94 ZSJ, 22.7 km², Praha 1 and 2 complete.
  - `02_terrain`: ČÚZK DMR 4G → 5 m and 10 m grids. Pilot range 161.6–356.7 m; the minimum is the interpolated river bed.
  - `03_buildings`: IPR Budovy 3D + RÚIAN VFR (read via the GML driver) + IPR Podlažnosti + OSM.
    - Pilot: 17,192 buildings; 477 of them come from RÚIAN with estimated heights.
    - 121k roof faces; 99.9 % of SO matched.
    - IPR base vs DEM: 0.53 m median.
  - `09_population`: **pilot 185,842 = ČSÚ 185,842, 0 of 94 ZSJ mismatched; Praha 1 (22,967) and Praha 2 (45,405) exact.** Uses IPF + max-flow controlled rounding for ZSJ that straddle MČ.
- Tests: 47 unit tests (synthetic inputs only), plus `-m data` invariants (exact population, valid buildings, unique IDs, determinism). ruff is clean.
- CI: new `data` job (builds the pilot, prints stats, runs data tests) with `data/raw` in actions/cache.
- Docs: `schemas.md` (pipeline intermediates), `ATTRIBUTION.md`, ARCHITECTURE §5, the prague-data skill.

## Next steps (in order)
1. **You:** decide whether to push. The first CI `data` run downloads about 1.5 GB (cold cache), then reuses it. Check that the job is green.
2. M1 part 2: `06_roads`:
   - OSM drivable graph, lanes, speed and truck rules
   - one strongly connected component (invariant)
3. M1 part 2: `07_landuse` and `08_pois` (OSM + IPR land use), then close M1.
4. Before M2: `14_pack` (tiles + `districts.json`, local frame) can start once the renderer needs data.

## Blockers / decisions for you
- Push the M1 commits (12 ahead of `origin/main` after the session-close commit)? Nothing has been pushed.
- ZSJ 342068 (in the pilot) has no ČSÚ 2021 row, probably because it was created after the census. It counts as 0 residents.
- 477 pilot buildings are missing from the 2020 IPR 3D model, so their heights are estimated from floors (`estimate = true`). The UI must show them as estimates.
- Optional: the copyright holder in `LICENSE` is "The Praha Sim authors".
- Smart App Control: `imagecodecs` (needed for LZW GeoTIFF) imports fine, as do the existing workarounds (see CLAUDE.md).

## Latest perf / benchmark
- Pipeline (dev PC):
  - pilot 03_buildings: 82 s (45 s of it reading the Prague VFR)
  - pilot 01/02/09: under 7 s each
- Renderer: n/a (placeholder scene).
