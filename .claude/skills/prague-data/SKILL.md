---
name: prague-data
description: Work on the Python data pipeline (pipeline/), which turns open Prague data (OSM, IPR Praha, ČÚZK RÚIAN, ČSÚ census, PID GTFS, DEM) into compact runtime tiles. Use when adding or changing a pipeline stage, a data source or an output schema, or when debugging pipeline output.
---

# Prague data pipeline

## Golden rules
- **Never open raw or intermediate data** in `data/raw/` or `data/build/`. Permissions deny it anyway. Use these instead:
  - `uv run pp.py stats`: counts, bounding boxes and per-district population sums for every layer.
  - `uv run pp.py inspect <layer> --area A --sample 5 [--columns a,b] [--sort col]`: a few rows as a compact table (also for CSV tables such as `zsj_check`). Ad-hoc Python that opens `data/build` is blocked; extend `pp inspect` instead. For heights along a way (bridges, graded roads and tracks, footway levels) use `uv run pp.py deck-profile <w123 | name | -- "x,z"> [--step M]` (final profiles, after the deck-end ramps); for terrain steps (retaining walls) near a point, `uv run pp.py steps-near -- "x,z" [--radius M]`.
  - Unit tests build **synthetic** inputs in-test (no third-party data is committed). The `fixture` area (the one ZSJ under Old Town Square, ~0.3 km²) is the fast real-data smoke build.
- Output formats are defined in `docs/schemas.md`. **Update it in the same change** whenever an output changes.
- Every new source needs four things:
  1. an entry in `fetch/sources.py` (URL, pinned version) fetched with `fetch.common.ensure` (cached in `data/raw/<source>/MANIFEST.json`; pin immutable files with `pp fetch --area A --record-checksums`, which writes `fetch/checksums.json`)
  2. a licence line in `ATTRIBUTION.md`
  3. a row in `docs/ARCHITECTURE.md` §5 if it is new
  4. if it is ODbL or share-alike, a note in `LICENSES.md`

## Stage contract (`pipeline/prague_pipeline/stages/NN_name.py`)
```python
STAGE = "03_buildings"
DEPENDS = ["01_boundaries", "02_terrain"]
def fetch(ctx) -> ...                   # optional: ensure() the stage's sources (`pp fetch`)
def run(ctx: Context) -> StageReport:   # ctx.area, ctx.paths, ctx.log, ctx.crs (EPSG:5514), ctx.warn()
    ...                                  # read ctx.paths.build(dep), write ctx.out(STAGE)
    return StageReport(counts={...}, outputs={file: io.write_*(...)})
def stats(ctx) -> list[str]            # optional extra lines for `pp stats`
```
- Each stage is idempotent and deterministic (fixed seeds) and logs its counts. The runner empties and rewrites `data/build/<area>/<STAGE>/` and writes `report.json` (counts, warnings, input sha256s, output content hashes).
- Shared readers of earlier outputs live in normal modules (`boundaries.py`, `terrain.load_dem`), because stage modules start with digits and are only imported via importlib.
- Work in EPSG:5514. Convert to the runtime local frame (`LOCAL_PROJ`, a Transverse Mercator centred on Old Town Square with true-north axes) only in `14_pack`. `LOCAL_PROJ` lives in `areas.py` and must match `web/src/core/coords.ts`; a test checks this.
- Areas are unions of **whole ZSJ** (built in 01, rules in `areas.Area`): `pilot` = MČ Praha 1 + 2 plus ZSJ of Praha 3/5/7/8 whose representative point is in the pilot bbox (94 ZSJ, 22.7 km²); `city` = all 958 ZSJ; `fixture` = the ZSJ under Old Town Square.

## Source notes (verified 2026-11-28)
- **RÚIAN VFR** (`OB_554782_UKSH`, monthly): no VFR driver in pyogrio's GDAL, but its GML driver reads it. Select the polygon with `sql="SELECT ..., OriginalniHranice FROM StavebniObjekty"` (the default geometry is the definition point). A full Prague read takes ~45 s. Boundaries come from the small RÚIAN Shapefile instead.
- **DMR 4G**: LZW GeoTIFF per SM5 sheet, georeferenced only by `.tfw` (pixel centres). `tifffile` needs `imagecodecs` for LZW (allowed by Smart App Control).
- **IPR Budovy 3D**: Shapefile faces (`TYP` Stena/Strecha/Zakladova deska/Detail, `ID_BUD`) per SM5 sheet; ArcGIS item ids are random, so `pp fetch-index` regenerates `fetch/sm5_sheets.json` (owner-checked). Pilot = 16 sheets, ~1.2 GB.
- **OSM**: Geofabrik `praha` extract, read with the committed `buildings/osmconf.ini` (`:` becomes `_` in tag columns). `ref:ruian:building` gives exact SO joins.
- **OSM (all stages)**: `osm.read()` with the shared `prague_pipeline/osmconf.ini`; add a tag there before using it. GDAL gives no node ids, so 06 rebuilds topology from shared vertices (1e-7°).
- **IPR land use** (`Současný stav využití území`): ArcGIS feature service, paged query per area bbox (`fetch/arcgis.py`), cached as GeoJSON; code names come from the layer metadata. `ZHB`/`ZHV` = courtyards and grounds (garden).
- **06_roads** prunes to one strongly connected component over the read extent, clips to area + 1 km and prunes again (pilot: 3 % of in-area edges lost).
- **14_pack** (M2): the encoders live in `pack/` (binfmt, frame, rings, buildings_pack, lines, water, ground, terrain_tiles, meta, tiles).
  - After any change to the format, run `uv run python tests/fixtures/make_tile_fixture.py`. The web decoder test reads that fixture.
  - Then run `pp build --area pilot --stage 14_pack` (~45 s) and `pp publish --area pilot`.
  - Footways get render widths from `lines.DEFAULT_WIDTH`, because 06 estimates widths from lanes, which only suits drivable ways.
