# Architecture of Prague: the facade spec

This is the spec that facade code follows (the `facade-kit` skill). It is an **index**: each era has its own file in [`architecture-of-prague/`](architecture-of-prague/), so a task reads only the era it needs. The `fact-researcher` agent fills the era files in milestone **M2b** before any facade code is written.

Rules for every era file:
- Every claim has a source. Use our own wording. Reference photos are links only (Wikimedia Commons, with author and licence).
- Use free sources only: no paywalls or paid services.
- The numbers code reads (ranges, colours, kit modules) also go into `data/curated/era_params.yaml` and `era_palettes.yaml` (schemas in the `curate-facts` skill). The era file explains them, and the YAML is what code uses. Keep the two in sync.

## Era files
| Code | Era / style | File |
|---|---|---|
| E01 | Romanesque / Gothic | [E01-romanesque-gothic.md](architecture-of-prague/E01-romanesque-gothic.md) |
| E02 | Renaissance | [E02-renaissance.md](architecture-of-prague/E02-renaissance.md) |
| E03 | Baroque burgher houses and palaces | [E03-baroque.md](architecture-of-prague/E03-baroque.md) |
| E04 | Classicism / Empire | [E04-classicism-empire.md](architecture-of-prague/E04-classicism-empire.md) |
| E05 | Historicist tenements (rich and plain) | [E05-historicist.md](architecture-of-prague/E05-historicist.md) |
| E06 | Art Nouveau, incl. the rebuilt Josefov | [E06-art-nouveau.md](architecture-of-prague/E06-art-nouveau.md) |
| E07 | Cubism / Rondocubism (curated individually) | [E07-cubism.md](architecture-of-prague/E07-cubism.md) |
| E08 | Interwar functionalism; villas and garden suburbs | [E08-functionalism.md](architecture-of-prague/E08-functionalism.md) |
| E09 | Village cores and family houses | [E09-village-family-houses.md](architecture-of-prague/E09-village-family-houses.md) |
| E10 | Sorela / early post-war | [E10-sorela.md](architecture-of-prague/E10-sorela.md) |
| E11 | Early panel, 1955–70 | [E11-early-panel.md](architecture-of-prague/E11-early-panel.md) |
| E12 | Mature panel estates, 1970–92 | [E12-panel-estates.md](architecture-of-prague/E12-panel-estates.md) |
| E13 | Socialist modernism and brutalism (mostly curated) | [E13-socialist-modernism.md](architecture-of-prague/E13-socialist-modernism.md) |
| E14 | Post-1990 and contemporary | [E14-post-1990.md](architecture-of-prague/E14-post-1990.md) |
| E15 | Historic industrial | [E15-historic-industrial.md](architecture-of-prague/E15-historic-industrial.md) |
| T01–T08 | Typologies across eras: worship, school, hospital, garage, hut/shed, kiosk, transport building, technical | [T-typologies.md](architecture-of-prague/T-typologies.md) |

A typology (`T*`) is a separate field from the era. A Baroque church is era E03 with typology T01.

## Template for each era file
```markdown
# Exx — <name> (<date range in Prague>)
- Where: districts / cadastral areas, with rough shares (also in district_style_priors.yaml)
- How it changed existing districts: what it replaced, refaced or filled in
- Massing: typical floors, storey height (m), ground-floor height (m), plan depth, block type
- Facade: materials, wall colours (named colours from the sources, plus sRGB approximations), trim,
  window type and proportions (w × h in m), bay width (m)
- Ground floor: shops, portals, arcades, plinth
- Corners / special elements: oriels, turrets, rounded corners, gables
- Roof: shapes, dormers, materials and colours
- Ornament level and its variation (rich vs plain streets), on the 0–7 scale
- Renovation states seen today: restored, insulated, recoloured, rooftop extensions
- Style variants to model (keys used in era_params.yaml)
- Real exceptions to model (curated): notable buildings that break the rule
- Kit modules needed (vocabulary: DETAILS in pipeline/prague_pipeline/era/codes.py)
- How to recognise it in data: storey height, floors, roof shape, footprint, plot, RÚIAN dates
- Reference photos (Wikimedia Commons, with author and licence; links only)
- Sources
```

## Cross-era summary (filled from era_params.yaml after the research)
_To do in M2b part 1: a table of years, storey height, ground-floor height, bay width, window shape, roof and ornament per era._

## Facts already verified
- **Panel systems** (2026-11-28):
  - Jižní Město is dominated by the Larsen-Nielsen and VVÚ-ETA systems. Source: estav.cz, "Konstrukční soustavy panelových domů…" (https://www.estav.cz/cz/5773.konstrukcni-soustavy-panelovych-domu-jejich-vyvoj-a-typy-pudorysy).
  - Bohnice estate: VVÚ-ETA, Larsen-Nielsen and T08B, built 1972–1980. Source: ARCHIP booklet (https://www.archip.eu/wp-content/uploads/2024/05/ARCHIP_MA2020_Shovikova-Yelyzaveta_BOOKLET.pdf).
  - VVÚ-ETA was derived from T08B. T08B has a 6 m span, and T06B/T07B/T08B have been in use since 1962 (estav.cz, same article).
- **RÚIAN** records the completion date, floors, flats, construction type and heating type per building.
  - The full attribute set is mandatory only for numbered buildings, and the completion date is mostly filled only for newer buildings.
  - Sources: ČÚZK attribute list (https://cuzk.gov.cz/ruian/Poskytovani-udaju-ISUI-RUIAN-VDP/Ciselniky-ISUI/Atributy-stavebniho-objektu.aspx); OSM talk-cz 2017 (https://lists.openstreetmap.org/pipermail/talk-cz/2017-January/015658.html).
- **RÚIAN completion years in the pilot are mostly census-period bins** (pipeline measurement, 2026-11-29; the meaning is still to be confirmed by research):
  - 9,403 of 17,192 pilot buildings have a year.
  - 4,578 say 1919 and 2,186 say 1945, with spikes at 1960, 1970, 1980, 1990 and 2000.
  - These look like the census periods "up to 1919", "1920–1945", and so on, probably "built or rebuilt in the period": the Gothic/Baroque house U Malířů is in the 1945 bin. The classifier treats them as intervals.
- **IPR historical orthophotos** (1938 centre only, 1945, 1953, 1966, 1975, 1988) are available via WMS (https://geoportalpraha.cz/en/data-and-services/articles-and-projects/ortofoto/ortofoto-cernobile). They could serve as a "built by year" signal. Check the terms first.
- **The IPR photorealistic textured mesh** is not open data yet (an OBJ release per map sheet is planned; parts are available on request). Source: https://geoportalpraha.cz/en/data-and-services/articles-and-projects/3D-model/3D-mesh. Do not depend on it.

## Open research questions for M2b
1. Era shares per cadastral area. Which sources (IPR studies, NPÚ, district histories, the ČSÚ census of houses by construction period)?
2. Typical bay widths and storey heights per era. Verify them against measured examples (RÚIAN floors vs IPR heights).
3. Facade colour palettes per era and district: what historic paint research says, and which colour schemes panel insulation typically used.
4. Panel systems per estate (Paneláci.cz database? the Zadražilová publication?).
5. Notable buildings by district (200–500): modern, brutalist and contemporary insertions in historic areas.
6. Rooftop extensions (půdní vestavby): how to detect them from IPR LOD2 and orthophotos.
