# Data schemas

The single reference for every file that crosses the pipeline → web boundary. **Update it in the same change as the code.** Claude reads this instead of opening data files.

Status: **draft (M0); pipeline intermediates for stages 01–03 and 06–09 added in M1**. Fields marked _TBD_ are fixed during the milestone that builds them.

## Conventions
- Runtime coordinates are local metres in a Transverse Mercator projection centred on the origin (Old Town Square, WGS84 50.08750 N, 14.42120 E): `+proj=tmerc +lat_0=50.0875 +lon_0=14.4212 +k=1 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs`. Grid north equals true north at the origin; the scale error is negligible within Prague. `x = east`, `z = -north`, `y = up`. The pipeline converts from EPSG:5514 in `14_pack`.
- Tiles are 1000 × 1000 m on a grid anchored at the origin. Tile `(tx, tz)` covers `x ∈ [tx·1000, (tx+1)·1000)`, `z ∈ [tz·1000, (tz+1)·1000)`.
- Within a tile, positions are quantized to `uint16` (step = 1000 / 65535 ≈ 1.5 cm) relative to the tile's minimum corner. Heights are `uint16` decimetres above the tile's base elevation.
- Binary files are little-endian, gzip-compressed (`.bin.gz`), and decompressed in the browser with `DecompressionStream('gzip')`.
- Every binary file starts with: `magic u32 'PRGS'`, `version u16`, `kind u16`, `sectionCount u16`, `reserved u16`, then a section table (`id u16, offset u32, length u32`).

## `web/public/data/index.json`
```jsonc
{
  "version": 1,
  "generated": "2026-11-28T00:00:00Z",
  "area": "pilot",
  "origin": { "lat": 50.0875, "lon": 14.4212, "epsg5514": [/* E, N */] },
  "tiles": [{ "tx": 0, "tz": 0, "lods": [0, 1, 2], "bytes": [0, 0, 0] }],
  "globals": {
    "districts": "districts.json",
    "network": "network.bin.gz",
    "transit": "transit.bin.gz",
    "macroFlows": "macro_flows.bin.gz"
  },
  "attribution": ["© OpenStreetMap contributors (ODbL)", "data base © IPR Praha (CC BY)", "ČÚZK", "ČSÚ", "PID/ROPID"]
}
```

## Tile sections (`tiles/{lod}/{tx}_{tz}.bin.gz`)
| id | Section | Content (_TBD in M1/M2_) |
|---|---|---|
| 1 | buildings | count, ring offsets, quantized footprint vertices, base elev, eave height, ridge height, roof shape id, building id (u32), use class, population (u16), facade record index |
| 2 | facadeRecords | 32-byte records, see below |
| 3 | facadeEdges | per footprint edge: role (street/courtyard/party/exposed_party), frontage length, bay count |
| 4 | roads | polylines with width, lanes, class, surface, bridge/tunnel, tram flag |
| 5 | landuse | polygons with class (park, water, forest, parking, cemetery, sports, industrial…) |
| 6 | trees | points with species group and height |
| 7 | pois | points with category id and reference to the curated id or OSM id |

## Facade record (32 bytes, draft; fixed in M2b)
| offset | type | field |
|---|---|---|
| 0 | u8 | era (E01–E15, T*) |
| 1 | u8 | style_variant |
| 2 | u8 | floors above ground |
| 3 | u8 | ground floor height (dm) |
| 4 | u8 | typical storey height (dm) |
| 5 | u8 | bay width (dm) |
| 6 | u8 | ground floor type (shop, portal, arcade, garage, plain, residential) |
| 7 | u8 | corner type (none, oriel, turret, rounded, chamfer) |
| 8 | u8×3 | wall colour (sRGB) |
| 11 | u8×3 | trim colour |
| 14 | u8×3 | roof colour (from the orthophoto) |
| 17 | u8 | ornament level 0–7 |
| 18 | u8 | renovation (none, restored, insulated_recoloured) |
| 19 | u8 | flags (bit0 roof_mod, bit1 infill, bit2 notable_override, bit3 heritage) |
| 20 | u8 | confidence 0–100 |
| 21 | u8 | facade_era (if it differs from structure era) |
| 22 | u16 | kit module set id |
| 24 | u32 | seed |
| 28 | u32 | building id |

## `districts.json`
_TBD (M1)_: for each municipal district (57) and cadastral area (112): id, names (cs/en), polygon (simplified, local metres), population and year, area, and links to the `districts_econ.yaml` metrics.

