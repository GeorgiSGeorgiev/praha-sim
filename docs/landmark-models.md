# Landmark models: the data-driven pipeline

Recognisable buildings are not drawn from the era rules. Their **sourced dimensions** live in
`data/curated/landmark_models.*.yaml`, and the web builds **our own low-poly parametric models** from
them. No meshes, photos or textures from third parties. Adding a landmark is normally **data only**:
a record with parts whose `type` names an existing generator.

```
data/curated/landmark_models.*.yaml   sourced records (curate-facts rules + this schema)
  └─ pipeline/prague_pipeline/landmarks/schema.py    part types, allowed keys, validation (pp validate-curated)
  └─ pipeline/prague_pipeline/landmarks/parts.py     curated part -> compact JSON part (one function per type)
  └─ pipeline/prague_pipeline/landmarks/placement.py position (5514 frame), wall snapping, hide/clip of the IPR massing
       -> web/public/data/landmarks.json              (docs/schemas.md "landmarks.json")
  └─ web/src/render/landmarks/generators/<type>.ts   one generator per part type (registry in generators/index.ts)
  └─ web/src/render/landmarks/landmark-layer.ts      all landmarks in three meshes per cell (main, near detail, far shell)
```

## Record
Common fields of `curate-facts` (`id`, `name`, `location {lat, lon, osm, wikidata}`, `sources`, `verified`,
`confidence`, `note`) plus:
- `kind`: what the landmark is (`church`, `church-towers`, `tower`, `gate-tower`, `town-hall-tower`, `theatre`,
  `museum`, `palace`, `synagogue`, `station`, `pavilion`, `monument`, `hall`, `dome-building`, `roof-landmark`,
  `lattice-tower`, `tv-tower`, `dancing-house`). It picks the default part type and opening style only.
