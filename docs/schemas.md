# Data schemas

The single reference for every file that crosses the pipeline → web boundary. **Update it in the same change as the code.** Claude reads this instead of opening data files.

Status: **runtime tiles fixed in M2 (format 1)**. Pipeline intermediates for stages 01–03 and 06–09 were added in M1. Fields marked _TBD_ are fixed during the milestone that builds them.

## Conventions
- **Scene frame:**
  - Horizontal: local metres in a Transverse Mercator projection centred on the origin (Old Town Square, WGS84 50.08750 N, 14.42120 E): `+proj=tmerc +lat_0=50.0875 +lon_0=14.4212 +k=1 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs`. Grid north equals true north at the origin.
  - Axes: `x = east`, `z = -north`, and **`y` = elevation in metres Bpv** (absolute). Camera bookmarks use the same frame.
  - The pipeline converts from EPSG:5514 in `14_pack` (`pack/frame.py`). Because z points south, a ring that is counter-clockwise in (east, north) is clockwise in (x, z). Consumers must compute orientation themselves (signed area) and never rely on it.
- **Tiles:** 1000 × 1000 m on a grid anchored at the origin. Tile `(tx, tz)` covers `x ∈ [1000·tx, 1000·(tx+1))` and `z ∈ [1000·tz, 1000·(tz+1))`. Each tile has three LOD files.
- **Quantization:**
  - Positions are `u16` steps of **1/32 m** from the tile's box origin `(1000·tx − 500, 1000·tz − 500)`. The box spans 2000 m (64,000 steps), so features may overhang the tile by up to 500 m.
  - All tiles share one global lattice, so a vertex shared by two tiles decodes to the same value: `x = boxX + q / 32`.
  - Heights are `u16` **centimetres** above the tile's integer-metre `baseElev`: `y = baseElev + q / 100`.
- **Compression:** files are little-endian and gzip-compressed (mtime 0, so deterministic). The browser decompresses with `DecompressionStream('gzip')`, but only when the bytes start with the gzip magic `1f 8b`. A server may already have removed the gzip layer via `Content-Encoding`.

## Binary container (`pack/binfmt.py`, `web/src/data/decode.ts`)
- **Header** (12 bytes): `magic 'PRGS'` (4 bytes), `version u16` = 1, `kind u16` (1 = tile), `sectionCount u16`, `reserved u16`.
- **Section table:** `id u16, offset u32, length u32` (10 bytes each), followed by sections that each start on a 4-byte boundary.
- **Section:** `arrayCount u32`, then for each array:
  - an 8-byte array header: `dtype u8` (1 u8, 2 u16, 3 u32, 4 i16, 5 i32, 6 f32), `flags u8`, `stride u8`, `reserved u8`, `count u32`;
  - `count` elements, padded to 4 bytes.
- **Delta coding:** `flags` bit 0 means the array is delta-coded. Element `i` stores `(v[i] − v[i − stride]) mod 2^bits`, so decoding is a running sum per component. Signed arrays (i16, i32) are coded on their two's-complement bits (same width), so negative values and wrap-around work.
- The tables below list each section's arrays in order. "Δs" means delta-coded with stride s.