## Simulation globals
- `network.bin.gz` _TBD (M4)_: nodes, edges (length, lanes, speed, class, hgv flags, zone ids), turn restrictions, signals.
- `transit.bin.gz` _TBD (M4)_: routes, shapes, stops, trips for representative weekday, Saturday and Sunday.
- `macro_flows.bin.gz` _TBD (M4)_: 24 × edgeCount, flow (u16 veh/h) and speed (u8 km/h).
- Flood, air and noise rasters _TBD (M6/M7)_.

## Pipeline intermediates (`data/build/<area>/<stage>/`, EPSG:5514)
Each stage directory holds `report.json`: stage, area, finished, seconds, counts, warnings, inputs (raw file → sha256 prefix) and outputs (file or `gpkg:layer` → content hash; equal hashes mean identical content). Read them with `pp stats` / `pp inspect <layer> --area A [--columns a,b] [--sort col]`, never directly. Codes are zero-padded strings (ZSJ, MČ and KÚ have 6 digits).

**01_boundaries** writes `boundaries.gpkg`. Every layer holds all of Prague; flags mark the area.

| layer | columns |
|---|---|
| `momc` (57 MČ) | kod, nazev, in_area, complete (≥ 99.9 % of the MČ inside the area) |
| `ku` (112) | kod, nazev, in_area |
| `zsj` (958) | kod, nazev, ku_kod, momc_kod (majority by area), momc_share, n_momc (MČ holding ≥ 1 %), in_area |
| `sop` (22 správní obvody) | kod, nazev |
| `area` | one polygon, the union of whole ZSJ: name, n_zsj |

It also writes `zsj_momc.csv` (zsj, momc, overlap_m2, share).

**02_terrain** writes `dem5.npy` and `dem10.npy` (float32, row 0 = north), plus `dem.json`:
- `grids.{dem5,dem10}` = origin_e, origin_n (outer west/north edges), cell, shape
- crs, vertical_datum (Bpv), sheets
- cell centre: `e = origin_e + (c+0.5)·cell`, `n = origin_n − (r+0.5)·cell`
- source: ČÚZK DMR 4G. Over the Vltava it gives the interpolated river bed, not the water surface.

**03_buildings** writes `buildings.gpkg`, layer `buildings`: one 2D (Multi)Polygon per building, sorted by building_id.

| column | meaning |
|---|---|
| building_id | u32, stable: IPR `ID_BUD`, or 2³¹ \| crc31(`ruian:<SO kód>`) for buildings without IPR 3D |
| source | `ipr3d` (IPR Budovy 3D, model 2020) or `ruian` (SO with no IPR building, mostly built after 2020) |
| ipr_id, footprint_from | IPR ID_BUD; footprint from `base` slabs, projected `roof` faces, or the `ruian` polygon |
| base_elev | m Bpv (IPR base slab, else DEM) |
| eave_h, ridge_h | m above base (IPR roof faces; for `ruian` buildings: floors × 3.2 m, + 3.5 m if pitched) |
| height_source, estimate | `ipr3d` / `floors` / `default`; estimate = true for every `ruian` building (the UI must say so) |
| roof_shape, roof_shape_name, roof_source | 0 unknown, 1 flat, 2 gabled, 3 hipped, 4 pyramidal, 5 mansard, 6 shed, 7 dome, 8 complex; from `ipr3d` faces, `podlaznosti` or `osm` |
| floors, floors_ruian, floors_ipr, floors_total_ipr | best floor count; RÚIAN PocetPodlazi; IPR Podlažnosti (above ground / total) |
| roof_code_ipr, new_building_ipr | IPR Podlažnosti `strecha` (1 pitched, 3 flat, 4 atypical, 5 dome) and `nova_budova` |
| flats, floor_area, built_area | sums over the building's RÚIAN SO |
| completion_year, construction_code, use_code, heating_code, elevator_code, so_type_code | from the primary SO (largest overlap); names in `codes.csv` |
| residential | use is bytový / rodinný dům / k bydlení, or flats > 0 |
| so_count, so_kods, primary_so | matched RÚIAN SO (`;`-separated kódy) |
| momc_kod, zsj_kod, ku_kod | MČ from the SO's MomcKod (else spatial); ZSJ and KÚ from the building's representative point |
| osm_id, name, wikidata, osm_building, start_date, heritage, architect, osm_roof_shape, osm_building_levels, osm_height | best OSM match (by `ref:ruian:building`, else ≥ 50 % overlap). **ODbL** |
| footprint_m2 | footprint area |

The same file has layer `roof_faces`: PolygonZ (absolute Z, Bpv) with building_id, slope_deg, aspect_deg (downslope, clockwise from grid north) and area_m2. The stage also writes `codes.csv` (list, kod, nazev, popis, zkraceny_nazev, zacatek_platnosti, konec_platnosti): the ČÚZK code lists for the code columns.