- `height_m`: total height above ground (top of the tallest finial).
- `colours {wall, roof, trim}` (#RRGGBB, always estimates), `materials`, `window` (rect|arched|segmental|lancet|round).
- `parts`: the list below. A part without `type` is a `tower`.

**Numbers:** every number is `{ value: n, source: i }`, `{ value: n, measured: osm }` or
`{ value: n, estimate: true }`, optionally with `note`. Heights are metres above the landmark's ground.
Bearings are compass degrees (0 = north, clockwise). Plans are measured from OSM outlines where possible
(OSM `building:part` ways via Overpass are the best free source of part heights).

## Part types
Common keys: `name`, `type`, `lat`/`lon` (part centre), `osm`, `plan` (square|rect|octagon|hexagon|circle),
`plan_w_m` (across the front), `plan_d_m` (front to back), `azimuth_deg` (bearing the front faces),
`bottom_m` (start height when the part stands on the structure: a dome, a roof turret), `from_ground: true`,
`role: skip` (documented but not drawn, the IPR body is kept). Colour overrides per part: `colours {wall, roof, trim}`.

| type | what it draws | keys (besides the common ones) |
|---|---|---|
| `tower` | body, cornice, plinth, gallery, staged upper body, roof, corner turrets, spirelets, finial, clock dials, openings | `body_top_m`, `roof` (flat, cap, pyramid, tented, hipped, spire, helmet, onion, dome), `roof_top_m`, `lantern_top_m`, `gallery_m`, `gallery_w_m`, `turrets {count, base_m, top_m, dia_m}`, `spirelets {count, base_m, top_m, dia_m}`, `stages [{plan, across_m, from_m, to_m}]`, `drum {plan, across_m}`, `passage {width_m, height_m}`, `clock_d_m`, `clock_y_m`, `calendar_d_m`, `calendar_y_m`, `openings_style` (gate, church, plain) |
| `hall` | a rectangular block with its roof (a nave, a station hall, a pavilion); hides IPR buildings mostly inside it | `body_top_m` (eave), `roof` (gabled, hipped, barrel, mansard, flat, skillion), `roof_top_m` (ridge), `apse {diameter_m, top_m}` (at the back), `windows {rows, per_side, shape}`, `tiers` (a composed wall on all four sides) |
| `shed` | an arched steel-and-glass train shed or a platform canopy; hides IPR buildings mostly inside it like a hall | `plan: rect`, `plan_w_m` (span), `plan_d_m` (length along the tracks), `azimuth_deg` (along the tracks), `body_top_m` (springing: column tops), `roof_top_m` (crown), `bay_m` (rib and column spacing), `glazed_share` (glass share of the span round the crown), `end_clear_m` (open height under the end screens), `column_rows` (2 at the sides, 1 central for a canopy); colours: wall = steel, roof = glass, trim = sheet metal |
| `facade` | a composed front on a real wall: wall plane, window grid, ground floor, giant or storey orders, cornice, attic with balustrade and statues, central or side projections, pediment, gable | `from {lat, lon}`, `to {lat, lon}` (wall ends, measured on the OSM outline), `faces_deg`, `base_m`, `eave_m`, `storeys`, `bays`, `ground` (plain, rusticated, arcade, portal, shopfront), `order {kind: pilaster or column or half_column, style: tuscan or doric or ionic or corinthian, count, from_m, to_m}`, `attic {height_m, balustrade, statues}`, `risalit {at: centre or ends or both, width_m, protrude_m, top_m}`, `pediment {width_m, height_m, shape: triangle or segment}`, `gable {shape: triangle or stepped or curved or volute, width_m, height_m, steps}` |
| `fronts` | a composed front on **every** outer wall of the landmark's own building (`landmarks/fronts.py`): walls from the IPR outline, heights from the IPR roof edge over each wall; party walls, walls with a `facade` of their own and tower models are left out | `eave_m` (the wall height the tiers are written for), `bay_m`, `tiers`, `stretch: true` (always fill the wall), `eave_fixed: true`, `cap_m` (flat top behind the front), `courts: true`, `faces_deg` + `faces_spread_deg`, `min_len_m` |
| `body` | the landmark's **own building**, drawn once by the model from its measured roof faces and walls; the city layer leaves it out and the roof is cut open under the record's towers (`landmarks/{body,cut}.py`). Use it for every church and palace: it is what keeps two buildings from showing | `areas [{lat, lon, radius_m, above_m, colours}]`, `also [{lat, lon}]` (more IPR buildings that belong to it), `upper {from_m, bay_m, min_len_m, tiers}` (walls over lower roofs; a church without it gets windows there by itself, any other building with `auto_upper: rect` or `arch`), `colours` |
| `crest` | gilding of a big roof: a railing round the flat top and studs on the steep sides, placed on the IPR roof faces | `above_m`, `grid_m`, `lat`/`lon` + `radius_m` |
| `portico` | free-standing columns with entablature and a pediment in front of a facade | `faces_deg`, `width_m`, `depth_m`, `columns`, `column_h_m`, `base_m`, `pediment_h_m` (0 = flat attic), `style` |
| `statue` | a stylised monument on a plinth (never a reproduction of the artwork) | `form` (equestrian, standing, group, column, obelisk), `plinth_w_m`, `plinth_d_m`, `plinth_h_m`, `figure_h_m`, `azimuth_deg` (where the figure faces) |
| `lattice` | an open steel lattice tower (Petřín) | `profile_m [{height_m, width_m}]`, `ring_m`, `ring_w_m`, `cabin_bottom_m`, `cabin_top_m`, `mast_top_m` |
| `tv-tower`, `dancing-house` | one-off generators | see `landmark_models.A.yaml` |

### Tiers (`facade`, `fronts`, `tower`)
`tiers` compose a wall from bottom to top; on a `tower` they go round every side (or side of the drum). They
replace the window grid, orders and openings of the older keys. The numbers are read off how the building
looks, so the part carries `tiers_estimate: true`; shapes are plain and our own (no ornament is copied).
Per tier: `from`, `to` (m above ground), `kind` (rect, arch, segment, lancet, round, louvre, loggia, blind,
clock, clock-dark, pediment, none), `bays`, `w`, `h`, `sill`, `panes: [across, up]`, `order` (pilaster,
column, paired), `shaft` (half width), `rust`, `cornice` (depth), `hood` (triangle, segment), `balustrade`,
`statues`, `proud` (m in front of the wall), `span: [0..1, 0..1]`, colours `wall`, `frame`, `glass`.
Church towers and domes without tiers get stages, louvred belfry windows and drum windows by themselves
(`churchTiers` in `generators/tower.ts`). `finial: cross|ball|none` tops a tower, inside its height.
`notable: <id>` names the record of the body in `notable_buildings*.yaml` when the ids differ.
`snap: false` keeps a facade line inside the outline (a wall behind a terrace) where it is written.
Preview without a pack: `uv run pp.py landmarks --out FILE` writes the landmarks.json in seconds.

More tier kinds: `portal`, `niche`, `rose`, `studs`, `clock-glass`; order `buttress` (with `pin`, `flyers`).
More roofs: `wedge` and `flared-wedge` (gate towers), `flared` (hollow-sided cap), `bulb-lantern`, `bell-lantern`,
`double-lantern`. More tower keys: `battlements_m`, `dormer_clock_d_m`/`dormer_clock_y_m`, `spire_base`, `materials`
(where a part differs from the record). `gable`: also `arch`, `at: [0..1, …]` (a row of gables), `tracery` (rows of
blind arches this high), `ribs`, `panel`, `wall`. `facade`: `canopy`, `cap_m` (closes a front that stands before a
set-back wall). `materials` put stone blocks, bricks or tiles on the surfaces (`aMat`, fades with distance).

Round 4 (2026-12-23). Roofs: `square-dome`, `orb`, `cross`, `lantern-onion`, `square-lantern`, `tile-cone`. Tower keys:
`roof_w_m` (roof narrower than the walls), `from_ground` (the model draws the walls too), `pinnacles`, `obelisk`, `star`.
Facade keys: `bow` (curved front), `balconies`, `crown`, `knobs`, and gables `baroque` and `stepped-bay` with `window_m`.
`outline` on a `body`: a generator of its own draws the building over this outline (Dancing House).

Tower key `extra.legs` with `roof: orb`: a ball tank on legs (the gasholder of Libeň, 2026-12-28).

Round 5 (2026-12-24, from the user's photos). Tier kinds: `corbel` (row of small arches under a cornice), `ribbon` (one
long window), `round-portal`. Roofs: `gabled-spire` (`gable_h_m`, `pin_h_m`, `spire_w_m`), `onion-lantern`, `deck-hip`
(hipped roof round a railed flat top, front bowed by `bow_m`), `sails` (the two crossed shells of Emmaus). Gable
`renaissance`. `canopy` may be `hung`. `figures` on a facade: sculpture by form, place, height and colour
(`figures_estimate: true` is required). Part `dormers`: a row of dormers, roof windows or chimneys on the measured roof.
Preview a record alone: `web/tests/e2e/tools/lmview.mjs`.

M9 (2026-12-27), `landmarks/riverside.py`, `generators/riverside.ts`. Part `embankment`: a stone wall where the terrain
only has a slope, `from` – `to` along its foot (the street to the left of that way), with `vaults` (round windows by
`lat`/`lon`, `w_m`, `h_m`); it is not floodlit. Part `stairs`: the double stairs from Kampa, `steps`, up to the bridge deck.

## Buildings the IPR model joins
`data/curated/building_splits.yaml` cuts one IPR body into several buildings (castle wings, Powder Tower and Municipal
House); stage 03 does it. `match: point` in `notable_buildings*.yaml` ties a record to the building at that point only.

## Placement (pipeline)
- Positions go through EPSG:5514 (`pack/frame.wgs84_to_scene`), never straight from WGS84 to the local frame.
- `facade` ends snap to the nearest parallel IPR footprint edge within 4 m (the OSM and IPR outlines differ by
  up to a metre or two); the facade stands 0.15 m proud of that edge.
- `tower` parts hide buildings mostly inside them and clip the faces of a larger host above its eave.
- A `tower` part (not `plan: rect`) moves onto the IPR model's own tower when a compact IPR peak at least 0.6 x the part's top stands 0.7-4 m from its point (the top 30 % of the roof points there); an IPR roof wider than the model is clipped above the body. The 14_pack report lists the moves (`landmark_parts_snapped_to_ipr`).
  `hall` and `shed` parts hide buildings mostly inside them. `facade`, `portico` and `statue` never hide or clip.

- **Towers fit the measured ones** (`towerfit.py`): a church, gate or town-hall tower is moved, turned and sized onto the
  tower the IPR model measures there, with its eaves. Not fitted: `snap: false`, stages, a drum, or a plan written as
  `measured: ipr`. The log lists them as `towerFits`.

## Checks (run them after every landmark change)
1. `uv run pp.py landmarks --out FILE` prints the audit: roof holes, remnants of measured towers beside a model, doubled
   parts, broken tops. All must be 0 (two tops are left to the IPR model).
2. `LM=FILE npx vitest run landmark-holes` looks at every landmark from 16 sides and fails where one looks into a model
   (`ONLY=id,id` for some, `PART=0/4` to run in parts, `TRACE=1` names the code that drew the open surface). CI runs it on
   the built data. Naturally open models are listed in `OPEN`.
3. `?holes=1` in the app paints surfaces seen from behind magenta.
4. `node tests/visual/hotspots.mjs OUT --set landmarks`, and look at the sheets.

A preview with new landmarks over old tiles still shows the city layer's old building inside a new `body`; the pack removes it.

## Rendering
- Everything is merged into three meshes per 400 m cell: `main` (always drawn), `near` (fine detail: lattice members,
  balusters, window panels, statues, column flutes; dissolves out between 450 and 850 m) and `far`
  (a see-through shell for open structures; dissolves in over the same band). Both use the same dither
  as `render/fade.ts`, so detail always blends and never pops.
- Generators share the roof profiles and helpers in `generators/roofs.ts` and `geom.ts`.

## Adding a landmark
1. Research (the `fact-researcher` agent, curate-facts rules): OSM outline and `building:part` heights,
   official heights, plan sizes, facade composition (bays, storeys, columns, pediment, attic), colours as estimates.
2. Write the record with existing part types. `uv run pp.py validate-curated` checks it against `schema.py`.
3. Rebuild the pack stage (`uv run pp.py build --area pilot --stage 14_pack`), publish, and look at it with
   the benchmark viewpoints or `?cam=`.
4. A new part type is code: add `schema.py` keys, a `parts.py` converter, a generator in
   `web/src/render/landmarks/generators/`, register it, and add a pipeline test and a Vitest test.

## Technical works (part type `works`)

2026-12-29, `landmarks/works.py`, `generators/works.ts`, `yard.ts`, `scrapers.ts`; first used in
`landmark_models.U1.yaml` (Central Wastewater Treatment Plant). Rows are **scene metres** (x east, z south of Old Town
Square) and heights above the ground, read off the ČÚZK surface model and the orthophoto, so the part says `measured`
(from what) or `estimate: true`. Lists: `tanks` (`at`, `r`, `eave`, `top`, `roof`: `hub` cone with a round hub, `bell`
gas bell with braces, `disc`, `shaft` tower with a walk round an inner dome, `cone`, `flat`; `wall`, `cap`, `ribs`,
`legs`, `band`, `ladder`, `rail`), `walks`, `pipes` (corners become bends, a support every 9 m), `boxes`, `basins`
(`water` or a drained `floor`, `bridge` bearing), `lanes` (channels: `nu` x `nv`), `containers`, `trucks`, `cranes`,
`lamps`, `fences`, `trusses` (`from`, `to`, `w`, `h`, `end`: steel girders on both sides of a bridge deck). Each row stands on the drawn ground at its own place. Mapped buildings with 60 % of their footprint
under the tanks and boxes are hidden. Railings, ribs and rungs are in the near band and dissolve. Bridges of basins with
water turn once in 15 minutes (`scrapers.ts`, one instanced mesh). The ground has no pits, so water and floors lie a hand
over it. Trees that stand in a tank, box or basin are taken out
(`trees_cleared_at_works` in `pp stats`). Yards and lanes on mapped industrial, utility and transport land are asphalt as wide as mapped,
for every works in the city (`pack/dtm_ground.py`, `yards`). There is no key for guards, cameras or alarms, on purpose.
