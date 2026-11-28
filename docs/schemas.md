# Data schemas

The single reference for every file that crosses the pipeline → web boundary. **Update it in the same change as the code.** Claude reads this instead of opening data files.

Status: **draft (M0)**. Fields marked _TBD_ are fixed during the milestone that builds them.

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

## Curated YAML
Schemas are defined in `.claude/skills/curate-facts/SKILL.md`.
