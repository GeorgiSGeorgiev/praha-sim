---
name: prague-data
description: Work on the Python data pipeline (pipeline/), which turns open Prague data (OSM, IPR Praha, ČÚZK RÚIAN, ČSÚ census, PID GTFS, DEM) into compact runtime tiles. Use when adding or changing a pipeline stage, a data source or an output schema, or when debugging pipeline output.
---

# Prague data pipeline

## Golden rules
- **Never open raw or intermediate data** in `data/raw/` or `data/build/`. Permissions deny it anyway. Use these instead:
  - `uv run pp.py stats`: counts, bounding boxes and per-district population sums for every layer.
  - `uv run pp.py inspect <layer> --sample 5`: a few rows as a compact table.
  - `pipeline/tests/fixtures/`: a tiny bbox (about 300 × 300 m around Old Town Square) for tests.
- Output formats are defined in `docs/schemas.md`. **Update it in the same change** whenever an output changes.
- Every new source needs four things:
  1. a `fetch/<source>.py` with a cached download and a checksum
  2. a licence line in `ATTRIBUTION.md`
  3. a row in `docs/ARCHITECTURE.md` §5 if it is new
  4. if it is ODbL or share-alike, a note in `LICENSES.md`

## Stage contract (`pipeline/prague_pipeline/stages/NN_name.py`)
```python
STAGE = "03_buildings"
DEPENDS = ["01_boundaries", "02_terrain"]
def run(ctx: Context) -> StageReport:   # ctx.area, ctx.paths, ctx.log, ctx.crs (EPSG:5514)
    ...                                  # read ctx.paths.build(dep), write ctx.paths.build(STAGE)
    return StageReport(counts={...}, warnings=[...])
```
- Each stage is idempotent and deterministic (fixed seeds) and logs its counts. It writes only inside `data/build/<STAGE>/`.
- Work in EPSG:5514. Convert to the runtime local frame (`LOCAL_PROJ`, a Transverse Mercator centred on Old Town Square with true-north axes) only in `14_pack`. `LOCAL_PROJ` lives in `areas.py` and must match `web/src/core/coords.ts`; a test checks this.
- Areas: `pilot` (Praha 1, 2 and the river corridor of 3/5/7/8), `city` (all 57 municipal districts), `fixture`.

## Stages (planned order)
| Stage | Output |
|---|---|
| 01_boundaries | Districts, cadastral areas, ZSJ (RÚIAN) |
| 02_terrain | DEM → 10 m runtime grid; 2–5 m corridor for floods |
| 03_buildings | IPR 3D + RÚIAN attributes + OSM tags merged per footprint |
| 04_era_classify | Era, style, confidence and layering flags (see the `facade-kit` skill) |
| 05_facade_params | Per-edge roles, floors, bays, colours, ornament (32-byte record) |
| 06_roads | Simulation graph with lanes, speed, truck restrictions, tram tracks |
| 07_landuse | Land use |
| 08_pois | Points of interest |
| 09_population | Flats × household size, scaled to ZSJ totals |
| 10_transit | Compacted GTFS |
| 11_demand_assignment | Hourly macro flows |
| 12_flood | Depth rasters per stage, with and without barriers |
| 13_air_noise | Air and noise grids |
| 14_pack | `.bin.gz` tiles plus `index.json`, written to `web/public/data/` |

## Invariants (pytest must enforce)
- Population per ZSJ and per municipal district equals the ČSÚ totals exactly (after scaling).
- No building has height ≤ 0. Footprints are valid polygons (`make_valid`). IDs are stable across runs.
- The drivable graph is one strongly connected component after pruning; GTFS stops snap to within 30 m of the network.
- Tile sizes stay within budget (`pp stats` prints them): ≤ 20 MB initial load, ≤ 250 MB total.

## Typical commands
```
uv run pp.py build --area fixture                      # fast end-to-end smoke
uv run pp.py build --area pilot --stage 03_buildings   # one stage (dependencies must exist)
uv run pp.py stats --area pilot
uv run python -m pytest -q
```
Heavy or long jobs: run them in the background, then report only `pp stats` deltas.
