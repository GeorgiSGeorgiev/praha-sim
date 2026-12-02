---
name: curate-facts
description: Create or update hand-verified facts in data/curated/*.yaml (landmarks, notable buildings, curiosities, street art, companies and office centres, constructions, events calendar, district economics, district style priors). Use whenever adding any real-world fact, place, date, number or description to the game.
---

# Curating real-world facts

## Non-negotiables
0. **Free sources only.** Use only sources and services that are completely free to access and use: no paywalls, subscriptions, paid APIs or paid datasets. If a fact is only available behind payment, report it as unverifiable.
1. **Every record has `sources` (≥1, preferably primary or official) and `verified` (ISO date).** No source, no record.
2. **Use our own wording.** Never paste or closely paraphrase third-party text: Atlas Obscura, Wikipedia, travel guides, Street Art Cities. Facts are free; prose is not. Keep summaries short (≤ 300 characters).
3. **Coordinates must match reality.** Cross-check against an OSM object (`osm: way/123`) or Wikidata (`wikidata: Q…`). If position accuracy is worse than about 20 m, set `confidence: low`.
4. **Mark uncertainty honestly:** `confidence: high|medium|low`, and `estimate: true` for any derived number. Dates that change (construction status, street art, company addresses) need a fresh `verified`.
5. **Images:** only Wikimedia Commons files, recorded with `author` and `license`. No logos. No reproductions of artworks as game textures.
6. **Names:** give the Czech official name plus an English name. Brands appear as text only, used only to identify the place.

## Common schema (all files)
```yaml
- id: kebab-case-unique            # stable forever
  name: { cs: "Tančící dům", en: "Dancing House" }
  location: { lat: 50.07549, lon: 14.41418, osm: "way/24399446", wikidata: "Q160669" }
  district: "Praha 2"              # municipal district (městská část)
  summary: { en: "...", cs: "..." }  # own words, ≤ 300 chars each
  sources:
    - { url: "https://...", title: "...", accessed: 2026-11-28 }
  verified: 2026-11-28
  confidence: high
  estimate: false
  image: null                      # or { commons: "File:X.jpg", author: "...", license: "CC BY-SA 4.0" }
```
The `osm` and `wikidata` IDs in the example are illustrative; always look them up. Never copy them from this file.

## Type-specific fields
| File | Extra fields |
|---|---|
| `landmarks.yaml` | Same `id` as the landmark model / notable record. `built` (year or [from, to]), `architect` (plain names, no English role notes), `style: {en, cs}`, `height_m: {value, source: i} \| {value, estimate: true} \| null`, `facts: [{en, cs}]` (3–5) |
| `places.yaml` | `type: service \| utility \| government \| sports \| pool \| cemetery \| tourism \| coach_parking`, `subtype` (free text key), optional `built`, `facts` |
| `office_centres.yaml` | `address`, `tenants: [names]` (from the official site, as text), optional `built` |
| `notable_buildings.yaml` | `era` (E01–E15), `style_variant`, `built`, `architect`, `facade_notes` (materials, colours, window rhythm, signature details), `override: {…facade params…}` |
| `curiosities.yaml` | `hint` (district-level, no exact location), `reveal_radius_m` (default 150), `kind` (art, history, oddity, bunker…) |
| `street_art.yaml` | `artist`, `year`, `ephemeral: true`, `legal_wall: bool`, `link` (artist or catalogue page). The game shows a placeholder, never the artwork. |
| `companies.yaml` | `company`, `address`, `office_center` (id or null), `source_type: ares \| official \| other` |
| `constructions.yaml` | `status: planned \| under_construction \| completed`, `start`, `expected_end`, `owner`, `before`, `after`, `effects: {happiness_radius_m, happiness_delta, network_changes}` |
| `events_calendar.yaml` | `recurrence` (RRULE-like or fixed dates), `venues`, `effects` (crowds, closures, noise) |
| `districts_econ.yaml` | Per metric: `{value, unit, year, sources, estimate}` |
| `district_style_priors.yaml` | Per cadastral area: `era_shares: {E05: 0.7, …}` with a short sourced rationale |

## Architecture files (M2b; checked by `pp validate-curated`, vocabulary in `pipeline/prague_pipeline/era/codes.py`)
Codes:
- Eras `E01`–`E15` (ARCHITECTURE §7A.2).
- Typologies `T01` worship, `T02` school, `T03` hospital, `T04` garage, `T05` hut/shed, `T06` kiosk/pavilion, `T07` transport building, `T08` technical/utility. A typology is a separate field, not an era.

All records also carry the common fields (`id`, `name`, `sources`, `verified`, `confidence`). Ranges are `[min, max]`. Typical values are `estimate: true`.
```yaml
# district_style_priors.yaml: one record per cadastral area (KÚ)
- id: ku-727091
  ku: "727091"                      # 6-digit KÚ code (as in 01_boundaries)
  name: { cs: "Malá Strana", en: "Malá Strana" }
  district: "Praha 1"
  era_shares: { E03: 0.55, E05: 0.2, … }   # share of today's buildings by visible (facade) era; sums to 1
  wealth: rich                      # rich | mixed | plain: historic wealth, drives ornament level
  heritage_reserve: true            # mostly inside the Prague Heritage Reservation
  notes: { en: "…", cs: "…" }       # ≤ 300 chars, own words: how it formed and was reshaped
# era_params.yaml: one record per era (E01–E15) and typology (T01–T08)
- id: e05-historicist
  code: E05
  years: [1860, 1914]               # main building period in Prague
  variants: [{ key: rich, name: {cs, en} }, { key: plain, name: {cs, en} }]   # style_variant = 1-based index
  floors: [3, 6]                    # typical above-ground floors
  storey_h: [3.2, 3.8]              # m floor-to-floor, upper storeys
  ground_h: [3.8, 4.8]              # m, ground floor
  bay_w: [2.6, 3.4]                 # m, window-axis spacing
  window: { w: [1.1, 1.3], h: [1.9, 2.3], shape: rect }   # rect|segmental|arched|lancet|square|ribbon|panel|curtain|multipane
  wall_material: plaster            # plaster|stone|brick|ceramic_tile|concrete|glass|metal|timber
  roof: { shapes: [hipped, mansard], material: tile, dormers: few }   # material tile|slate|sheet|copper|bitumen|glass|green; dormers none|few|many
  ground_floor: [shopfront, portal, plain]   # plain|shopfront|portal|arcade|garage|residential|lobby, most common first
  corner: [oriel, turret, chamfer]  # none|oriel|turret|rounded|chamfer
  ornament: [2, 6]                  # 0 (none) … 7 (richest)
  details: [cornice, string_course, window_surround, balcony_iron]   # kit vocabulary (DETAILS in codes.py)
# era_palettes.yaml: typical present-day colours per era (and optionally per KÚ)
- id: e03-wall-mala-strana
  code: E03
  part: wall                        # wall | trim | roof | ground_floor
  ku: ["727091", "727121"]          # optional; omit for the era default
  colors: ["#E9D9B5", "#D9B88A"]    # sRGB hex approximations of the colours the sources name (estimate: true)
  weights: [2, 1]                   # optional, same length as colors
  variation: wide                   # wide | medium | narrow: how much neighbours differ
# wikidata_styles.yaml: Wikidata architectural-style item (P149 value) → era
- id: wd-q840829
  wikidata: Q840829
  name: { cs: "barokní architektura", en: "Baroque architecture" }
  code: E03
  variant: null                     # optional variant key from era_params
# notable_buildings.yaml: type-specific fields above, plus
  typology: null                    # optional T code
  override: { era: E14, wall: "#…", trim: "#…", roof: "#…", wall_material: glass, roof_material: sheet,
              window: curtain, bay_w: 1.5, ornament: 0, ground_floor: lobby, corner: rounded, details: [canopy] }
  # location must carry `osm` (way/relation of the building) or `wikidata`, used to match the footprint
# era_labels.yaml: sourced era labels for ordinary buildings (accuracy test set)
- id: label-727415-…
  location: { lat: …, lon: …, osm: "way/…" }   # the building outline in OSM
  ku: "727415"
  label: facade                     # facade (visible style) | structure (construction date)
  code: E05
  variant: plain                    # optional
  built: 1897                       # year or [from, to]
```

## Workflow
1. Batch the research with the `fact-researcher` agent: give it the file, the target list and this skill name.
   - **At most 4 researchers at once.** Six in parallel hit the 5-hour usage limit in M3.
   - **Parallel briefs list the siblings:** the ids, objects and areas every other running batch covers, so no two batches research the same object.
2. Validate (the researcher runs both before returning; re-run them after merging batches):
   - `uv run pp.py validate-curated`: schema check, duplicate IDs, coordinates inside the Prague boundary, sources present. Content files are checked by `prague_pipeline/content/schema.py`.
   - `uv run pp.py check-coords --area pilot`: each position against its OSM object (20 m node, 25 m outline) and Wikidata point (150 m). A failure stops `15_content`.
3. Spot-check about 10% of new records yourself, especially numbers and coordinates.
