---
name: facade-kit
description: Make buildings look like real Prague. Covers the era classification rules, district style priors, per-building facade parameters, era kits (modules), notable-building overrides, the era lens and the visual benchmark. Use for any change to how buildings look or how their era and style are determined.
---

# Era-aware, data-driven building appearance

**The spec is `docs/architecture-of-prague.md`** (an index) plus one file per era in `docs/architecture-of-prague/`. Read only the era file you are working on. The numbers code uses live in `data/curated/era_params.yaml` and `era_palettes.yaml`; the vocabulary (era, typology, window, roof and detail codes) is `pipeline/prague_pipeline/era/codes.py`. If the guide lacks something you need, have `fact-researcher` extend it before you write code. Never invent style rules in code.

## Principles
- Every building is unique because its parameters come from **its real data**:
  - footprint, height, floors, roof (IPR LOD2)
  - roof colour (orthophoto)
  - frontage length → number of bays
  - shared walls → blank party walls
  - shops → shopfronts
- Kits supply the **vocabulary** (window types, cornices). Data supplies the **composition**.
- Variation must match reality: wide in historic districts, narrow within one panel estate (identical blocks are real there). Never vary randomly beyond what the era and district allow.
- Layering: `facade_era` (what you see) may differ from `structure_era`. Also honour the `roof_mod`, `renovation` and `infill` flags.

## Pipeline pieces
| Piece | What it does |
|---|---|
| `stages/04_era_classify.py` | Evidence order: curated override → Wikidata or heritage record → RÚIAN completion date or OSM `start_date` → RÚIAN construction type → historical-orthophoto presence → morphology → district prior. Output: `era, style_variant, confidence, evidence, facade_era, structure_era, roof_mod, renovation, infill` |
| `stages/05_facade_params.py` | Packs the 32-byte record (layout in `docs/schemas.md` § Facade record): era/style id, floors, ground-floor height, storey height, bay width, wall colour, trim colour, roof colour, ornament level, ground-floor type, corner type, renovation, seed. Per-edge roles (`street`, `courtyard`, `party`, `exposed_party`) go in a separate edge table. |
| `web/src/render/buildings/kits/<era>/` | Kit manifest (`kit.json`) plus glTF modules: windows, surrounds, pediments, cornices (profiles), string courses, balconies, oriels, dormers, portals, shopfronts, loggias (panel systems) |
| `web/src/render/buildings/facade/` | LOD0 module placement (instanced), LOD1 shader facade (parameter data texture), LOD2 colour and night lights |

## Adding or refining an era or style
1. Guide section complete? Characteristics, measurements (bay width, storey height), colours, districts, CC reference links.
2. Update `data/curated/district_style_priors.yaml` if needed (via `curate-facts`).
3. Add or adjust classifier rules plus unit tests on labelled examples (`pipeline/tests/era_labels.csv`).
4. Map the era to parameters in `05_facade_params.py` and add tests (bay count from frontage, floors from height).
5. Author or extend kit modules. Low-poly. Share materials (CC0 PBR-lite, tinted). Keep each kit's modules in one atlas.
6. Run the **era lens** (`?lens=era` in dev) on the affected districts and fix any glaring errors through priors or overrides.
7. Run `perf-check` (benchmark screenshots). Ask `visual-reviewer` to score them. Record the scores in `docs/visual-benchmark.md`.

## Quality gates
- Era classifier at least 85% correct on the held-out labelled set (`uv run python -m pytest -k era_accuracy`).
- Benchmark average at least 4/5 overall, and no viewpoint below 3.
- Draw calls and frame time within the `perf-check` budgets (LOD0 radius by tier: 150, 300, 500 m).