- **PID GTFS** (`https://data.pid.cz/PID_GTFS.zip`, rolling, ~52 MB, CC BY 4.0): all of Central Bohemia, so `10_transit` streams `stop_times.txt` in chunks. Cached in `data/raw/pid_gtfs/`; bump `PID_GTFS_SNAPSHOT` in `fetch/sources.py` to refresh (it also changes the CI cache key).
  - Route types are the basic ones: 0 tram, 1 metro (A, B, C), 2 rail (S/R/L and the P lines on rail), 3 bus, **11 trolleybus** (51-53, 58, 59), **7 funicular** (LD, Petřín), **4 ferry** (P1, P2). Extended types are mapped anyway (`transit/feed.py`).
  - `shape_dist_traveled` is in **km** (stop_times and shapes). Later calendar weeks are sparse (the feed only fully covers ~2 weeks), hence the "normal service" check in `transit/calendar.py`.
  - Pilot: 215 routes, 38k trips, 654 patterns, 1.5k timing profiles; the stage takes ~15 s.
- **Sim globals** (`pack/sim_pack.py`): `network.bin.gz` + `transit.bin.gz` ~1.1 MB gz for the pilot, transit dominated by shape vertices (metro and bridge/tunnel stretches are densified to 10 m). After a format change run `uv run python tests/fixtures/make_sim_fixture.py`.
- **11_demand_assignment** (M4 part 4): the model is in `prague_pipeline/demand/` (constants.py holds every estimate; read the docstrings, not the data). Assignment runs MSA with igraph shortest paths in a spawn pool (`pp.py` and `__main__.py` carry an `if __name__ == "__main__"` guard for that); results do not depend on the worker count. The stage takes ~2 min for the pilot. `pack/sim_flows.py` turns `links.csv` into `macro_flows.bin.gz` (kind 4, ~1 MB budget) and checks the link order against 06. Calibration sections come from `data/curated/traffic_counts.yaml`; `pp stats` prints the share within ±25 % and the worst records, and unmatched records are listed in `calibration.json`.
- **ČSÚ SLDB 2021**: ukaz 3162 = usual residents, `uzemi_cis` 47 = ZSJ, 44 = MČ (rows with blank `pohlavi_cis`). 3 of 958 ZSJ straddle MČ boundaries, so 09 allocates on (ZSJ × MČ) cells (IPF + max-flow controlled rounding).

## Stages (planned order)
| Stage | Output |
|---|---|
| 01_boundaries | Districts, cadastral areas, ZSJ (RÚIAN) |
| 02_terrain | DEM → 10 m runtime grid; 2–5 m corridor for floods |
| 03_buildings | IPR 3D + RÚIAN attributes + OSM tags merged per footprint |
| 04_era_classify | Era, style, confidence and layering flags (see the `facade-kit` skill) |
| 05_facade_params | Per-edge roles, floors, bays, colours, ornament (32-byte record) |
| 06_roads | Simulation graph (one SCC) with lanes, speed, truck restrictions, signals, tram flag; render ways and rail |
| 07_landuse | IPR current land use (full coverage) + OSM land use, shared class ids |
| 08_pois | OSM POIs in 21 categories, de-duplicated, linked to buildings |
| 09_population | Flats × household size, scaled to ZSJ totals |
| 10_transit | Compacted GTFS |
| 11_demand_assignment | Hourly macro flows |
| 12_flood | Depth rasters per stage, with and without barriers |
| 13_air_noise | Air and noise grids |
| 14_pack | `.bin.gz` tiles plus `index.json`, written to `web/public/data/` |

## Invariants (pytest must enforce)
- Population per ZSJ and per municipal district fully inside the area equals the ČSÚ totals exactly (`tests/test_data_invariants.py`, run with `-m data`).
- No building has height ≤ 0. Footprints are valid polygons (`make_valid`). IDs are stable across runs.
- The drivable graph is one strongly connected component after pruning; GTFS stops snap to within 30 m of the network.
- Tile sizes stay within budget (`pp stats` prints them): ≤ 20 MB initial load, ≤ 250 MB total.

## Typical commands
```
uv run pp.py build --area fixture                      # fast end-to-end smoke
uv run pp.py build --area pilot --stage 03_buildings   # one stage (dependencies must exist)
uv run pp.py stats --area pilot
uv run pp.py publish --area pilot                      # copy 14_pack output to web/public/data
uv run python -m pytest -q                             # unit tests (data tests skip if nothing is built)
uv run python -m pytest -m data -q                     # invariants on data/build
uv run pp.py fetch --area pilot --record-checksums     # pin sha256 of new immutable downloads
```
Heavy or long jobs: run them in the background, then report only `pp stats` deltas.
