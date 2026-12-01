# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M3 — Content (parts 1–2 of 10 done)
Done when (ARCHITECTURE §11): all records are sourced and coordinate-checked.
- User decisions:
  - 2026-12-01: M3 started with the M2b visual gate still open (3.13 of 4.0). The M2b list below is a backlog for later polish rounds.
  - Standing rules: push at the end of each part; everything free; estimates shown as estimates; every LOD change blends.
- Plan: 10 parts, each pushed on its own:
  1. Plumbing and landmark facts
  2. Curiosities
  3. Street art
  4. Services, utilities, government
  5. Sports, pools, cemeteries
  6. Tourism
  7. Companies
  8. District economics
  9. "About the data" screen
  10. Interim efficiency report (`docs/EFFICIENCY_REPORT.md`, interim section)

## M3 part 1 (2026-12-01), pushed
- **Pipeline `15_content`** (`prague_pipeline/content/`):
  - Loads the content YAML files and checks every position against its OSM object and Wikidata point. A failure stops the build, and `pp check-coords` lists the failures.
  - Links records to buildings and writes `content.json.gz`. `pp publish` adds it to index.json. Format in `docs/schemas.md`.
- **Data:** `landmarks.L1–L4.yaml`, 51 landmark facts records (3–5 facts each, en and cs), merged with the 80 notable summaries.
  - All are coordinate-checked: 51/51 landmarks, 80/80 notable, 81/81 models.
  - Confidence is medium, from Wikipedia and Wikidata sources. Heights the sources do not publish are marked as estimates.
- **Web:**
  - `data/content.ts`, `ui/PlaceInfo.tsx`: summary, facts, dates, estimate badges, sources and verified date, and an opt-in Commons photo.
  - Statues with no building open as places (`Selection.place`).
  - Search kind 5 (curated places), ranked before streets.
- **Tests:** `pipeline/tests/test_content.py` (plus a `-m data` invariant), `web/tests/unit/content.test.ts`, and the e2e `content.spec.ts`, added to the CI matrix.
- Dev helper: `web/tests/e2e/shot-search.mjs` searches a place and takes a screenshot.

## M3 part 2 (2026-12-01), pushed
- 48 curiosities (`curiosities.C1–C4.yaml`, 45 in the pilot), all coordinate-checked.
- Discovery (`data/discovery.ts`): view centred within the reveal radius, camera within 350 m. Finds are kept in localStorage (`data/found.ts`), announced, and get a marker that dissolves in (`render/content/markers.ts`, one draw call, hidden while empty).
- `ui/Collection.tsx`: found n/N, district hints, reset. Hidden places stay out of search and panels until found.
- Perf A/B on the same machine: pre-M3 25.38 ms against 25.47 ms, Medium mean of means, at most 290 draws. No measurable cost.

## Next steps (M3)
3. Street-art gallery: placeholders only, never the artwork.
4. Places: government, utilities and services, new OSM categories, and a services lens. Then parts 5–10.

## M2b backlog (from docs/visual-benchmark.md 2026-12-01)
- Near-tree crown gaps
- Ground-floor portals and shopfronts
- Cubist villas
- Facade variety
- Night lighting
- Low-confidence landmark positions

## Blockers / decisions for you
- **Carried over:**
  - Era accuracy is 57.4 % against the 85 % target.
  - Orthophoto roof colours have no stated licence.
  - ZSJ 342068 has no census row.
- **Duplicate record:** Vítkov exists twice (`vitkov-memorial` as a model, `vitkov-national-monument` as a notable record). Both are outside the pilot. To unify later.

## Latest perf / benchmark
- Perf (2026-12-01, M3 part 2, UHD 630): Medium mean of means 25.5 ms. A pre-M3 build on the same day measured 25.4 ms, against round 8's 24.2 ms on another day. Worst viewpoint: Malá Strana tower 33.9 ms, at most 290 draws.
- Visual benchmark: **3.13** (2026-12-01).
