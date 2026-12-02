# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M3 — Content (parts 1–9 pushed, part 10 report written; two items open)
Done when (ARCHITECTURE §11): all records are sourced and coordinate-checked.
- **Pipeline `15_content`** (`prague_pipeline/content/`):
  - Writes `content.json.gz` (format in `docs/schemas.md`).
  - `pp check-coords` checks each record against OSM (20 m node, 25 m outline), Wikidata (150 m, or half `extent_m`), or a building wall for records with no ids. Unconfirmed records are not shipped.
  - Current check: 343 of 347 located content records confirmed, plus all 81 landmark models. 4 are not shipped: 3 street-art pieces and the Wenceslas Square rink.
- **Records:**
  - 51 landmark facts (plus 80 notable summaries)
  - 48 curiosities
  - 19 street-art pieces
  - 101 places: government, utilities, services, sports and pools, cemeteries, coach parking
  - 12 office centres and 33 companies (ARES)
  - 7 district-economics records (rents marked as estimates)
- **Web:**
  - `PlaceInfo` facts and sources; curated search kind 5.
  - Discovery and collection (localStorage), with markers that dissolve in. Pins mark curiosities; boards of colour blocks mark street art, never the artwork. Markers stand on roofs.
  - Services lens; district economy card; "About the data" dialog.
- **User fix list (2026-12-02):**
  - Done:
    - Old Town Hall roof (`clip_margin_m`);
    - tunnel portals (`pack/portals.py`: one per tunnel, cutting in front, hill behind, no hill under other lines, trees cleared, smaller walls);
    - decks over buildings (`pack/bridge_lift.py`, Florenc);
    - building names from their only public place;
    - walls (`pack/walls.py`, kind 4: Castle, Vyšehrad, Hunger Wall, bastions, garden walls).
  - Open: item 4 (rail and tram on several levels, e.g. Wilsonova by the museum).
- **Interim efficiency report:** `docs/EFFICIENCY_REPORT.md`. It proposes 5 setup changes for your approval.

## Next steps
1. **Item 4: multi-level junctions.**
   - Find tram and rail lines that end where a tunnel, bridge or `layer≠0` way continues: a tunnel shorter than 60 m gets no portal and its path is not drawn.
   - Draw short underpasses as open cuttings, and check that line ends join.
2. **Tourism seasonality:** the monthly guests for Prague are in the ČSÚ open-data table CRU02M, a CSV over 10 MB. It needs your OK to download.
3. **Vítkov tram underpass:** yard tracks look stepped where many short rail-bridge decks meet. Compare with a pre-M3 build.
4. **Clean-up:** `places.V1` and `U1` hospital and HQ records duplicate some OSM POIs in search (same name twice).

## M2b backlog (from docs/visual-benchmark.md 2026-12-01)
- Near-tree crown gaps
- Ground-floor portals and shopfronts
- Cubist villas
- Facade variety
- Night lighting
- Low-confidence landmark positions

## Blockers / decisions for you
- **Setup changes** proposed in the efficiency report:
  - researcher shell for the validators;
  - briefs that list sibling batches;
  - at most 4 parallel researchers;
  - helpers kept in `tests/e2e/tools/`;
  - a CLAUDE.md testing note.
- **Temporary worktree** `D:\Programming\ai_projects\praha-ab` (pre-M3 build for the perf A/B): the sandbox blocks me from removing it. See the cleanup note in the session report.
- **Carried over:**
  - Era accuracy is 57.4 % against the 85 % target.
  - Orthophoto roof colours have no stated licence.
  - ZSJ 342068 has no census row.
  - Vítkov is recorded twice.

## Latest perf / benchmark
- Perf (2026-12-02, UHD 630, Medium mean of means):
  - pre-M3 build, same day: 25.38 ms;
  - M3 parts 1–4: 25.47 ms;
  - with walls and portals: 25.56 ms (worst Malá Strana tower 34.4 ms, at most 294 draws).
  So M3 costs +0.2 ms in all.
- Visual benchmark: **3.13** (2026-12-01).
