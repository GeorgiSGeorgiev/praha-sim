# Attribution

Required credits for the data, media and code used by Praha Sim. The same list appears on the in-game "Data & sources" screen. Keep it up to date: every new source or bundled asset needs a line here in the same change.

## Data sources
| Source | What we use | Licence | Required credit / notes |
|---|---|---|---|
| OpenStreetMap | roads, buildings, POIs, land use, tags. In use since M1 (Geofabrik "praha" extract, download.geofabrik.de): building names, Wikidata IDs and tags; the drivable road graph, all highway and rail lines; land-use polygons; points of interest; since M2 also trees (`natural=tree` nodes and `natural=tree_row` lines) | ODbL 1.0 | "© OpenStreetMap contributors". Derived databases stay ODbL. https://www.openstreetmap.org/copyright |
| IPR Praha (Prague Institute of Planning and Development), Geoportal Praha | 3D buildings and bridges, orthophoto, land use, flood zones, trees; possibly historical orthophotos. In use since M1: **Budovy 3D** (3D building model, 2020; Shapefile per SM5 sheet), **Mosty 3D** (3D model of every bridge in Prague as faces, one Shapefile for the city; since M4, for bridge deck heights), **Podlažnosti** (floors and roof type per building part, 2026) **Současný stav využití území** (current land use from the planning-analysis base, ÚAP; queried from IPR's ArcGIS feature service) and, since M2b, **Sdílená data o zeleni – vegetační prvky – body** (tree points, elements coded "Strom"; positions only, heights are our estimates) | Creative Commons Attribution (CC BY 4.0), per IPR's open-data terms | "data base © IPR Praha". Terms: https://www.geoportalpraha.cz/en/data-and-services/open-data. Historical orthophoto terms to be confirmed before use. Since the fix round before M7: **Ortofotomapa Prahy – poslední snímkování** (current colour orthophoto; CC BY 4.0 by its record in IPR's open-data catalogue, item 325519f7f44a4172bb0925e217be2ba7, checked 2026-12-23; credit "datový podklad © IPR Praha"; the catalogue and the service give different flight dates, so the vintage is unverified), changed: one roof colour and class per building is measured from it, the imagery itself is not published; and **Stáří zástavby** (the oldest map or survey period a building appears in; CC BY 4.0, checked 2026-12-23), changed: used as evidence for each building's era. The "Sdílená data o zeleni" tree points are CC BY 4.0 per the IPR open-data hub item (licence field "CC-BY-4.0", checked 2026-11-30). Since M6 (12_flood): **Záplavové území Q5, Q20, Q50, Q100** (flood lines of the Vltava and Berounka, 2009 operational maps), **Záplavové území 2013** (observed extent, June 2013) and **Protipovodňová ochrana** (flood-protection lines: `druh`, `typ`, `navrh_q`), all ArcGIS feature services of IPR Praha (CC BY 4.0, per the IPR open-data hub items, checked 2026-12-18); changed: clipped to the pilot area, rasterised on a 5 m grid and used to calibrate and check the flood model. |
| ČÚZK (Czech Office for Surveying, Mapping and Cadastre): RÚIAN and other open datasets | building attributes, addresses, administrative boundaries, elevation. In use since M1: **RÚIAN** Shapefile for obec Praha (MČ, KÚ, ZSJ boundaries), RÚIAN **VFR** monthly exchange file (stavební objekty with technical-economic attributes), RÚIAN code lists, **DMR 5G** terrain model (2 m raster from the ČÚZK image service) | CC BY 4.0 | Credit "ČÚZK, 2026" (year of the data) and link to its terms: https://cuzk.gov.cz/English/Practical-Information/Conditions-of-Provision-for-Spatial-Data-and-Netwo/Conditions-for-CUZK-Spatial-Data-Provision.aspx. Describe modifications when sharing derived data: we merge building attributes onto IPR 3D buildings, resample terrain to 10 m and estimate heights of buildings missing from the 3D model. |
| ČSÚ (Czech Statistical Office): Census 2021, population statistics | population by settlement unit and district, demographics, guest statistics. In use since M1: **SLDB 2021 open data** `sldb2021_obyv_byt_cob_zsj` (usual residents per ZSJ) and `sldb2021_pohlavi` (per městská část) | CC BY 4.0 | Credit "ČSÚ, SLDB 2021, CC BY 4.0, upraveno" (modified: ZSJ totals are distributed to buildings in proportion to flats, so per-building numbers are our estimate, not official statistics). Do not imply endorsement; link the terms: https://csu.gov.cz/podminky_pro_vyuzivani_a_dalsi_zverejnovani_statistickych_udaju_csu |
| PID / ROPID: open data | GTFS timetables (all PID lines) | CC BY 4.0 | Credit "PID / ROPID", note changes (changed: cut to the pilot area, deduplicated into patterns and timing profiles). https://pid.cz/o-systemu/opendata/. Contact for systematic use: opendata@pid.cz |
| Golemio (Prague data platform), optional live mode only | real-time vehicle positions, parking occupancy | per Golemio API terms | Used only with each player's own API key; not redistributed |
| Wikidata | building dates, styles, identifiers | CC0 1.0 | No credit required; given anyway |
| TSK Praha, ŘSD, Magistrát hl. m. Prahy, ČHMÚ, city districts | facts and figures cited in curated records (traffic counts, construction projects, rules, air quality) | facts, cited by source | Each record in `data/curated/` lists its source URLs |

## Media
| Item | Author | Licence | Source |
|---|---|---|---|
| _(none bundled yet)_ | | | |

- **Sounds:** none are recordings yet. A recording added to `web/public/audio/` is listed in the table above (file, author, licence, source) and in
  `web/src/audio/recordings.json`; a test checks both. All others are computed by `web/src/audio/synth.ts` (this project's own code). The market music box and the
  street guitar play made-up note patterns, no existing song. Stop names on board are spoken by the voice of the user's browser.

## Code
Third-party libraries and their licences are listed automatically in `THIRD_PARTY_NOTICES`, generated at build time.

## Inspiration (no code or assets used)
- Andrej Karpathy's *usaciv* (https://karpathy.ai/usaciv/): the idea of a real-data, sourced, lens-based city or country game.
- City-builder games in general, *Cities: Skylines* in particular, for the genre feel. Not affiliated (see LICENSES.md §4).
