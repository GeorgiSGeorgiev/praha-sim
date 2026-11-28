---
name: curate-facts
description: Create or update hand-verified facts in data/curated/*.yaml (landmarks, notable buildings, curiosities, street art, companies and office centres, constructions, events calendar, district economics, district style priors). Use whenever adding any real-world fact, place, date, number or description to the game.
---

# Curating real-world facts

## Non-negotiables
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
| `landmarks.yaml` | `built`, `architect`, `style`, `height_m`, `facts: [{en, cs}] (3–5)`, `model: osm-s3db \| custom \| procedural` |
| `notable_buildings.yaml` | `era` (E01–E15), `style_variant`, `built`, `architect`, `facade_notes` (materials, colours, window rhythm, signature details), `override: {…facade params…}` |
| `curiosities.yaml` | `hint` (district-level, no exact location), `reveal_radius_m` (default 150), `kind` (art, history, oddity, bunker…) |
| `street_art.yaml` | `artist`, `year`, `ephemeral: true`, `legal_wall: bool`, `link` (artist or catalogue page). The game shows a placeholder, never the artwork. |
| `companies.yaml` | `company`, `address`, `office_center` (id or null), `source_type: ares \| official \| other` |
| `constructions.yaml` | `status: planned \| under_construction \| completed`, `start`, `expected_end`, `owner`, `before`, `after`, `effects: {happiness_radius_m, happiness_delta, network_changes}` |
| `events_calendar.yaml` | `recurrence` (RRULE-like or fixed dates), `venues`, `effects` (crowds, closures, noise) |
| `districts_econ.yaml` | Per metric: `{value, unit, year, sources, estimate}` |
| `district_style_priors.yaml` | Per cadastral area: `era_shares: {E05: 0.7, …}` with a short sourced rationale |

## Workflow
1. Batch the research with the `fact-researcher` agent: give it the file, the target list and this skill name.
2. Validate: `uv run pp.py validate-curated` (schema check, duplicate IDs, coordinates inside the Prague boundary, sources present).
3. Spot-check about 10% of new records yourself, especially numbers and coordinates.