## Tile sections (`tiles/{lod}/{tx}_{tz}.bin.gz`)
| id | section | arrays (in order) |
|---|---|---|
| 0 | meta | i32 `[tx, tz, lod, baseElev]` · f32 `[boxX, boxZ, step (1/32), tileSize]` |
| 1 | buildings | see below |
| 2 | facadeRecords | u8 rec[32·N] (Facade record, below) |
| 3 | facadeEdges | u8 edge[4·V]: per footprint vertex (the edge to the next vertex of its ring, same order as section 1 `xz`): role (bits 0–2: 1 street, 2 courtyard, 3 open, 4 party) \| corner (bit 3), bays, ground-floor type (street edges only), entrance bay + 1 (0 = none; every building has one on its longest street edge: the centre bay of a carriage portal, a seeded bay otherwise, an estimate) |
| 4 | lines | u8 kind[L] (0 road, 1 rail, 2 road tunnel, 3 rail tunnel: underground paths with heights interpolated between the graded mouths, not drawn; for the vehicles of later milestones; 4 wall: cls = height in ¼ m, width = thickness; 5 slab: the closed outline (first point not repeated) of one deck under a multi-track railway bridge, the union of its track decks with gaps up to 7 m closed, with heights, in the tile of its centroid, LOD 0 and 1, `pack/slabs.py`; cls 1: bare ground inside one road deck's outline (a hole under 2000 m², the island between slip lanes at a bridgehead, a gap up to 3 m between lanes; ≥ 1 m², ≥ 0.3 m thick on average, holes in it split into triangles), paved at the deck's level and drawn in road colour, `pack/deck_outline.py`; 6 terrain step: a retaining wall between ground at two levels, upper side on the left of travel ((b − a) × (p − a) > 0 in x, z), no heights: the renderer cuts the terrain cells it crosses from edge to edge, each side keeps its own corners' heights and a wall closes the gap; from line pairs side by side ≥ 2 m apart in height with less than 1.2 × that between their edges, and OSM `barrier=retaining_wall`; cut where a ground road, path or track crosses and the wall there rises at most 6 m (paths up to the wall limit: stairs); pieces of one wall up to 50 m apart are joined where the DEM shows the wall going on through the gap, up to 80 m where a bridge deck passes over the gap (the wall goes on under it); at a free end the wall's top comes down to its foot over the last cell, the foot stays level; the terrain cells within 1.5 cells of the upper edge take the wall top exactly, so the coping runs flat; in every tile it reaches with a two-cell margin, LOD 0 and 1, `pack/steps.py`; 7 railing outline: the railing or parapet along the outer edge of one whole bridge deck (the union of the decks side by side at one level, `pack/deck_outline.py`), deck on the left of travel (cross > 0, like steps), cls 0 parapet wall where the deck stands clear of the ground, 1 railing (0.15 × 1.0 m) where it is within 1.2 m of the ground or a ground line beside it, with heights, cut per tile) · u8 cls[L] · u8 flags[L] (bit0 bridge, bit1 has heights, bit2 drivable, bit3 portal at the start, bit4 portal at the end: the run meets a tunnel ≥ 60 m long, for roads of class ≤ 5 and rail; neighbouring mouths share one portal; bit5/bit6 no parapet on the left/right deck edge (since 2026-12-08 set on every deck: the kind 7 outline carries the railings; decks side by side within 1.5 m in height share one blended surface level), bit7 deck lying inside a wider deck (tram tracks on a road bridge: surface only). Sidewalk decks within 4 m of a road or rail deck are merged into it (wider deck)) · u8 width[L] (¼ m) · u16 vertCount[L] · u16 xz[2V] Δ2 · u16 heights Δ1 (cm, only for lines with bit1, in line order) |
| 5 | landuse | u32 `[size]` · u8 class[size²] (row-major; row r covers z ∈ [z0 + r·1000/size, …), so row 0 is the northern edge; 255 = no data / outside the area; in LOD 1 and 2 tiles class 30 = tree canopy: pixels at least half under the crowns of the tile's trees, crown radius 0.2 × height (conifers 0.15, at least 2 m), drawn at 256² and pooled, never on water; class 31 = under a drawn water piece (section 9), which the renderer makes see-through on the terrain so it ends exactly at the shore, closed by quay walls; class 32 = OSM landuse=vineyard painted over IPR's orchard class, drawn with planted rows) |
| 6 | trees | u16 xz[2T] Δ2 · u8 height[T] (½ m) · u8 flags[T] (bit0 conifer, bit1 estimated, bit2 fruit tree: IPR kod_drevin 3); LOD 0 and 1 (the renderer fades trees out at the tier's tree distance) |
| 7 | pois | _reserved_ (POIs are in `search.json.gz` and `attrs/`) |
| 8 | terrain | u32 `[n, cell_cm]` · u16 h[(n+2)²] Δ1 (cm) |
| 9 | water | u16 polyRings[P] · u16 ringVerts[R] · u16 xz[2V] Δ2 · u16 level[P] (cm) |

**Terrain:**
- A LOD with cell size c has n = 1000/c + 1 vertices per side: c = 5 m at LOD 0 (10 m before 2026-12-07), 20 m at LOD 1, 50 m at LOD 2.
- The grid includes a one-cell border, so it holds `(n+2)²` samples. Sample (i, j), for i, j ∈ [−1, n], sits at `x = 1000·tx + i·c`, `z = 1000·tz + j·c`, stored row-major over j, then i.
- Heights are bilinear from the 2 m DEM (ČÚZK DMR 5G). Terrain inside water pieces is carved 1 m below the water level.

**Lines:**
- Classes. Roads (kind 0): 1 motorway, 2 trunk, 3 primary, 4 secondary, 5 tertiary, 6 unclassified/road, 7 residential, 8 living_street, 9 service, 10 pedestrian, 11 footway, 12 cycleway, 13 path, 14 steps, 15 track, 16 other. `_link` maps to its base class. Rail (kind 1): 1 rail, 2 tram, 3 subway, 4 light_rail, 5 funicular, 6 narrow_gauge, 7 monorail.
- Tunnels and `area=yes` ways are left out.
- Lines are densified to the LOD's terrain cell. Each segment belongs to the tile holding its midpoint, so a run reaches at most one cell past the tile edge.
- Ground-level lines carry no heights: the renderer drapes them on the tile's terrain triangles.
- Bridges are kept at every LOD whatever their road class (a footbridge seen from afar is a landmark).
- Bridge heights are interpolated (inverse distance) between the land ends of each connected bridge group, at least 0.5 m above the DEM. Decks join a group where they share an end vertex, or where they run side by side (parallel, within 2 m edge to edge) **on the same OSM `layer`** (a footbridge on the valley floor under the Nusle bridge, layer 1 under 2, used to join its group and pull the deck 30 m down).
- **IPR bridge model (`pack/deck_surface.py`):** each deck line (not slab groups, not hung decks) is sampled every 5 m against the near-level faces of IPR **Mosty 3D** (slope ≤ 0.25, at least 1.2 m wide, so parapet tops drop out). At each sample the highest face within [estimate − 8 m, estimate + 6 m] is the deck top; the correction (IPR − estimate) is smoothed (running median of 5), pinned to 0 at the group's land ends and interpolated along the line. Lines with fewer than 3 hits or under 20 % cover keep the land-end interpolation. Counters `ipr_bridges_3d` and `deck_fit` in the 14_pack report; `pp deck-profile <osm id or name>` prints DEM, packed deck and IPR deck along one way.
- **Hung decks:** a bridge deck of a lower OSM layer lying at least 80 % inside a wider deck of a higher layer, whose own land-end height is within 12 m of that deck, hangs under it: its height is the host deck's minus 6.5 m (estimate; Metro C inside the Nusle bridge box girder). It keeps `FLAG_DECK_INSIDE`. Things standing on bridges (landmarks, statues) use the top deck. Counter `deck_hung`.
- Kept per LOD. Roads: LOD 0 all, LOD 1 class ≤ 8, LOD 2 class ≤ 4. Rail: LOD 0 and 1 all, LOD 2 `rail` only.
- Simplification tolerance: 0 / 1 / 4 m.

**Water:**
- Polygons come from IPR and OSM water, dissolved and clipped to the tile square. A polygon's first ring is its exterior; the rest are holes.
- Each piece has one level: the 10th percentile of the DEM inside it. The bare-earth DEM interpolates across the river, so this is an approximation, and weirs can show as steps at tile edges.

**Buildings (section 1).** Records are in building-id order. Buildings are assigned to the tile holding their representative point.

| # | array | meaning |
|---|---|---|
| 0 | u32 id[N] | `building_id` (03_buildings) |
| 1 | u8 flags[N] | bit0 height estimate (RÚIAN), bit1 residential, bit2 has roof faces at this LOD, bit3 heritage, bit4 named, bit5 cap (flat cap over the footprint at roofMin), bit6 landmark hide (a landmark model replaces the building: no massing, no kits), bit7 landmark clip (a landmark part rises out of it: massing faces inside the part's clip circle above its base are dropped, no kits) |
| 2 | u8 roofShape[N] | 03 roof shape id |
| 3 | u8 useClass[N] | 0 unknown, 1 residential, 2 commercial, 3 civic, 4 industrial, 5 transport, 6 mixed, 7 other (`pack/classes.py`) |
| 4 | u8 floors[N] | |
| 5 | u16 population[N] | 09 allocation (always an estimate in the UI) |
| 6 | u16 flats[N] | |
| 7–10 | u16 wallBottom, roofMin, eave, ridge [N] | cm above baseElev |
| 11 | u16 rings[N] | footprint ring count per building |
| 12 | u8 hole[R] | 0 = exterior (starts a polygon), 1 = hole of the preceding exterior |
| 13 | u16 ringVerts[R] | open rings (no closing vertex) |
| 14 | u16 xz[2V] Δ2 | footprint vertices |
| 15 | u16 faces[N] | roof faces per building |
| 16 | u16 faceRings[F] | rings per face (first = exterior) |
| 17 | u16 faceRingVerts[FR] | |
| 18 | u16 xzy[3FV] Δ3 | roof-face vertices (x, z lattice; y cm) |

- **Walls are not stored.** The renderer builds them in three parts:
  - footprint edges, extruded from `wallBottom` (the lowest of `base_elev`, the DEM at the footprint corners and the LOD 0 drawn ground along its edges every 5 m — graded, terraced, cut at terrain steps like the renderer, `pack/drawn_ground.py` — minus a 0.5 m skirt; data check `tests/test_data_ground.py`) up to `roofMin` (the lowest roof-face vertex at this LOD, or the eave if there are no faces);
  - a wall under every roof-face edge used by only one face of the building (exact match on quantized values), down to `roofMin`;
  - a cap at `roofMin` when bit5 is set.
- **Windowed walls that are not footprint edges** (renderer edge role 6, never stored): upper walls with a level top more than 2.4 m above `roofMin` (stepped volumes), and LOD2 roof faces steeper than ~80° (facades modelled as roof faces; 66–80° mansard slopes stay roof). They get bays from the record's bay width and keep the storey grid above the recorded top floor. Sloped-top upper walls stay blank gables (role 5). Such a wall rising more than max(8 m, 0.6 × body height) above `roofMin` and at most 14 m wide belongs to a tower (role 7: a few small openings, no storey grid). Steep faces that narrow to a point (top fifth under 35 % of the bottom fifth, not truly vertical) stay roofs (spires, helmets). Steep faces are emitted with both windings (`worker/steep.ts`), because their outside cannot be told reliably.
- **LOD 0:** full footprints and all roof faces.
- **LOD 1:** footprints simplified 0.5 m; buildings < 15 m² dropped; roof faces < 4 m² dropped, and holes < 25 m² inside faces filled.
- **LOD 2:** footprints simplified 2 m; buildings < 60 m² dropped; no faces; `roofMin` = (roofMin + ridge)/2 (flat prisms).
- **Indexing:** the per-building order is the hook for M2b. Building index i at a LOD addresses the same building in every per-building array, and the renderer's building record texture uses it too. Attributes are keyed by building id, never by index, because LODs drop buildings.

## `web/public/data/index.json`
```jsonc
{
  "version": 1, "format": 1, "area": "pilot",
  "origin": { "lat": 50.0875, "lon": 14.4212, "epsg5514": [E, N] },
  "tileSize": 1000, "lodDistances": [1500, 6000],
  "bounds": { "minX", "minZ", "maxX", "maxZ" },          // area polygon, scene metres
  "elevation": { "min", "max" },
  "start": { "x", "z", "distance", "heading", "pitch" }, // heading: compass degrees of the view
  "tiles": [{ "tx", "tz", "lods": [0,1,2], "bytes": [b0,b1,b2], "buildings": [n0,n1,n2],
              "minY", "maxY", "groundMinY", "attrBytes" }],
  "tilePath": "tiles/{lod}/{tx}_{tz}.bin.gz", "attrPath": "attrs/{tx}_{tz}.json.gz",
  "globals": { "districts": "districts.json", "codes": "codes.json", "search": "search.json.gz",
               "landmarks": "landmarks.json", "wallGates": "wallGates.json", "entrances": "entrances.json",
               "passages": "passages.json" },
  "attribution": ["© OpenStreetMap contributors (ODbL)", "data base © IPR Praha (CC BY 4.0)", …],
  "content": "<hash of all tiles>"
}
```

## `districts.json`
`{ version, censusYear, area: { rings, zsj }, momc: [...], ku: [...], zsj: [...], water: [ring…] }`
- MČ and KÚ entries: kod, name, complete (≥ 99.9 % inside the area), areaKm2, areaPopulation (sum of the area's ZSJ), label [x, z], rings (simplified 5 m).
- MČ entries also have `censusPopulation` when the census row is known.
- ZSJ entries: kod, name, ku, momc, population (census), label.
- Rings are flat `[x0, z0, x1, z1, …]` arrays, rounded to 0.1 m.
- `water` holds the bodies ≥ 0.5 ha, simplified 10 m, for the minimap.

## `search.json.gz`
`{ version, fields: [name, kind, x, z, category, building, area, label], entries: [[…], …] }`
- kind: 0 MČ, 1 KÚ, 2 ZSJ, 3 street, 4 POI.
- Streets are grouped by name. Same-name ways more than 250 m apart become separate entries, each placed on its own line.
- POIs: category = 08 category id, building = the containing building id (0 = none), area = m² of a place mapped as an area (0 for points; ranks a mall above a pharmacy named after it), label = subtype label (`mall`, `department_store`, or empty). **ODbL** for streets and POIs.

## `codes.json`
`{ use, construction, heating, elevator, soType }`: each maps a RÚIAN code (as a string) to its Czech name from 03's `codes.csv`.

## `attrs/{tx}_{tz}.json.gz`
`{ version, fields, rows }`: one row per building of the tile, in LOD 0 order.
- Fields: id, name, source, use, construction, heating, elevator, year, floors, floorsRuian, floorsIpr, flats, floorArea, footprint, baseElev, eave, ridge, heightSource, estimate, roof, roofSource, population, weightSource, momc, ku, zsj, osm, wikidata, heritage, architect, startDate, osmBuilding, pois, yearPeriod, era, eraLikely, variant, typology, confidence, evidence, structureEra, infill, roofMod, renovation, notable, wdQid, landmark.
- `landmark` is the id of the landmark model that replaces or clips the building (`landmarks.json`), else null; the info panel then says the shape is a landmark model, not drawn from the era rules.
- `yearPeriod` is `[lo, hi]` when the RÚIAN year is a census-period placeholder (1919, 1945, 1960 … 2011; lo = 900 for "up to 1919"), else null. The UI must then show the period, not the year.
- `pois` holds `[name, category, kind]` triples, places mapped as areas first (largest first), then the rest by category and name; `kind` labels a few OSM subtypes (`mall`, `department_store`) and is null otherwise. A building without a name takes the name of the largest named place mapped as an area in it.
- Missing values are `null`. Loaded on demand by the info panel.

## `landmarks.json` (`prague_pipeline/landmarks/`, `web/src/render/landmarks/generators/`)
`{ version: 2, landmarks: [...], clips: { "<building id>": [[x, z, r, y, half w, half d, azimuth, sides, top], …] } }`, from `data/curated/landmark_models*.yaml`. The record schema and the part types are specified in `docs/landmark-models.md`.
- Landmark: id, kind, name {cs, en}, x, z (scene), ground (absolute m: lowest base of its buildings, else the terrain), height (m above ground), colours {wall, roof, trim} (sRGB, estimates), materials, window, estimate (any number of the record is an estimate), parts, pick `[building id, tx, tz]` (the building the model answers picking for; id −1 when it has none, e.g. a statue).
- Part: `type` (tower, lattice, hall, facade, portico, statue, parapet, tv-tower, dancing-house; missing = tower), name, y0 (absolute start), optional colours. Placed types carry x, z, plan, w, d, az; towers also r (clip radius), roof, bodyTop, roofTop, lanternTop, gallery, waist, turrets, turretTop/Bottom/D, spirelets, stages, drum, passage, platforms, profile, tubes, pods, extra, openings, fromGround, bottom. Halls: roof, bodyTop, roofTop, apse `[diameter, top]`, windows `[rows, per side, shape]`. Facades: x0, z0, x1, z1 (the wall line snapped to the building, 0.15 m proud), nx, nz (outward normal), base, eave, storeys, bays, ground, window, order, attic, risalit, pediment, gable. Porticos: columns, colH, base, pedimentH, style. Statues: form, plinthH, figure. Parapets: statues `[[x, z, nx, nz, deck y], …]`, pedestalH, statueH, parapetH.
- Building handling: replace kinds (lattice, TV and gate towers) hide the matched building; a tower hides any building with ≥ 60 % of its footprint inside its circle (half the plan diagonal + 1 m) and clips the others it overlaps above its base (`clips`, y = base − 0.3 m: only faces wholly inside the circle in plan are dropped); a hall hides buildings ≥ 60 % inside its rectangle; facades, porticos, statues and parapets never hide or clip.
- The web draws every model in three meshes (main; near detail dissolving out between 450 and 850 m; far shell dissolving in), so no detail pops.

## `wallGates.json`, `entrances.json` and other 14_pack geometry fixes (`pack/wall_gates.py`, `pack/entrances.py`, `pack/extras.py`)
All coordinates are scene metres (x east, z = -north); `a` is an angle `atan2(dz, dx)` in scene x/z, radians.

**`wallGates.json`** `{ version: 1, fields: ["x","z","y","a","w","h","t"], gates: [[x, z, y, a, w, h, t], …] }` (ODbL). One gate per opening cut into a wall (kind 4 lines, `pack/walls.py`) where a road, footway or path (06 `ways`, not on a bridge or in a tunnel; sidewalk and crossing ways skipped; a way running along the wall is no crossing) crosses it. `x, z` = centre of the opening on the wall line, `y` = ground there (m Bpv), `a` = direction of the wall at that point (the opening's long axis, so the arch faces `a ± 90°`), `w` = opening width along the wall (way width + 1 m, at least 3 m for paths, at most 14 m; openings closer than 0.5 m merge into one), `h` = wall height (m; city walls 8 m unless tagged), `t` = wall thickness (m). The wall lines in the tiles already have the opening cut out (pieces shorter than 2 m dropped). Wall parts deeper than 0.5 m inside a building footprint are cut out too. The renderer (`wall-line.ts`) stands each wall on the higher ground beside it, its top at that ground's mean over ±10 m along the wall plus the height, never less than 0.6 × the height over the ground at any point (the 5 m terrain grid made the Vyšehrad and Castle tops hump).

**`passages.json`** `{ version: 1, fields: ["x","z","a","w","h"], passages: [[x, z, a, w, h], …] }` (ODbL + IPR; `pack/passages.py`). One opening per building that a ground road, rail or path really runs through. `x, z` = centre of the opening, `a` = direction of the line through it (`atan2(dz, dx)`), `w` = opening width across the line (line width + 2 × 0.5 m), `h` = crown height above the building's wall bottom. A line counts as running through a building when its corridor (half width + 0.5 m) inside the footprint holds a circle ≥ 2.5 m across **and** enters through a free facade (the outline of the union of all footprints) along ≥ 2.5 m at more than 30° to the line; otherwise the overlap is a mapping offset ("grazing": a sidewalk drawn inside a row of facades) and nothing is cut. Lines ending at another line are extended 3 m there (OSM often stops a way at the facade of its archway). The crown is the line's top plus 5.0 m clearance for rail, 4.2 m for roads and 3.0 m for paths, at most the eave − 1.5 m; with less than 2.5 m left the building keeps a 0.4 m canopy roof when that still clears 2.2 m, else it is too low and stays. Passages of one building that overlap by at least half the narrower merge, and parallel passages within 30 m share the lowest crown (two houses meeting over a street get two tunnels side by side of one height). The web cuts them with the edit-passage cutter (`render/worker/passage.ts`); facade kit pieces (sills, hoods, piers, door frames, bands) are cut round each opening up to its crown and kept everywhere else on the building (`kits/kit-out.ts` `holes`), and `entrances.json` drops doors reaching into an opening (`passages.openings`: the line through the building ± w/2, 1 m out of its facades; counter `entrances.in_passage`).

**Barriers across lines (`pack/crossings.py`).** A wall (kind 4) or terrain step (kind 6) lying inside a ground road, rail or path corridor (half width − 0.3 m) and running mostly across it (less than 85 % of its length along the line) is cut back to the corridor edge plus 0.5 m (walls; pieces under 2 m dropped) or cut out (steps). Walls along a kerb stay. Lines on bridge decks and in tunnels do not cut, so parapets on a deck over a street stay.

**Short decks (`pack/overpass.py`).** Before bridge heights: a ground road or rail crossing a cutting at least 3 m deep (DEM on both sides of the lower line's corridor at half width + 6 m, the lower line level within 1.5 m) becomes a deck over the lower corridor + 2 m each side (OSM layer + 1); and a bridge deck whose land end lies over a lower ground line (the lowest DEM along it within ±10 m at least 3 m below the land end, as where the Letná embankment road leaves its tunnel under the Čechův most bridgehead) continues as a deck along the ground lines leaving that end until they are 2 m clear of the lower corridor. A lower line whose nearer end lies within 15 m of the land end with its DEM less than 3 m below it (`overpass.AT_GRADE_M`, `RISE_M`) starts at the bridgehead's level: a junction there, not an underpass, so no deck (the tracks at the Štefánikův most bridgehead sank under a deck).

**Even grades and terraces (pack/flatten.py, pack/steps.py, pack/underpass.py).** The graded profile of a road of class ≤ 7 (not tracks: they keep 60 m smoothing) becomes the taut string through ±1.0 m around it with both end heights fixed: a hump or dip lower than 1 m between two level stretches becomes the straight line from its start height to its end height; where the string touches the band's edge (a crest or underpass taller than 1 m) that stretch keeps its profile out to where the string meets it again (counter `profile_humps_flattened`). A road lowered under a deck for clearance is lowered only by up to 1.5 m within 25 m of the deck's land ends (`underpass.NEAR_END_MAX_M`, `LAND_NEAR_M`), so a junction at a bridgehead is not dug out. Terrace beside a step: a vertex reading at the other side's level (within 30 % of the step height) takes that side, unless the line that graded it — the nearest graded road, track or path within 30 m by distance from its edge — runs on the other side of the wall. Inside a line's own band (tracks: half width + 0.5 m; roads and paths: at least 0.5 m inside the half width, so a path along a wall top does not claim the far side) a vertex takes the wall level nearest that line's graded height. The terrace never lowers the upper side nor raises the lower side: it only removes the slope the DEM smears across the wall; it tapers out over the last cell (≥ 5 m) at each free end (no other step within 3 m: a corner or joint does not taper, or the two tapers notched the wall), so the uncut cell past a wall's end is no tent. Wall pieces from OSM and from line pairs are joined across sources when one heads on from the other's end within 14 m, or starts up to 6 m behind it (its overlapping points dropped). A road, path or track cuts a step only where it reaches more than 0.75 m onto both sides of it: a path ending at the wall top or running along it does not.

**Steps against the grid (pack/step_grid.py, render/worker/terrain-steps.ts).** A step line passing within 0.35 m of a LOD 0 grid vertex (multiples of 5 m) gets a point 0.35 m to the upper side of the vertex (after the 1 m simplification, which used to run at tiling and moved lines back over vertices), so the vertex lies plainly on the lower side and no uncut cell touches the line at a corner (counter `moved_off_grid_vertices`). A cell two steps cross is cut along the first one in the tile (the renderer and `pack/drawn_ground.py` agree); it used to stay uncut and slope from the foot to the top. The cut behind a tunnel headwall is also cut where a ground road or path crosses it. 14_pack writes the planned walls (x, z, top, bottom) to `data/build/<area>/14_pack/steps.json` (not published) for the data checks in `tests/test_data_walls.py`: walls drawn under 30 % of their planned height, walls that stop and go on within 14 m with no ground line crossing between, grid vertices within 0.25 m of a drawn step, tents (an uncut cell beside a wall spanning its foot to its top), and 1 m jumps over 0.8 m along ground roads and paths.

**Walls at a line's edge (pack/edge_walls.py).** A third step source, after the line pairs and the OSM walls: a retaining wall under a hill that rises straight from a street or track, with no line on its top and none mapped (nábřeží Edvarda Beneše under the Letná slope). Every graded road up to service ways (class ≤ 9) and every track is probed on both sides every 4 m: the DEM every metre out to 16 m past its edge. A wall stands at the foot of a 4 m run where both hold. First, the run starts within 4 m of the edge and climbs at least 3 m (steeper than a 1:1.5 bank, which climbs 2.7 m); with no rise near the edge, a run starting up to 12 m out that climbs 6 m also counts (the 18 m wall east of the main station's track field stands 10–11 m off its service way). Second, the run's foot lies at most 1.5 m above the line's profile. The wall's bottom is the profile; its top is the DEM where the climb eases below 0.75 per metre, capped 20 m above the bottom. A wall found goes on through samples climbing 2 m (a run needs three sheer samples). Only rises; points inside another line's band or within 8 m of a step already found are dropped; of copies found by several lines (the road and the tracks on it) the nearest line's is kept. Source `edge` in `steps.json`, counter `from_line_edges`.

**Tunnel approach walls (pack/approach.py).** A fourth step source (`steps.json` source `approach`): for every portal whose graded line of its own kind ends at the mouth, a wall on each side at the opening's edge + 0.3 m (none on the side of another mouth within 25 m), from 6 m behind the headwall (top = bottom = the headwall top) out along the line while the DEM 3 m outside stays 0.5 m over the track's graded profile (at most 90 m); top = that ground, bottom = the profile. Other steps in the approach corridor are dropped. A portal walled on both sides keeps its trench inside the walls, and the ground between the walls past the 14 m trench, then the track's own band on to 90 m, is set to the profile (`portals._floor`, before the trenches; each side out to its approach wall's final step line after the grid clearance, `Portal.wall_lines`). A graded line entering the same mouth moves that side's wall out past its edge (at most 6 m past the opening). Where several graded lines of the portal's kind enter it, walls, corridor and floor follow the portal's centre line (the line shifted by its offset at the mouth). Headwall steps (`portal`) run on 6 m past each side (at the wall top beside an approach wall, else at track level; not towards a twin), come first in `steps.json`, and are never cut inside the opening, nor past a walled side, by a crossing road.

**Tunnel portals (pack/portals.py, `portals.json`, published).** One object per tunnel mouth (mouths of one tunnel within 14 m merged): `x, z, dx, dz` (into the tunnel), `half` (half the opening width), `kind` (0 road, 1 rail), `cover` (false: the tube runs under other lines, an underpass, no hill raised over it), `y` (track height at the mouth, from the nearest graded line of the portal's own kind), `crown`, `top` (headwall top and the level terrace behind it), `level` (median DEM 3–10 m behind the headwall). A hillside portal: crown = y + 5.5 m (road) or 7 m (rail), top = max(crown + 2 m, level). An underpass fits under the street: crown = min(y + opening, max(y + 4.2 m road / 4.6 m rail, level − 0.8 m)), top = max(crown + 0.8 m, level), and no banks are raised beside its approach. Tracks dip at a mouth to the least clearance under the ground over the tube (4.6 m + 0.8 m, at most 5 m, not within 40 m of a bridge deck end); roads to the opening height + 0.5 m, and no higher than a track mouth within 8 m (trams in the road tunnel, Vyšehrad); such a road and track mouth are one opening (`portals.same_opening`), not twins. Twin mouths get a drawn median wall (step source `portal_median`) closing the headwall line between them. The headwall step (source `portal`, drawn without a wall: the headwall is the wall) runs 6 m on past each side; past a side without an approach wall that run is a real step from the terrace to track level, so a drawn wall (source `portal_run`, from 6 m inside the headwall's end, listed first so it owns the corner cell) covers it (a slot beside the Letná headwall showed the tube behind it, 2026-12-08). At an underpass, a road crossing the tube right behind the headwall (out to the backfill, not a line ending at the mouth) is raised to at least crown + 0.8 m there, easing back at 6 % (`grading.raise_roads_over_underpasses`, counter `roads_over_underpasses`; run before the deck ends meet, so a deck end still meets the street going on), and within 40 m of the mouth every terrain vertex on a road's carriageway or flat margin takes the road's profile as the last ground pass before the trenches (`grading.roads_on_their_level`; not on a deck end's apron, and over the tube behind the headwall a margin only where the road stands at most 0.3 m over the headwall top, so a higher road alongside never lifts the backfill): the terrace behind the Těšnov tram mouth and the street's own level alternated under the carriageway, bumps of up to 2.7 m. The trench before an underpass mouth leaves those road vertices beside the opening (more than half + 0.5 m off its axis) on the road's level (`portals.trenches`, the Vyšehrad road tunnel cut a 6.7 m step into the street beside it). The web draws the headwall from the ground just inside the mouth with the same underpass rule (`tunnel-portal.ts`). **Decks landing on a quay (pack/overpass.py `land_hanging_ends`):** a bridge deck whose land end lies over ground at least 3 m lower that rises sheer (within 4 m) to the deck's level within 8 m continues as a deck along the ground lines leaving that end to the wall top plus 2 m (counter `decks_landed`); a ground line at most 8 m long with both ends on decks becomes deck (counter `deck_links`). A short tunnel the ground rises over (3 m, or 1.5 m where OSM gives it a layer; `lines.through_hill`) has portals too, down to residential streets, also beside a bridge deck. Ground lines are drawn on to the wall their portal shares (`reach_walls`).

**Deck-end aprons (pack/grading.deck_aprons).** Where a ground street or track continues a bridge deck (`meet_deck_ends`, `meet_slab_decks`), the terrain within the line's half width + 1.5 m of the deck end stands at the deck's height and eases back over one cell, after grading and the terraces. Each vertex follows its nearest graded line, and at a crowded bridgehead that was often another line or a wall's terrace: the Čechův most deck ended 3 m above its junction.

**Bridgeheads (2026-12-07).** A deck meets its street at its land end. Three rules changed for that.
- **Slab groups:** a group of three or more decks is one level slab only if its land ends lie within 1.5 m of one plane (`lines._on_a_plane`). Čechův most and its stair decks down to the quay made a 285 m "slab", and both bridgeheads stood 2.5 m above their streets.
- **IPR fit:** the deck-model correction fades to zero over 15 m towards a pinned land end. Before, a sample at the end itself could win over the pin.
- **Road clearance:** a road under a deck within 25 m of a land end gets no deck lift. It dips instead (`underpass._dip`): by up to 1.5 m, level for ±6 m around the crossing, easing back over up to 25 m.

**Pavements (pack/sidewalks.py).** A footway sample within 3 m of a graded street's or track's edge, running the same way (within ~37°), takes that line's graded height, unless the two differ by more than 8 m. A pavement drawn along an embankment wall's edge sampled the quay and the street in turn, and the ground rose in pale spikes beside the trams under the Metronom.

**Shape checks (tests/test_data_shape.py, `-m data`).** Streets (drivable, ≤ residential) and tracks on the ground: no sample 0.6 m off the mean of the drawn ground over ±20 m (humps and dips); no bare cliff beside a street or service way (the drawn ground climbing 3.5 m within one 5 m cell, starting within 4 m of its edge, with no step crossing the probe); every deck end a ground line continues (ends within 1.5 m) stands within 0.5 m of the drawn ground there. Each test has a ratchet allowance and lists its worst spots with scene coordinates.

**Real-place references (web/tests/e2e/tools).** `ortho.mjs` puts the ČÚZK orthophoto beside a top-down scene shot; `street.mjs` puts a street-level photo beside the scene seen from the photo's own position and heading at eye height. The eye stands on the highest drawn surface within 15 m above the terrain (`render/stand.ts`): a photo taken on a bridge deck is seen from the deck, not from the quay under it. Photos come from Panoramax (api.panoramax.xyz, open street-level imagery under CC BY-SA 4.0, no key), else the nearest Wikimedia Commons photo; author, licence and link go to `_street.json`. Both are for local checks only: nothing they fetch is shipped or committed. Google Street View and the Mapy.com panorama are not used: their terms forbid automated fetching and storing images.

**Deck ends (pack/deck_ends.py).** A ground line meeting a deck end eases by the gap at the end, fading to nothing over gap / grade (3.5 % rail, 8 % road, at most 250 m) along the connected network; each line takes the largest rise and the largest drop asked of it. An absolute floor (deck height minus grade × distance) lifted the 30 % steep Petřín funicular by 40 m.

**Terraced houses (pack/facade_pack.py).** A "green" flat roof on a building whose DEM rises at least 6 m across its footprint corners is a house terraced into the hill: its roofs are paved terraces (roof colour (179, 171, 160), estimate; material bitumen).

**Metre minimums.** Grading blends at least 10 m from a road edge into the DEM (`grading.BLEND_MIN_M`); terrace reach beside a step at least 40 m, terrace flat at least 20 m (`steps.TERRACE_MIN_M`, `TERRACE_FLAT_MIN_M`), so halving the LOD 0 cell did not halve them.

**`entrances.json`** `{ version: 1, fields: ["x","z","y","a","w","k"], entrances: [[x, z, y, a, w, k], …] }` (ODbL; the spots come from OSM, 08 and curated landmarks). Every entrance lies on a drawn building outline. `y` = ground (m Bpv); `a` = heading of the outward normal; `w` = width in metres (OSM `width` where mapped; else 1.6, and 3.0 for `entrance=main` and church entrances); `k` = kind: 0 main, 1 shop, 2 service, 3 garage. Sources in priority order, a later candidate within 2 m of a kept one is dropped: (1) OSM `entrance=*` nodes within 3 m of an outline (`main` -> 0, `shop` -> 1, `service`/`delivery` -> 2, `garage`/`parking` -> 3, other values -> 1 when a shop, food, bank or pharmacy place is within 8 m, else 0); (2) end points of footways, cycleways, paths, steps and pedestrian streets that touch an outline (<= 1 m) -> 0, and of service roads -> 2; (3) the indoor activity spots of `peds.bin` (food and shop -> 1, school, office, church and above-ground transit stops -> 0) projected onto the nearest outline within 15 m.

**Other 14_pack changes without a format change:**
- Tram track ways whose end touches no other track are extended (<= 3 m, inside a 60 degree cone ahead of the end, to another way's end or its foot point) so drawn tram tracks join (`tram_join.py`).
- Where a deck still passes within 0.6 m of a roof after capping and the sag lift (a building that cannot be capped, such as the main-station hall: capping would leave < 2.5 m), the deck is raised over the crossed span to roof + 0.6 m + the slab depth the renderer draws (1.2 m) - the deck lift, and eases back to its own profile at 2.5 % outside the span; there is no taper to the land ends, so a small step can remain there (`bridge_lift.building_clearance`, `BridgeHeights.clear`; counters `deck_clearance` in the 14_pack report). The gap must be at most 14 m, else it is a wrong match and skipped.
- A building whose footprint a car or rail deck passes over (the deck at least 3 m above the ground there) has eave, ridge and every roof-face vertex capped at deck height (+ the 0.25 m the renderer lifts road decks) - 0.6 m (`deck_caps.py`); where that would leave < 2.5 m of building, the deck is raised over it instead (`bridge_lift.py`, as before).

## `content.json.gz` (stage `15_content`, `prague_pipeline/content/`, `web/src/data/content.ts`)
Curated places (M3) from `data/curated/` content files: `notable_buildings`, `landmarks`, `curiosities`, `street_art`, `places`, `companies`, `office_centres`. `pp publish` copies the file next to the 14_pack output and adds `globals.content` to index.json; the web runs without it.

`{ version: 1, area, records: [...], byBuilding: { "<building id>": [record id, …] }, meta: { checks, verified: [min, max], counts } }`
- Record:
  - Common fields: id, type (`notable | landmark | curiosity | street_art | place | company | office_centre`), name {cs, en}, x, z (scene), y (ground, absolute m; null outside the DEM), roof (highest roof within 8 m, absolute m, or null; markers stand on it), inArea, buildings (ids, only inside the area), district, summary {cs, en}, sources [{url, title}], verified, confidence, estimate, image (Commons {commons, author, license} or null), osm, wikidata.
  - Type-specific fields, from the YAML (`content/pack.py` EXTRA): built, architect, style, facts, height {value, estimate} (landmark); kind, hint, radius (curiosity, street art); artist, year, ephemeral, legalWall, link (street art); kind = place type, subtype (place); company, address, officeCentre, sourceType (company); address, tenants (office centre).
- A landmark facts record and the notable record with the same id are merged into one `landmark` record: the facts win, and the notable record fills gaps such as its summary.
- Building links come from three rules, in order:
  1. the record's OSM id on a building;
  2. buildings at least 50 % inside the OSM polygon, when that polygon is a building or ≤ 2 ha;
  3. the building under the point.

  Notable ids add the buildings that 04 matched.
- `meta.checks`: the coordinate check per file: total, ok, failed, osm, wikidata (`content/coords.py`). A record passes when it is within 20 m of its OSM node, or inside or within 25 m of its OSM way/relation, and the Wikidata P625 point lies within 150 m of that shape. A record with no ids needs `confidence: low`. Any failure stops the build; run `pp check-coords` to list failures.

## Facade record (tile section 2, 32 bytes per building; layout fixed in M2b part 1)
One `u8` array of `32 × N` bytes in section-1 building order (`pack/facade_pack.py`, `web/src/data/tile.ts` `FREC`). Tiles without section 2 decode as all-zero records; a zero field means "not set". 04 fills offsets 0–6 and 28; 05 fills 7–27.

| offset | type | field |
|---|---|---|
| 0 | u8 | era: the rendered facade era, 1–15 = E01–E15 (`era/codes.py` `ERA_ID`), 0 unknown |
| 1 | u8 | style variant: 1-based index into `era_params.yaml` `variants` of that era |
| 2 | u8 | typology: 1–8 = T01–T08, 0 none |
| 3 | u8 | confidence 0–100 (posterior of the most likely era) |
| 4 | u8 | structure era (from dates), same ids as `era` |
| 5 | u8 | flags: bit0 roof_mod (estimate), bit1 infill, bit2 notable override, bit3 heritage, bit4 no direct evidence (prior, shape and context only) |
| 6 | u8 | renovation: 0 none, 1 restored, 2 insulated_recoloured (estimate) |
| 7 | u8 | floors above ground (part 2); when the data floor count and eave describe only a low wing (more than 4 m below the main body, ridge less 5 m on pitched roofs), the storeys come from the body height (`floors_raised` in facade.csv) |
| 8 | u8 | ground-floor height, dm (part 2) |
| 9 | u8 | typical storey height, dm (part 2) |
| 10 | u8 | bay width, dm (part 2) |
| 11 | u8 | ground-floor type (part 2; `GROUND_FLOORS` order) |
| 12 | u8 | corner type (part 2; `CORNERS` order) |
| 13 | u8 | ornament 0–7 (part 2) |
| 14 | u8 | roof material (part 2; `ROOF_MATERIALS` order) |
| 15 | u8 | attic floors (high nibble) and dormer style (low nibble) (part 2) |
| 16 | u8×3 | wall colour, sRGB (part 2; era × district palette) |
| 19 | u8×3 | trim colour, sRGB (part 2) |
| 22 | u8×3 | roof colour, sRGB (part 2; orthophoto blocked, so palette) |
| 25 | u8 | plinth height, dm (part 2) |
| 26 | u8 | window shape id (`WINDOW_SHAPES` order + 1, low nibble; 10 `tower`: slender non-residential buildings at least 20 m high and 2.4 × the side of their footprint square, 11 `none`: such towers of typology T08) \| kit extras << 4 (bit 4 chimney, bit 5 canopy) |
| 27 | u8 | LOD0 kit bits (`facade/params.py` `KIT`): 1 cornice, 2 string course, 4 window surround, 8 sill, 16 iron balcony, 32 loggia / continuous balcony, 64 pediment, 128 pilaster |
| 28 | u32 | seed (crc32 of `facade:<building_id>`) |

**05_facade_params** writes, in `data/build/<area>/05_facade_params/`:
- `facade.csv`: building_id, floors, floors_raised, ground_h, storey_h, bay_w (m), ground_floor, corner, ornament, roof_material, dormers, attic, window, kit_bits, kit_extra, their record ids, prominent (fronts a main road or square), wall, trim, roof (#RRGGBB; era × district palettes, estimates).
- `edges.csv`: one row per footprint edge in EPSG:5514 (building_id, ring, edge, x0, y0, x1, y1, length, role, bays, corner). 14_pack maps each packed (possibly simplified) edge to the nearest original edge of the same building, and recomputes bays from the packed length and the building's bay width.

**04_era_classify** writes, in `data/build/<area>/04_era_classify/`:
- `era.csv`: building_id, era (rendered: the most likely era, or a seeded draw among eras with p ≥ 0.15 when the winner has p < 0.6), era_map (most likely), era_id, variant, variant_id, typology, typology_id, confidence, evidence (the top contributing terms, `;`-separated), structure_era, infill, roof_mod, renovation, block (shared-wall component), party_share, wd_qid, wd_link (`osm_tag` / `spatial`), notable_id, label_id, plus ku, floors, footprint_m2 and roof_shape for diagnostics.
- `labels.csv`: the labelled set with held-out predictions (family, kind, era or lo/hi, test, pred_era, pred_drawn, pred_structure, correct, correct_drawn, diagnostics).
- `adjacency.csv`: building_id, neighbour_id, shared_m (shared walls within 0.3 m; reused by 05).
- Year evidence (`era/crosscheck.py`, report `ruian_year_check`): exact RÚIAN years are compared with Wikidata inception and OSM start_date. OSM start_date equal to the RÚIAN year is a copy (Czech RÚIAN import) and is dropped as evidence and as a label. An exact RÚIAN year may be the approval of a later reconstruction: with probability q (measured per run as the share of Wikidata-dated old buildings whose RÚIAN year is later; `ruian_exact_rebuilt_share`) any older era fits. Exact years from 1990 on are not labels. Ambiguous buildings draw their rendered era per shared-wall block.
- `accuracy.json`: test and train summaries (overall, by kind, by source, by KÚ, top errors), weights, split.

## Simulation globals (M4; `pack/sim_pack.py`, `web/src/sim/data/`)
These are binary containers (format above) with `kind` 2 = network, 3 = transit, 4 = macro flows, 5 = pedestrians, 6 = fire and 7 = flood, gzip-compressed and listed in `index.json` `globals` (`network`, `transit`, `transitNames`, `macro`, `peds`, `logistics`, `fire`, `flood`). The simulation worker loads them after the first frame, so they are not part of the initial load. Coordinates are **scene-frame centimetres as i32**: `x_cm = round(x·100)`, `z_cm = round(z·100)`.
- **Heights** are `u16`: `y_cm − 15000` (m Bpv × 100 − 15000). **`0xFFFF` = drape**: the renderer puts the agent on the tile terrain it draws (`TileView.heightAt`). Only vertices on a bridge deck (deck top + `DECK_LIFT_M`, as drawn) or in a tunnel carry a height.
- **Tunnel heights:** a road tunnel goes down from its mouths at 9 % until 5.5 m of ground is over it (`pack/under.py` `bury`); a short tunnel with at least 3 m of ground over it is an underpass with heights, any other short one drapes (a passage at street level). A road tunnel edge never carries the tram flag.

**`network.bin.gz`** (kind 2), from 06 `edges`/`nodes`, all of them (area + 1 km). ODbL.

| id | section | arrays |
|---|---|---|
| 0 | meta | i32 `[version=1, nodeCount, edgeCount, vertCount]` |
| 1 | nodes | i32 xz[2N] Δ2 (cm) · u8 flags[N] (bit0 traffic signals, bit1 boundary: the node lies outside the area grown by 950 m, i.e. within 50 m of the cut at area + 1 km or beyond it, where 06 clipped the graph: a natural source/sink) · u32 nodeId[N] (06 node_id) |
| 2 | edges | u32 from[E] · u32 to[E] (node index) · u32 edgeId[E] (06 edge_id) · u8 cls[E] (06 class_id 1–9) · u8 lanesFwd[E] · u8 lanesBwd[E] (0 when one-way) · u8 speed[E] (km/h) · u8 flags[E] (bit0 one-way, bit1 bridge, bit2 tunnel, bit3 tram tracks, bit4 hgv destination only, bit5 hgv banned, bit6 link) · u32 length[E] (cm, along the polyline) · u32 vertStart[E+1] |
| 3 | geometry | i32 xz[2V] Δ2 (cm; each edge's polyline from `from` to `to`, both ends included; bridge and tunnel edges densified to ≤ 10 m) · u16 y[V] (heights as above; drape except bridge and tunnel vertices) · u8 vflags[V] (bit0 on a deck, bit1 underground, bit2/bit3 a terrain step or retaining wall stands within 4 m of the right/left kerb of this edge: no kerbside parking there, `pack/sim_network.py` `wall_sides`; bit4 on a high deck: a deck vertex with a height at least 3.5 m over the DEM, `sim_heights.mark_high`: agents up there and on the ground under it never meet in the sim) |
| 4 | access (optional, M5) | u8 access[E]: heavy-vehicle zone bits (`pack/truck_zones.py`; web `ACC_*` in `sim/data/network.ts`): bit0 inside the over-6 t zone (permit holders only), bit1 inside the over-3.5 t historic-centre zone (Mon–Fri 08–18), bit2 over-12 t transit ban (destination traffic only), bit3 non-PID buses banned. The zones are **estimates**: no open polygon exists, so `truck_rules.yaml` `proxy` lists whole RÚIAN cadastral areas (and, for the 3.5 t zone, Nové Město north of Resslova–Ječná); an edge is inside when its middle lies 15 m inside and it is not one of the named boundary streets. A file without the section has no restrictions. |
| 5 | turn lanes (optional) | u16 turnFwd[E] · u16 turnBwd[E]: the painted arrows at the end of each direction, from OSM `turn:lanes`, 3 bits per lane from the innermost lane out (1 left, 2 straight, 4 right); 0 = no tag, or its lane count differs from the edge's. Web `NetworkData.turns`, `traffic/movements.ts` |

**`fire.bin.gz`** (kind 6, M6, `pack/sim_fire.py`; v2 M6b), the fire spread model's input, from 03 `buildings` (**ODbL**/IPR/RÚIAN as there), 04 `adjacency.csv`, 09 `population.csv` and `data/curated/occupancy.yaml` (estimates). Buildings whose centroid lies inside the area and whose footprint is >= 15 m2, sorted by `building_id`. Budget 900 kB (pilot v2: about 660 kB).

| id | section | arrays |
|---|---|---|
| 0 | meta | i32 `[version=2, buildingCount N, pairCount P]` (P = directed entries in section 2, twice the number of wall pairs; v1 has no sections 3–5, the runtime then uses square outlines and residents from the area) |
| 1 | buildings | u32 id[N] (03 `building_id`, as the tile attrs) · i32 xz[2N] Δ2 (cm, centroid in the scene frame) · u16 height_dm[N] (03 `ridge_h`, else `eave_h`: m above the building base, in decimetres, capped 65535, 0 if unknown) · u16 area_m2[N] (footprint, capped 65535) · u8 flags[N] (bit0 residential: 09 population > 0) |
| 2 | neighbours | u32 start[N+1] (CSR) · u32 nb[P] (index into the section-1 arrays, ascending per building) · u16 shared_dm[P] (shared wall length in decimetres). Symmetric: each pair is listed from both buildings. Pairs under 2 m or with a dropped building are left out. |
| 3 | outlines (v2) | u32 oStart[N+1] (CSR, corners) · i16 oxz[2V] (decimetres from the centroid, scene frame): the outer ring of the largest part, simplified (0.5 m tolerance, growing ×1.6) to at most 12 corners, no closing corner, **counter-clockwise in (x, z)** (the outward normal of edge (dx, dz) is (dz, −dx)) |
| 4 | people (v2) | u16 residents[N] (09 population) · u16 workers[N] (workers and visitors at the weekday peak: gross floor area (footprint × floors, else eave_h / 3.2 m) ÷ the typical m² per person of its use (`pack/occupancy.py`, class map of occupancy.yaml; mixed use: the ground floor as shops); **estimate**) · u8 profile[N] (row of section 5; 0 = none, homes) |
| 5 | profiles (v2) | u8 table[8 × 25]: per profile (home, office, shop, school, civic, museum, industrial, transport) the weekday share present at hours 0–23 and the weekend factor, each × 100 (occupancy.yaml `prof-*`, **estimates**); residents are scaled by row 0 |

**`flood.bin.gz`** (kind 7, M6, `pack/sim_flood.py`), the flood model of `12_flood`: the water surface of the Vltava per discharge, the 5 m cells that get wet and the discharge at which each of them, each road edge and each walking edge closes, without barriers and with them. From IPR flood layers (**CC BY 4.0**, "data base © IPR Praha"), the DEM (ČÚZK) and the OSM river line (**ODbL**); the Q5-Q100 extents are validated, the rest is an **estimate** (below). Heights are the `u16` of above (`y_cm - 15000`); discharges are `u16` m3/s in multiples of 5 (**65535 = never**, i.e. dry at the top step, 6000 m3/s). Positions are scene-frame centimetres.

| id | section | arrays |
|---|---|---|
| 0 | meta | i32 `[version=1, N cells, C chainage stations, S steps, cell_cm=500, x0_cm, z0_cm, nx, nz, E road edges, PE walking edges, B barrier lines]`. (x0, z0) is the min-x / min-z corner of the grid: cell (ix, iz) covers [x0 + ix·5, x0 + (ix + 1)·5) × [z0 + iz·5, z0 + (iz + 1)·5) m, index = iz·nx + ix. The grid is axis-aligned in the **scene** frame (the only raster of the pipeline that is; Krovak grid north is rotated against it) |
| 1 | profile | u16 q[S] (the discharge ladder, 1500, 2230, 2720, 3440, 4020, 4600, 5160, 6000) · i32 chainXz[2C] Δ2 (cm; a station every 100 m along the Vltava centreline, upstream (south) to downstream (north)) · u16 wse[C·S] (water surface, height encoding; **station-major**: `wse[c·S + k]`) |
| 2 | cells | only cells wet at 6000 m3/s without barriers and inside the area + 100 m, ascending index: u32 index[N] Δ1 · u16 ground[N] (DEM, height encoding; the river's own cells are cut to 0.5 m under the water surface of the first step, the DEM there is interpolated across the water) · u16 chain[N] (the station of the nearest river cell: whose `wse` the cell takes) · u16 wetQ[N] (discharge at which the cell first gets wet, no barriers; **0 for the river's cells**) · u16 wetQBar[N] (the same with barriers; `wetQBar ≥ wetQ`) |
| 3 | roads | u16 closeQ[E] · u16 closeQBar[E] per `network.bin` edge (same order): the discharge at which water over the edge is deeper than 0.15 m anywhere along it (the edge sampled every 5 m, the cell value of each sample). Bridge edges never close from depth (65535); a tunnel edge closes when either end is wet (depth > 0) |
| 4 | walks | u16 closeQ[PE] · u16 closeQBar[PE] per `peds.bin` edge: the same with 0.10 m (bridges never; underpasses by their ends) |
| 5 | barriers | u32 start[B+1] (CSR into xz) · i32 xz[2V] Δ2 (cm) · u16 top[B] (crest, height encoding: the water surface at 5160 m3/s plus 0.3 m, mean over the line) · u8 mobile[B] (1 mobile, 0 fixed). The IPR lines (`TIV_CUR_TIV_VDS_PPO_L`) within the area + 200 m; `typ` 2 = mobile is an inference of the city's totals (curated `flood_protection.yaml`) |

- **First-wet discharge.** For each step the head is the water surface of the cell's station minus the ground. A cell is wet when the head is positive and it is joined to the river through wet cells (4-neighbours); with barriers the barrier cells are walls that hold until the water surface passes their crest. `wetQ` is the step where the head crosses 0, interpolated linearly between two steps; a cell wet at the first step (1500) is extrapolated down along the slope to the second; a cell that is only reached when a barrier is overtopped or a connection opens takes the step's discharge. The same rule gives the 0.15 m and 0.10 m crossings of sections 3 and 4. A cell not in section 2 never gets wet below 6000 (so a road there never closes: 65535).
- **Estimates.** Water surface above Q100 (4020) and below Q5 (1770) adds the rise of the Chuchle gauge curve (ČHMÚ flood-activity levels and the 2002 peak: 450 m3/s 128 cm, 1000 224, 1500 306, 3150 561, 5160 782; linear between, the last slope beyond) to the profile at the nearest scenario. So 4600, 5160 and 6000 m3/s are extrapolated (the 2002 extent has no open polygon and is not validated), and between scenarios the gauge curve sets the shape. The barrier crest is the modelled 5160 m3/s level + 0.3 m everywhere (the layer's `navrh_q` is not used: 45 of 243 lines say 100).
- Empty model: an area with no river inside its terrain (the `fixture`) writes N = C = B = 0 and every closure 65535.
- Budget: 1.5 MB gz (warns above).

**`logistics.json`** (M5, `pack/sim_logistics.py`), from `delivery_profiles.yaml`, `logistics_sites*.yaml`, `enforcement.yaml` (curated; every block keeps its `estimate` flag for the UI): `{ version: 1, profiles: { id: { share[24] (hour 0 = 00:00–00:59, sum 1; null: event-driven, e.g. winter maintenance), days[], season? ["MM-DD", "MM-DD"] (may wrap over the new year), estimate } }, mix: { values: { class: share }, estimate }, sites: [ { id, type (distribution_centre, parcel_hub, waste_depot, street_cleaning_depot, winter_depot, police_station, tow_pound, speed_camera, red_light_camera), x, z (scene m), name (cs) } ], rates: { id: { value, unit, estimate } }, probabilities: { values: { … per-trip and per-vehicle-km game rates }, estimate } }`. Sites outside the area are kept (lorries come from distribution centres outside the city). Since M6: `emergency: { stations: [{ id, type (fire_station, volunteer_fire, ambulance_base, hospital_er), x, z, name, no? (HZS station number), trauma? }], rules: { id: { rule: {…numbers as in `emergency_rules.yaml`, each `{ value, estimate }` where judged}, estimate } } }` from `emergency_stations.yaml` and `emergency_rules.yaml`. Since M6 Part 5: `emergency.metro: [{ id, type: metro_gate, x, z, name (cs, with its lines: "Metro Florenc (trasy B, C)"), closes (on the closing plan: shut before the water comes) }]` from `flood_protection.yaml`.

**`city_events.json`** (M6 Part 6, `pack/sim_events.py`), from `events_calendar.yaml` matched by street name (case-insensitive; `nám.` = `náměstí`, `nábř.` = `nábřeží`) to the network's edges (06_roads `name`), each street's edges merged and simplified (1 m): `{ version: 2, events: [ { id, kind (marathon: the Praha 1 route list; demonstration: Václavské náměstí), name: { cs, en }, x, z (the record's location, scene m), lines: [[x, z, …] scene m], hours (marathon 8, the 07:00–15:00 window; demonstration `duration_h`, an estimate), people (a token crowd drawn: 30 / 40), levels (per line: which level of a crossing it closes: −1 any, 0 street, 1 tunnel, 2 bridge), course? (marathon: one line from the start to the finish in the order of `course_order`, `[[x, z, y or null (on the ground), half width], …]`), runs? (its stretches by level: `[[level, i0, i1], …]` into course) } ] }`. The course never meets itself and passes no building except a gate it runs through (`pack/course.py` `without_loops`, `finish_apart`); check it in seconds with `uv run pp.py course --area pilot`.

**`garages.json`** (`pack/garages.py`): ramps into underground car parks, for the renderer (`web/src/render/tiles/garage-ramps.ts`); the same numbers are in the network's vertex heights: `{ version: 1, ramps: [ { x, z (the top), dx, dz (unit direction down), len, half (half width between the walls), top, floor (heights at the top and at the mouth, m), beside[4] (the street beside it: top left, top right, mouth left, mouth right) } ] }`. Which ways: service roads that end in a tunnel, and dead ends within 14 m of an OSM `amenity=parking_entrance`. Depth, slope and width are estimates. Network node flags: 4 = cars come and go here under the ground, 8 = a node within 4 m of a building (a gate or garage door). Streets with no road edge (Karlův most) are counted as missing in the pack report.

**`transit.bin.gz`** (kind 3), from `10_transit` (PID GTFS, CC BY 4.0 "PID / ROPID"; changed: cut to the area + 2 km, deduplicated into patterns and timing profiles).
- Times are **seconds after midnight of the service day** (they can exceed 86,400).
- Service days: bit0 = the representative weekday, bit1 = Saturday, bit2 = Sunday. The dates are in `transitNames`.

| id | section | arrays |
|---|---|---|
| 0 | meta | i32 `[version=1, routeCount, stopCount, shapeCount, patternCount, profileCount, tripCount, weekdayYmd, saturdayYmd, sundayYmd]` |
| 1 | routes | u8 mode[R] (GTFS route_type: 0 tram, 1 metro, 2 rail, 3 bus, 4 ferry, 7 funicular, 11 trolleybus) · u32 color[R] (0xRRGGBB from GTFS `route_color`, else a mode default) |
| 2 | stops | i32 xz[2P] Δ2 (cm; GTFS stop or platform position) · u8 flags[P] (bit0 underground: metro platform or a stop with GTFS `level_id` < 0) |
| 3 | shapes | u32 vertStart[S+1] · i32 xz[2V] Δ2 (cm) · u16 y[V] (heights as above) · u8 vflags[V] (bit0 on a deck, bit1 underground: metro everywhere, rail and road tunnels, bit4 on a high deck as in network.bin) |
| 4 | patterns | u16 shape[Pn] · u32 stopStart[Pn+1] · u16 stop[K] · u32 dist[K] (cm along the pattern's shape, monotone non-decreasing: the stop projected on the cut shape) |
| 5 | profiles | u16 pattern[F] · u32 timeStart[F+1] (offset into arr/dep; a profile has one entry per stop of its pattern) · u16 arr[K'] (s after the trip start) · u16 dep[K'] (s after the trip start, ≥ arr) |
| 6 | trips | u16 route[T] · u32 profile[T] · u32 start[T] Δ1 (s, sorted ascending) · u8 days[T] (service-day mask) |

- **Shapes as vehicles run them (`pack/sim_transit_shapes.py`, `transit/snap.py`; no format change, version stays 1):** the GTFS shapes are resampled to <= 5 m (rail, tram) or <= 10 m (bus, trolleybus) and moved before heights are added. **Tram:** onto the OSM `railway=tram` way to the right of travel (<= 4 m, a track running within 40 degrees of the travel direction; a single track is that track; right-hand running). **Rail:** onto the nearest `railway=rail`/`light_rail` way within 6 m running the same way, yard and siding tracks (`service` tag) cost more. Both keep to the way they are on, or one that shares a vertex with it (no flicking between parallel tracks); vertices with no such way stay. **Bus and trolleybus:** shifted right of travel onto the kerb lane of the 06 edge they follow (within 8 m, same direction): two-way `(lanes in the travel direction - 0.5) x 3.2 m`, one-way `(lanes / 2 - 0.5) x 3.2 m` (the rightmost lane; 0 for a single lane), limited to half the carriageway - 0.8 m, 0 on `busway`, 1.6 m where no edge matches; the offset changes by <= 0.35 m per m. Pattern `dist` follows the moved shape (arc length mapped vertex by vertex), then the scene rescale as before. **Underground flags (`vflags` bit 1):** rail, funicular and tram vertices whose nearest mapped way of the same family within 3 m is a tunnel (`tunnel` tag, including short tunnels), plus the tunnel-height model as before; metro vertices everywhere except where the nearest OSM `railway=subway` way within 8 m is not a tunnel (bridge or surface section: deck heights or drape, no flag). Counters per mode (`snapped_share`, `underground_share`, `mean_offset_m`, `lane_matched_share`) are in the 14_pack report (`sim_transit.by_mode`).
- **Heights in shapes:** a vertex is on a deck when it is within half the deck width + 1 m of a drawn bridge deck of its kind and the track or road under it is itself a bridge (the nearest 06 rail line, or the nearest 06 edge, within 8 m has `bridge`); this keeps a bus or tram under a viaduct on the ground. Rail, tram and funicular use rail decks (trams also road decks), buses and trolleybuses road decks. Tunnel vertices are within 3 m of a mapped tunnel line (`ln.tunnel_heights`). Metro shapes are underground everywhere except deck and surface sections, on a smooth profile (`pack/metro_profile.py`): the ground smoothed over 400 m of track minus the line's depth (estimates from station depths: A 34 m, B 39 m, C 10 m; 15 m where no named subway way lies within 60 m), at least 4 m of cover, climbing and falling at most 4 %, and easing at that grade into the deck heights (the Nusle bridge) and surface sections, which stay as before. Ferries are all drape (the sim uses the water level). Segments touching a deck, tunnel or metro vertex are densified to ≤ 10 m. Pattern `dist` is rescaled to the scene-frame length of the shape.
- **Cutting:** a GTFS trip keeps the longest run of consecutive stops inside the area + 2 km, plus one stop on each side when it exists (the vehicle enters from outside). The pattern's shape is the GTFS shape cut from the first to the last kept stop. Trips with fewer than 2 kept stops are dropped.
- **Patterns:** trips sharing the shape and the kept stop sequence share a pattern. Trips that also share every arrival and departure offset share a profile. A trip's absolute times are `start + arr[k]`, `start + dep[k]`.
- **`transitNames.json`:** `{ version, days: [ymd, ymd, ymd], routes: [[shortName, longName], …], stops: [name, …] }`. Names are as in GTFS (Czech).

**`macro_flows.bin.gz`** (kind 4), from `11_demand_assignment` (OSM-derived, **ODbL**; demand is an **estimate** calibrated to published TSK 2025 counts). Hourly flow and speed per directed link, in the link order the web builds from `network.bin`: link `2e` = edge e `from → to`, link `2e + 1` = `to → from` (always present in the file; 0 flow and the limit as speed when the edge is one-way).

| id | section | arrays |
|---|---|---|
| 0 | meta | i32 `[version=1, linkCount=2E, hours=24]` |
| 1 | flows | u16 flow[24 × 2E] (veh/h, clamped to 65535; index `h × 2E + link`, hour-major, h = hour of day 0–23) · u8 speed[24 × 2E] (km/h, same index) |
| 2 | heavy (optional, since 2026-12-17) | u8 heavy[2E]: lorries over 3.5 t in per mille of the link's daily flow (0–255), from the heavy-vehicle class of 11 (`daily_heavy / daily_flow`) |

- Flow of hour h = daily link flow × the hourly share (the `HOURLY` profile of `web/src/sim/traffic/demand.ts` normalised to sum 1). Speed = BPR speed at that hour's flow against the link capacity, from the free-flow speed (limit capped by class, with junction delay), clamped to 3 km/h … free-flow. The web reads speed ≥ 3 km/h and divides the flow by the lanes.
**`peds.bin.gz`** (kind 5), from 06 `ways` and `edges` (area + 100 m; **ODbL**), 08 places, 10 stops and 07 parks. The walkable graph and activity spots for the pedestrian simulation; every edge is walkable both ways.

| id | section | arrays |
|---|---|---|
| 0 | meta | i32 `[version=1, nodeCount, edgeCount, vertCount, spotCount]` |
| 1 | nodes | i32 xz[2N] Δ2 (cm) · u8 flags[N] (bit0 boundary, as network.bin) |
| 2 | edges | u32 from[E] · u32 to[E] · u8 type[E] · u8 side[E] (dm) · u8 width[E] (dm) · u8 flags[E] (bit0 bridge, bit1 tunnel or underpass, bit2 people have priority (marked crossing), bit3 walk on the right side only, bit4 on the left side only, bit5 signals tagged) · u32 length[E] (cm) · u32 vertStart[E+1] |
| 3 | geometry | i32 xz[2V] Δ2 (cm; each edge from `from` to `to`, both ends included; bridge and underpass edges densified to ≤ 10 m) · u16 y[V] (as network.bin: 0xFFFF = drape; bridge-deck and underpass vertices carry a height) |
| 4 | spots | i32 xz[2S] Δ2 (cm) · u8 kind[S] · u8 weight[S] (1–255) · u32 edge[S] · u32 s[S] (cm along the edge from its first vertex) |

- **Edge type:** 1 sidewalk of a road (OSM road classes 3–7 and 9; the walking line is `side` = half the carriageway width + 1 m from the centreline, on both sides; no sidewalk where a mapped footway or pedestrian street lies within 12 m along ≥ 70 % of the road), 2 footway (also cycleways), 3 pedestrian street, 4 steps, 5 path or track, 6 living street (walk on the street, `side` 0), 7 crossing (a footway, path or cycleway tagged `footway|path|cycleway=crossing`; `width` default 3 m; flag bit2 = marked, bit5 = signals). Motorways, trunks and tunnels have no sidewalk and no edge. `side` is 0 except for type 1. `width` = OSM `width` where mapped, else an estimate by type (2.0 m sidewalk, 2.5 footway, 8 pedestrian street, 2.5 steps, 2.0 path, 4 living street), then limited so the walking band stays inside the parapets of the drawn bridge deck it rides (deck width - 2 x 0.6 m; not for sidewalks of road decks) and, for sidewalks, 0.5 m off the nearest building wall (`pack/peds_clip.py`, never below 0.6 m; junction corners within 4 m of an edge end are ignored).
- **Footfall arrays (trailing, same version; a reader that destructures the old arrays ignores them):** section 2 gets `u8 density[E]` (pedestrian density multiplier x 32, so 32 = 1.0, never below 1.0) and `u8 tourist[E]` (share of tourists x 255) after `vertStart`; section 4 gets `u8 tourist[S]` (x 255) after `s`. Spot `weight` is already multiplied by the density at the spot (clipped to 255). Source: `data/curated/footfall.yaml` through `pack/footfall.py`. Each record with a location and a count is a hot spot with a busy-hour intensity (`peak_hour_pedestrians` as is; `daily_pedestrians` and, for sights, `annual_visitors / 365` times the busy-hour share, the median busy-hour / daily ratio over records that give both for one place, 0.062 for Wenceslas Square); its multiplier is intensity / median intensity, clipped to 1-4, fading as exp(-(d / R)^2) with R = 80 m sight, 100 m square or bridge, 120 m street; a sight's multiplier is at least 2.0, and every shopping mall or department store in 08_pois (OSM `shop=mall` / `shop=department_store`) adds a hot spot of 2.0 with R = 70 m (since 2026-12-03); the strongest nearby record wins, and the multiplier is 1 away from all of them. Edge density is the mean over points every 20 m along the edge. Tourist share = (baseline + sum of fade x multiplier x the record's `tourist_share`) / (1 + sum of fade x multiplier), over records that give a share; baseline 0.10 on edges and by spot kind 0.30 food, 0.20 shop, 0.02 school and office, 0.50 sight, 0.40 church, 0.15 park and stop. **All multipliers, radii and baselines are estimates**, as is every Targomo figure (modelled, not counted).
- **Which road edges get a sidewalk (since 2026-12-09).** None where 06 `foot_no` (OSM `foot=no|use_sidepath` or `motorroad=yes`) or `sidewalk_side` = 0 (not on living streets, where people walk on the street). `sidewalk_side` 1 / 2 (right only / left only) and the dual-carriageway test limit it to one side: a one-way road edge (class >= 3) with an anti-parallel one-way road edge (class >= 3) 6-35 m away on one side along >= 60 % of 10 m samples has no sidewalk on that side (the inner side lies in the median or on the other carriageway); both sides excluded = no sidewalk. One-sided edges carry flag bit3 (right) or bit4 (left): the lateral offset `side` is then applied only on that side, where **right** is the map right of the edge's polyline direction as written (north up; in the scene frame x = east, z = -north that is the vector (-dz, dx)). Tram streets (06 `tram`) whose width is an estimate (`width_estimate`; it counts car lanes only) get 3.3 m more half-width in `side`, so the walking line lies outside the tracks.
- **No walkway through water or up a wall:** a piece (not a bridge or tunnel) with more than 2 m of it inside water (the 07 water polygons shrunk by 1.5 m, so bank paths stay) is dropped; so is a non-steps piece crossing a terrain-step wall (pack/steps.py) away from a wall gate.
- **Nodes** are the ends of ways and the vertices shared by two ways (positions equal to 1 cm).
- **Spot kind:** 1 food and drink, 2 shop (shops, pharmacies, banks), 3 school or faculty, 4 office (government buildings; mapped offices are not in 08), 5 sight (08 attraction and culture places, plus every curated landmark), 6 bench (**not written yet**: 08 does not keep benches), 7 park (a few seeded points per park of ≥ 0.2 ha, one per 0.8 ha, at most 6), 8 transit stop (10_transit stops above ground), 9 church. Weight = a default by kind scaled by √(area / 200 m²) within 0.5–4× (estimate); curated landmarks 160. Each spot snaps to the nearest edge within 60 m (dropped otherwise); `s` is the distance along it.
Flood, air and noise rasters _TBD (M6/M7)_.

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

**02_terrain** writes `dem2.npy` and `dem10.npy` (a 5×5 block mean) (float32, row 0 = north), plus `dem.json`:
- `grids.{dem2,dem10}` = origin_e, origin_n (outer west/north edges), cell, shape
- crs, vertical_datum (Bpv), chunks (south-west corners of the 4 km service chunks)
- cell centre: `e = origin_e + (c+0.5)·cell`, `n = origin_n − (r+0.5)·cell`
- source: ČÚZK DMR 5G (bare-earth lidar TIN), fetched as a 2 m Float32 raster from the ČÚZK image service (`ags.cuzk.gov.cz/arcgis2/rest/services/dmr5g/ImageServer`, `fetch/sources.dmr5g_chunk`), because the LAZ sheets need native readers that Smart App Control blocks. Over the Vltava it gives the interpolated river bed, not the water surface.
- curated corrections: `terrain.load_dem` applies `data/curated/dem_patches.yaml` (`dem_patch.py`) to every grid it loads. DMR 5G was surveyed 2009–2013 and still holds building sites of that time. A `fill_to_rim_plane` patch raises the ground inside its polygon to a plane fitted to the upper three quarters of a ring around it. It never lowers ground, and the lift fades in over `feather_m` from the edge. The first patch fills the Blanka construction pit on Letenská pláň (up to 25 m). A `level_to_rim_plane` patch sets the ground to that plane both ways, filling pits and cutting spoil heaps (the works area south of the first patch).

**03_buildings** writes `buildings.gpkg`, layer `buildings`: one 2D (Multi)Polygon per building, sorted by building_id. RÚIAN objects that are in neither the 2020 3D model nor OSM and have no flats are dropped (mostly underground structures and bridge parts; `dropped_without_model_or_osm` in the report).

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
| `edges` | Directed simulation graph, LineString in the u → v direction; one strongly connected component (tested). Columns: edge_id (stable u31), u, v (node_id), highway, class_id (1 motorway, 2 trunk, 3 primary, 4 secondary, 5 tertiary, 6 unclassified/road, 7 residential, 8 living_street, 9 service), link, name, ref, oneway (1 = u → v only, 0 = both; OSM `oneway=-1` is reversed), length_m, speed_mps, speed_source (`tag` or `default`: Czech urban 50 km/h, motorway 80, living street 20, service 30 as an estimate), lanes_fwd, lanes_bwd, lanes_estimate, width_m, width_estimate, hgv (0 allowed/unknown, 1 destination/delivery only, 2 no), maxweight_t, maxheight_m, bridge, tunnel, layer, surface, tram (≥ 50 % of the edge within 4 m of a tram track), foot_no (OSM `foot` = `no` or `use_sidepath`, or `motorroad=yes`), sidewalk_side (relative to the edge's u → v direction, so it is flipped for `oneway=-1` ways and for ways merged backwards; -1 unknown, 0 none (`sidewalk` / `sidewalk:both` = `no`, `none`, `separate`, or both sides so), 1 right only, 2 left only, 3 both; one side is only called when the other is tagged none; merged ways digitised against each other that disagree give -1), osm_ways (`;`-separated), segments (OSM pieces merged through degree-2 nodes) |
| `nodes` | node_id (stable u31 from the OSM vertex), degree, signals (`highway=traffic_signals`), Point |
| `ways` | Every OSM highway line within the area + 100 m, for rendering: osm_id, highway, name, drivable, area, width_m, width_estimate, bridge, tunnel, layer, surface, crossing_kind (0 not a crossing; for highway footway / path / cycleway tagged `footway`, `path` or `cycleway` = `crossing`: 1 `crossing=traffic_signals`, 2 marked: `zebra`, `marked`, `uncontrolled` or `crossing:ref=zebra`, 3 unmarked, `no`, `informal` or untagged) |
| `rail` | rail, tram, subway, light_rail, funicular, narrow_gauge, monorail: osm_id, railway, name, service, bridge, tunnel, layer |

The graph extent is the area + 1 km. **Network cleanup (M6b, `roads/cleanup.py`, counted in the report under `network_fixes`)**, on the merged edges before the strong-component prune:
- *doubled paths*: an edge with ≥ 70 % of its length within 4 m of a parallel (≤ 20°, one-ways in opposite directions are never parallel) edge at the same level (bridge, tunnel, layer) is dropped if it is dead-ended (`stubs_dropped`); if it is connected at both ends (within 4 m when ≤ 80 m long, else within 3 m) the one with fewer tags of a pair is dropped when a detour of ≤ 1.5 × its length + 15 m still joins its ends in each direction it allows (`doubles_merged`, else `doubles_kept_no_detour`);
- *false dead ends*: a dead end of a non-service edge is joined to the nearest car edge at the same level that does not touch it, if the gap is < 4 m (in front of it, or < 1.5 m anywhere) or the names match within 12 m (≤ 60° off straight ahead); the target edge is split at the point unless it is within 2 m of its end node (`gaps_snapped_near`, `gaps_snapped_name`, `edges_split_for_snaps`). A gap stays (`gaps_blocked`) when an OSM barrier (point or line) lies within 1 m of it or a footway, path, cycleway, steps or pedestrian way starts at the dead end;
- *orphans*: `orphan_edges_before_pruning` counts edges outside the largest connected piece (the prune drops them; they remain in `ways` for drawing);
- after the prune, *kinked junction approaches*: on an edge with a vertex turning > 25° within 10 m of a node with ≥ 3 edge ends (not a roundabout), the vertices within 10 m of that node are dropped as far as the line moves ≤ 2.5 m (`kink_vertices_removed`).

The drawn `ways` layer is not changed by the cleanup. `pp net-audit --area A [--top N]` prints the remaining faults of each kind with scene coordinates (`roads/netaudit.py`, checks in `roads/netcheck.py`), plus drivable drawn ways that no graph edge follows (`drawn_only_drivable_ways`: pruned one-way pieces, private service roads and the like, which cars never use).

Not in M1: turn restrictions and lane connectivity (M4), and the Prague truck-ban zone (a curated fact, M5).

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
| `trees` | Points for rendering: height_m, kind (0 broadleaf/unknown, 1 conifer), fruit (IPR kod_drevin 3), estimate, source (`ipr` = IPR "Sdílená data o zeleni" tree points, kod_vp 71, CC BY 4.0; `osm_node` = OSM trees not within 3 m of an IPR tree; `osm_row` = points every 8 m along `natural=tree_row`, same rule; `wood_fill` = a seeded 13 m grid inside IPR forest/trees ground polygons; `park_fill` = estimated trees in IPR park polygons of at least 0.3 ha with fewer than 4 mapped trees per hectare (parks outside the city inventory): a seeded 15 m grid keeping 65 % of the points, 8–16 m high), osm_id. Heights are estimated by leaf type unless OSM tags one. Trees inside a building footprint or a bridge deck (06 road and rail bridges buffered by half their width) are dropped; a tree whose crown (radius 0.25 × height, conifers 0.19) would reach a wall is made smaller, and dropped below 3.5 m (`trees_clear_of_buildings` in the 07 report). **CC BY 4.0** (IPR) / **ODbL** (OSM) / estimates |
| `osm_landuse` | OSM polygons: osm_id, kind, class_id, tag (`key=value` that matched), name, wikidata, access, area_m2. **ODbL** |

**08_pois** writes `pois.gpkg`, layer `pois`: Points (node, or a polygon's representative point) inside the area. A place outside every footprint takes the nearest building within 6 m (shop nodes on the facade line), except public transport stops. **ODbL**.
- Columns: poi_id (stable u31 from osm_id), category_id, category, subtype (`key=value`), name, osm_id, merged_osm_ids, wikidata, operator, access, source_geom (`point`/`polygon`), area_m2, building_id (03 building containing it, nullable).
- Categories: 1 pt_stop, 2 education, 3 health, 4 pharmacy, 5 police, 6 fire_station, 7 ambulance, 8 government, 9 post, 10 social, 11 worship, 12 culture, 13 attraction, 14 lodging, 15 food_drink, 16 shop_food, 17 shop, 18 pool, 19 sports, 20 fuel, 21 bank.
- Duplicates are merged: a node inside a polygon of the same category, or same-category features with the same name within 30 m (80 m for PT stops).

**09_population** writes three tables:
- `population.csv`: building_id, population (persons, int), zsj_kod, momc_kod, weight_source (`flats`, `floor_area`, `residential_volume`, `any_volume`, `none`)
- `zsj_check.csv`: zsj, census, allocated, diff, buildings, weight_source. **diff must be 0 everywhere.**
- `momc_check.csv`: momc, name, complete, census, allocated, diff (enforced only where complete)

**10_transit** (PID GTFS, CC BY 4.0 "PID / ROPID") writes `transit.gpkg`, CSV tables and `transit_meta.json`. It reads the whole feed (Central Bohemia, `stop_times.txt` in 2 M-row chunks, two passes) and keeps trips that call at a platform inside the area + 2 km.
- Service days: the first Wednesday, Saturday and Sunday on or after `max(feed start, PID_GTFS_SNAPSHOT)` that are not Czech public holidays and run at least 90 % of the services of the busiest of the next six such dates. Day mask bits: 1 weekday, 2 Saturday, 4 Sunday. The snapshot date (`fetch/sources.py`), not today's date, keeps the choice stable between runs.
- `transit.gpkg`: `stops` (stop_idx, stop_id, name, underground; Points: the GTFS platforms used by a kept trip, sorted by stop_id) and `shapes` (shape_idx, mode; the cut LineStrings, one per distinct geometry and mode).
- CSV (space-separated lists in one cell): `routes.csv` (route_idx, route_id, mode, color, short, long), `patterns.csv` (pattern, shape, stops, dist_cm), `profiles.csv` (profile, pattern, arr, dep), `trips.csv` (route, profile, start, days; sorted by start, identical (route, profile, start) trips of different days merged by OR-ing masks).
- `transit_meta.json`: days, per-day service counts of the candidates, raw route types with example lines, units of `shape_dist_traveled` (PID: km), counts per mode.
- Stops project on the GTFS shape in EPSG:5514, limited to ±300 m around the position given by `shape_dist_traveled` (so loops and out-and-back shapes do not snap to the wrong pass), and forced non-decreasing. A trip without a shape gets the line joining its stops. `pp stats` lists counts per mode.

**11_demand_assignment** (all constants are estimates and are written to `meta.json`; the model is in `prague_pipeline/demand/`) writes `links.csv`, `zones.csv`, `calibration.json` and `meta.json`.
- **Graph:** the 06 drivable graph as directed links in network.bin order (`links.csv` row `link` = 2e or 2e + 1; `valid` = 0 for the missing reverse of a one-way). Free-flow time = length at min(limit, class cap: 30 km/h class 7, 20 km/h classes 8–9) plus the delay on entering the node (20 s at signals, else 0–8 s by class). Capacity per lane by class (veh/h): 1800 (classes 1–2), 800, 700, 600, 600, 450, 300, 300.
- **Zones:** 250 m grid cells holding residents (09), estimated jobs (03 floor area by use class, `M2_PER_JOB`; RÚIAN floor area, else footprint × floors × 0.8) and visitors (08 shops, food, lodging, pharmacies, banks, fuel stations); each connects to its 3 nearest nodes on class ≤ 7 edges (straight distance at 15 km/h). Every network **boundary node** (network.bin node flag bit1) is a cordon zone entered by a daily volume = lane capacity × a class factor.
- **Distribution:** doubly constrained gravity (60 Furness iterations), `exp(-0.1 · t_ff[min])` for internal and cordon-to-internal trips; 30 % of the cordon volume is through traffic (cordon to cordon, `exp(-0.02 t)`); the matrix is symmetrised (return legs). 0.3 outbound car-driver trips per resident per day; attractions = 0.5 trips per job + visitors, balanced to the productions.
- **Assignment:** peak-hour OD = daily × 0.0795 (the largest hourly share), MSA with 12 iterations, BPR (α 0.15, β 4), igraph shortest paths from each origin zone (zones are not routable through). Daily link flow = peak-hour flow / peak share.
- **Calibration:** `traffic_counts.yaml` sections are matched to 06 edges of the same street between its junctions with the two named cross streets (case- and diacritics-insensitive; a junction name such as "Muzeum" is not a street, so that end is found by the TSK length). Model value = the largest two-way cross-section on the section (parallel carriageways summed). Four global factors (internal demand, cordon roads of class ≤ 3, other cordon roads, through traffic) are fitted in log space over 3 re-assignments (damped, bounded); the round with the highest share within ±25 % is kept. `calibration.json`: `summary` (matched, within_25pct, share_within_25pct, target 0.7, median_ratio), `records` (id, street, between, edges, model, count, ratio, within, note), `unmatched` (id, reason), `rounds`.
- `links.csv` columns: link, edge_id, dir, from, to (node index), cls, lanes, length_m, speed_kmh (limit), ff_kmh (free-flow average), cap, valid, daily_flow, daily_internal, daily_cordon_major, daily_cordon_minor, daily_through, daily_heavy, vc_peak. The cordon columns sum the cordon groups of their kind (since 2026-12-17 the calibration has one cordon group per kind and side of the area: north, east, south, west by the angle from the network's bounding-box centre). `daily_heavy` (lorries over 3.5 t, veh/day, not part of `daily_flow`'s groups): trips from the curated distribution centres (`logistics_sites` type `distribution_centre`) entering at cordon nodes on roads of class ≤ 4, by capacity and the bearing to the centres, to internal zones by jobs, plus a through share that avoids the over-6 t zone and the 12 t transit ban; all-or-nothing on the final congested times; one factor fits the median ratio to the TSK `slow_vehicles_per_day` (lorries and non-PID buses). All of it is an estimate. A TSK section's model value is the length-weighted mean cross-section over its edges (since 2026-12-17; it was the largest one).

**12_flood** (M6; model in `prague_pipeline/flood/`) writes `flood.json`, `cells.npz`, `barriers.gpkg` and `flood_report.json`. Unlike the other stages its raster is on the **scene-frame** 5 m grid (axis-aligned in the runtime frame; the area + 150 m), because the web reads it there; vectors stay EPSG:5514 (`barriers.gpkg`).
- **Fetched** (`fetch/sources.py` `ipr_flood`, cached in `data/raw/ipr_flood/`, asked in WGS84 and converted with the project's datum shift like the other IPR layers): the IPR Q5, Q20, Q50, Q100 flood lines, the 2013 extent and the PPO barrier lines (`druh`, `typ`, `navrh_q`), in the area + 1.5 km.
- **Chainage.** The Vltava centreline is the OSM `waterway=river` lines named Vltava, merged, cut to the terrain (DEM bounds - 30 m) and oriented north (downstream); stations every 100 m. The river's water polygon is the IPR + OSM water polygon (class 14) within 40 m of it and over 1 ha.
- **Water surface (WSE).** The DEM (2 m, with its curated patches) is read along each official flood line every 5 m, 6 m to each side. A point counts when the terrain rises 0.2 m lower to 1.0 m higher from the wet to the dry side (so not along a wall or embankment), is 15 m from the river polygon, 25 m from barrier lines and 3 m from the terrain's clip. The median per station (a point serves its own and the next station; at least 4 points) gives one profile per scenario. Gaps are filled from the other scenarios (median offset), then linearly; each profile is smoothed (7 stations), made non-increasing downstream (pool adjacent violators) and at least 0.1 m above the scenario below. Between scenarios the gauge curve sets the shape, beyond them its slope (estimate).
- **Grid.** Ground = DEM at the cell centre. A cell takes the station of its nearest river cell (octagonal growth to about 1.8 km). Barrier lines are rasterised 4-connected-tight (no leak over a corner).
- `cells.npz`: ground, ground_raw, label (station, 65535 none), channel, inside (area + 100 m), and `free_N` / `bar_N` for N = 0, 10, 15 (the first-wet, 0.10 m and 0.15 m discharges, u16, 65535 never) without and with barriers. `flood_report.json`: centreline, per-scenario profile points, wet km2 per step, IoU table, diagnostics (false positives per km of chainage).
- **Validation** (`flood_report.json`, printed by `pp stats`): IoU of the modelled extent (first-wet discharge <= the scenario's) against each official polygon inside the area, with the river counted ("with_channel") and without it ("land_only"); the model without barriers at Q5, Q20, Q50, Q100, and with barriers against the 2013 extent at 3210 m3/s. **The official lines turned out to match the model WITH barriers** (the protection stands in them), so the report also gives the with-barriers IoU for every scenario. No 2002 polygon exists.

**14_pack** writes `out/`, which holds the runtime files described above (index, districts, codes, search, tiles and attrs). Its report counts include bytes per LOD, the initial-load estimate and the water levels. `pp publish --area A` copies `out/` to `web/public/data/`, which is never committed.

## Curated YAML
Schemas are defined in `.claude/skills/curate-facts/SKILL.md`.
