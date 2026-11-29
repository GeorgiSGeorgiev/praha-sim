# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2b — Prague look (parts 1–2 of 3 done; paused for user review)
Done when (ARCHITECTURE §11): the visual benchmark averages ≥ 4/5 and the era lens shows no glaring district errors.
- Plan: part 1 = research + classifier + era lens (done); part 2 = `05_facade_params` + LOD1 shader facades (done); part 3 = LOD0 kits + notable tier + benchmark loop.
- User decisions (2026-11-29): push at the end of each part; pause for review after each part; CC0 ambientCG textures OK (~6 × 1K); report the era accuracy honestly if it misses 85 %; calibrate toward district shares (done); **everything must be free**.

## Part 1 (research, classifier, era lens), in short
- The guide is split per era (`docs/architecture-of-prague/`) with curated priors, params, palettes, 68 notable buildings, a Wikidata style map and 149 labels. All of it is low confidence, because free sources hold few measured facade numbers.
- `04_era_classify`: held-out era accuracy is **64.3 %**, against a target of 85 %. A damped per-KÚ calibration toward the researched shares brings interwar in Staré Město from 13 % to 8 % and in Nové Město from 26 % to 16 %.
- Era lens at `?lens=era`; info-panel era lines; RÚIAN census-period years are shown as periods.

## Part 2 result (2026-11-29)
- **`05_facade_params`** (`pipeline/prague_pipeline/facade/`):
  - Edge roles, as a share of wall length: party 33 %, open 26 %, courtyard 21 %, street 20 %.
  - Floors and storey heights come from the real eave height; bays come from real frontage ÷ era bay width.
  - Ground floors: 3,872 shopfronts from OSM shops, 2,956 portals, plus garages and lobbies.
  - Also corners (oriels and turrets on rich corners, chamfers, rounded), ornament by wealth and prominence, and era × district palette colours. Green roofs are a 20 % estimate.
- **Pack:** section 2 now holds all record fields; section 3 holds 4 bytes per footprint edge, mapped onto simplified LOD edges. The initial download is 5.0 MB.
- **LOD1 facade shader** (`web/src/render/buildings/facade-shader.ts`):
  - window grid by floors × bays, with shapes by era (rect, arched, ribbon, curtain, panel, lancet…)
  - shopfronts and portals, a ground-floor band, surrounds, cornice, panel joints, rustication
  - blank party walls (exposed fire walls above lower neighbours), night window lights
  - a distance fade, and tiers (Low skips fine detail)
- **Perf lesson:** `flat` varyings doubled the frame time on Windows (ANGLE/D3D11 rewrites indexed draws). With them removed, Medium mean is 13.9–23.0 ms on the UHD 630, which is +0.6–3.6 ms over the build without facades. Profile with `?facade=0|1|2` and `npm run perf -- --query …`.
- **First visual benchmark: 3.05 / 5** (gate 4.0; lowest: vysehrad-cubist 2.3).
  - Afterwards I added roof weathering, a ground-floor band and a bolder cornice (not re-scored).
- **Tests:** pipeline 113 + data tests (section 3 invariants, party walls blank); web 37 unit.

## Next steps (M2b part 3, in order)
1. **User review of the new look** (live site after the push).
2. LOD0 kits: cornice and string-course sweeps, window surrounds and pediments, dormers, balconies and oriels, shopfront frames, panel loggias. BatchedMesh with tier-radius activation; CC0 ambientCG textures (ask before each download set).
3. Notable tier: check the 68 overrides (many "from memory") and add a cubist override set for Vyšehrad.
4. Visual fixes from the review:
   - era materials (E14 curtain-wall glass, E08 ceramic tiles)
   - per-plot variation in historic streets
   - fewer flat grey modern boxes on Wenceslas Square and Národní
5. Benchmark loop to ≥ 4.0 (up to 4 rounds), a final perf check, STATUS, close M2b.

## Blockers / decisions for you
- **Visual target:** a score of 4/5 likely needs part 3 kits plus better colour data. Without the orthophoto, facade and roof colours remain estimates.
- **Accuracy:** 64 % vs the 85 % target. Sourced facade labels for ordinary tenements would help most.
- **Orthophoto roof colours and historical orthophotos (1938–88): blocked**, because no open licence is stated. Contact hribal@ipr.praha.eu if you want to ask.
- IPR tree points: licence unconfirmed; OSM trees are used.
- **UHD 630:** Medium does not hold 60 fps at the dense viewpoints (mean 20–23 ms at Old Town Square, Pařížská, Národní, night). Iris Xe is untested.
- Carried over: ZSJ 342068 has no census row; 477 buildings have estimated heights; 40 % of roads use the default speed; weirs show as water steps.

## Latest perf / benchmark
- Perf (2026-11-29, UHD 630, Medium): mean 13.9–23.0 ms, draws 31–136, tris ≤ 1.16 M, initial 5.0 MB. Low: mean 13.3–20.3 ms.
- Visual benchmark: 3.05 (2026-11-29, part 2), with the score history in `docs/visual-benchmark.md`.