**06_roads** writes `roads.gpkg`. Everything in it is OSM-derived (**ODbL**).

| layer | columns |
|---|---|
| `edges` | Directed simulation graph, LineString in the u → v direction; one strongly connected component (tested). Columns: edge_id (stable u31), u, v (node_id), highway, class_id (1 motorway, 2 trunk, 3 primary, 4 secondary, 5 tertiary, 6 unclassified/road, 7 residential, 8 living_street, 9 service), link, name, ref, oneway (1 = u → v only, 0 = both; OSM `oneway=-1` is reversed), length_m, speed_mps, speed_source (`tag` or `default`: Czech urban 50 km/h, motorway 80, living street 20, service 30 as an estimate), lanes_fwd, lanes_bwd, lanes_estimate, width_m, width_estimate, hgv (0 allowed/unknown, 1 destination/delivery only, 2 no), maxweight_t, maxheight_m, bridge, tunnel, layer, surface, tram (≥ 50 % of the edge within 4 m of a tram track), osm_ways (`;`-separated), segments (OSM pieces merged through degree-2 nodes) |
| `nodes` | node_id (stable u31 from the OSM vertex), degree, signals (`highway=traffic_signals`), Point |
| `ways` | Every OSM highway line within the area + 100 m, for rendering: osm_id, highway, name, drivable, area, width_m, width_estimate, bridge, tunnel, layer, surface |
| `rail` | rail, tram, subway, light_rail, funicular, narrow_gauge, monorail: osm_id, railway, name, service, bridge, tunnel, layer |

The graph extent is the area + 1 km. Not in M1: turn restrictions and lane connectivity (M4), and the Prague truck-ban zone (a curated fact, M5).

**07_landuse** writes `landuse.gpkg`, clipped to the area + 100 m. Shared class ids (`kind`):

| id | kind | id | kind | id | kind |
|---|---|---|---|---|---|
| 0 | unknown | 10 | road | 20 | allotments |
| 1 | residential | 11 | pedestrian | 21 | cemetery |
| 2 | commercial | 12 | path | 22 | sports |
| 3 | civic | 13 | parking | 23 | farmland |
| 4 | education | 14 | water | 24 | orchard_vineyard |
| 5 | health | 15 | park | 25 | wetland |
| 6 | industrial | 16 | forest | 26 | brownfield |
| 7 | utility | 17 | trees | 27 | construction |
| 8 | transport | 18 | grass | 28 | airport |
| 9 | railway | 19 | garden | 29 | quarry_landfill |

| layer | columns |
|---|---|
| `landuse` | IPR "Současný stav využití území", which covers the whole area. Columns: ipr_id, kind, class_id, ipr_code (e.g. `BD`, `RPU`, `VPN`), ipr_name, access (`public`, `public_restricted`, `closed`, `purpose`, `private`, `unknown`), overlay (IPR `forma`: bridge, tunnel, underground level…; null = ground level), ground, area_m2 |
| `osm_landuse` | OSM polygons: osm_id, kind, class_id, tag (`key=value` that matched), name, wikidata, access, area_m2. **ODbL** |

**08_pois** writes `pois.gpkg`, layer `pois`: Points (node, or a polygon's representative point) inside the area. **ODbL**.
- Columns: poi_id (stable u31 from osm_id), category_id, category, subtype (`key=value`), name, osm_id, merged_osm_ids, wikidata, operator, access, source_geom (`point`/`polygon`), area_m2, building_id (03 building containing it, nullable).
- Categories: 1 pt_stop, 2 education, 3 health, 4 pharmacy, 5 police, 6 fire_station, 7 ambulance, 8 government, 9 post, 10 social, 11 worship, 12 culture, 13 attraction, 14 lodging, 15 food_drink, 16 shop_food, 17 shop, 18 pool, 19 sports, 20 fuel, 21 bank.
- Duplicates are merged: a node inside a polygon of the same category, or same-category features with the same name within 30 m (80 m for PT stops).

**09_population** writes three tables:
- `population.csv`: building_id, population (persons, int), zsj_kod, momc_kod, weight_source (`flats`, `floor_area`, `residential_volume`, `any_volume`, `none`)
- `zsj_check.csv`: zsj, census, allocated, diff, buildings, weight_source. **diff must be 0 everywhere.**
- `momc_check.csv`: momc, name, complete, census, allocated, diff (enforced only where complete)

## Curated YAML
Schemas are defined in `.claude/skills/curate-facts/SKILL.md`.
