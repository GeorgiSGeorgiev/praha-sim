# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2b — Prague look (part 1 of 3 done; paused for user review)
Done when (ARCHITECTURE §11): the visual benchmark averages ≥ 4/5 and the era lens shows no glaring district errors.
- Plan: part 1 = research + classifier + era lens (done); part 2 = `05_facade_params` + LOD1 shader facades; part 3 = LOD0 kits + notable tier + benchmark loop.
- User decisions (2026-11-29): push at the end of each part; pause for review after each part; CC0 ambientCG textures OK (~6 × 1K); report the era accuracy honestly if it misses 85 %; **everything must be free**.

## M2b part 1 result (2026-11-29)
- **Research:**
  - The guide is split into `docs/architecture-of-prague.md` plus one file per era in `docs/architecture-of-prague/`.
  - Curated: `district_style_priors.yaml` (13 pilot KÚ), `era_params.R1–R4.yaml`, `era_palettes.R1–R4.yaml`, `notable_buildings.yaml` (68), `wikidata_styles.yaml` (57), `era_labels.yaml` (149).
  - **All numbers and colours are low-confidence typical values:** free sources gave almost no measured bay widths, storey heights or colours. Many notable-building facts are marked "from memory, low confidence" and need a spot-check.
- **`04_era_classify`** (`pipeline/prague_pipeline/era/`): a transparent log-score.
  - Terms: district prior, Wikidata style/dates (CC0, matched by OSM tag or heritage point), OSM dates, RÚIAN exact years and census periods, construction type, floors, roof, a neighbour context pass, and "missing from the 2020 IPR model".
  - Weights are tuned on the training split (`python -m prague_pipeline.era.tune`).
  - Outputs: era, variant, typology, confidence, evidence, structure era, infill, roof_mod, renovation.
- **Held-out accuracy: 64.2 %** (1,392 test labels, each scored with its own source hidden; target 85 %, missed).
  - Facade (style) labels 55 %, date labels 67 %.
  - Errors are mostly neighbouring eras: Art Nouveau vs historicism, Classicism vs historicism/Baroque.
  - Details: `pp stats` and `04_era_classify/accuracy.json`.
- **Pack and web:**
  - Tile section 2 holds the 32-byte facade record (era fields filled), and attrs carry the era fields (`docs/schemas.md`).
  - Era lens: `?lens=era`, 10 colour-blind-safe groups, pale = low confidence.
  - Info-panel era lines with an estimate badge, evidence and layering, and "facade drawn from era rules".
  - **RÚIAN census-period years are now shown as periods** (1919/1945/… were placeholders).
- **Tests:** pipeline 98 unit + data tests (facade records, era accuracy floor 0.60, 85 % target as xfail); web 37 unit; e2e 6/6 in Edge, including the era lens.

## Next steps (M2b part 2, in order)
1. Done: a damped calibration toward the district shares (interwar Staré Město 13 → 8 %, Nové Město 26 → 16 %; accuracy unchanged at 64.3 %).
2. `05_facade_params`: edge roles from `04/adjacency.csv` (street / courtyard / party / exposed), floors and storeys, bays from frontage, ground floor from POIs, corners, ornament, palette colours → section 2 fields 7–25, plus section 3 edges.
3. Worker per-edge attributes and a 10-texel record texture; LOD1 facade shader (window grid, relief, night lights), tiered by graphics level.
4. perf-check and a first visual-benchmark pass, then part 3 (kits, notable overrides, benchmark loop).

## Blockers / decisions for you
- **Era lens review:**
  - Interwar (E08) looks over-assigned: about 26 % in Nové Město and 13 % in Staré Město, against researched shares of 6 % and 5 %. Holešovice and Smíchov may genuinely be high, since their RÚIAN 1920–45 bins are large.
  - Should the classifier be pulled toward the (low-confidence) district shares?
- **Accuracy:** 64 % vs the 85 % target. Better labels would help most (sourced facade labels for ordinary tenements).
- **Orthophoto roof colours and the historical orthophotos (1938–88): blocked**, because no open licence is stated ("© IPR, all rights reserved"). Contact hribal@ipr.praha.eu if you want to ask.
- IPR tree points: licence unconfirmed; OSM trees are used.
- **Perf gap on the UHD 630:** Medium is borderline at 4 of 14 viewpoints (Old Town Square, Pařížská, Národní, night-old-town).
- Carried over: ZSJ 342068 has no census row; 477 buildings have estimated heights; 40 % of roads use the default speed; weirs show as water steps.

## Latest perf / benchmark
- Perf (2026-11-29, UHD 630, Medium): p95 15.2–30.0 ms, mean 14.6–17.4 ms, draws 31–136, initial 4.7 MB. Not re-run in part 1 (shaders unchanged).
- Visual benchmark: not scored yet (part 2).
