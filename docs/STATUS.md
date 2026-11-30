# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2b — Prague look (round 7: parts 1–3 of 4 done; visual gate NOT met)
Done when (ARCHITECTURE §11): the visual benchmark averages ≥ 4/5 and the era lens shows no glaring district errors.
- User decisions (2026-11-29/30):
  - push at the end of each part; report misses honestly; **everything must be free**
  - IPR tree points approved; CC0 ambientCG textures allowed (none used yet)
  - "get this phase as good as possible before proceeding" (2026-11-30)
  - **every LOD change must blend, never pop**, now and for future vehicles and pedestrians (memory: blend-detail-changes)

## Round 7 (2026-11-30), user requests 0–10 (git log, `docs/schemas.md`)
- **Part 1 (pushed):**
  - **Ground floors** (`buildings/ground-shader.ts`): shopfronts with piers, stall riser, frames, doors and signs; one street door per building (estimate); barred historic windows; garages; arcades; socle.
  - **Towers:** window shape `tower` (sparse openings) for slender non-residential buildings and `none` for technical ones (TV tower). Tall slim volumes above the eave get edge role 7. Spires stay roofs.
  - **Vanishing faces fixed:** steep faces are drawn with both windings (`worker/steep.ts`).
  - **Data fixes:**
    - Phantom RÚIAN objects are dropped (90, including the box on Charles Bridge).
    - Bridges are kept at every LOD.
    - OSM parks the inventory misses get estimated trees (Mahlerovy sady, Vítkov, Kampa …).
    - Area places come first in the panel and in search (Palladium is the mall, not the pharmacy).
- **Part 2 (pushed):**
  - **Cross-fades:** tiles cross-fade on LOD change (`render/fade.ts`), and trees swap model per tree by dither.
  - **Far canopy:** far tiles carry a tree-canopy ground class, coloured by season.
  - **Shadows** (`render/shadows.ts`): two texel-snapped cascades (near plus a 4× wider far one), so zoomed-out views keep their shadows and panning does not shimmer.
  - **Light:** Neutral tone mapping, a warm sun and a cool sky light.

- **Part 3 (pushed): era check**
  - **Cross-check** (`era/crosscheck.py`, report `ruian_year_check`):
    - OSM start_date copies the RÚIAN year, so it is not independent (512 of 536 agree).
    - Two thirds of exact RÚIAN years from 1990 on are later than Wikidata's date: they are reconstruction approvals.
    - Such years are now "built or rebuilt" evidence and are no longer ground truth. The panel shows them as a probable reconstruction.
  - **Other fixes:**
    - Ambiguous buildings draw their era per block.
    - Mansard slopes stay roof.
    - Trees keep clear of bridge decks.
    - Shop nodes snap to their facade.
  - **Accuracy:** held-out 0.575 on the cleaned labels (the 0.642 before was partly circular).
  - **No open per-building dating source exists:** IPR has none; NPÚ ÚSKP (CC BY-SA) has no dating; the Památkový katalog has no open licence.

## Next steps (in order)
1. **Part 4: landmark models (user points 4, 7).**
   - Our own parametric models, built from curated, sourced dimensions: Petřín lookout tower (lattice), Žižkov TV tower (pods), Old Town Hall tower and astronomical clock, the Charles Bridge towers, Týn, St Vitus, the National Theatre, the National Museum, the Dancing House, the Powder Tower …
   - The info panel says "landmark model" instead of "drawn from era rules".
2. Benchmark round with visual-reviewer after parts 3 and 4; then decide on M3.
3. **Perf:** recover Medium on the UHD 630.
   - Ideas: shorter far cascade on Medium, fewer receivers past 1.5 km, a cheaper ground-floor path, a cap on simultaneous fades.
   - Warm up the FADE shader variants at start (first fades compile mid-frame).

## Blockers / decisions for you
- **Perf on the UHD 630 got worse with the new look:** Medium mean 19–36 ms (was 15–30), Low 15–27 ms (was 15–24). Is the trade-off accepted, or should part of it be bought back on Medium?
- **Visual gate:** 2.95 after round 6 (not rescored for round 7 yet).
- **Accuracy:** era accuracy is 57.5 % on honest labels against the 85 % target. The main errors are within neighbouring eras (classicism vs historicism, Art Nouveau vs historicism). A sourced notable list (part 4) is the main lever.
- **Orthophoto roof colours:** blocked, because no open licence is stated.
- **Carried over:**
  - ZSJ 342068 has no census row.
  - 477 buildings have estimated heights.
  - 40 % of roads use the default speed.

## Latest perf / benchmark
- Perf (2026-11-30, round 7, UHD 630, 1920×1080):
  - Medium: mean 18.9–35.7 ms, p95 ≤ 40.1, draws ≤ 182, tris ≤ 2.16 M.
  - Low: mean 15.1–27.3 ms, p95 ≤ 27.1.
- Visual benchmark: 2.95 (2026-11-30, round 6), with the history in `docs/visual-benchmark.md`.
