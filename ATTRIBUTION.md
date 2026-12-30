# Attribution

Required credits for the data, media and code used by Praha Sim. The same list appears on the in-game "Data & sources" screen. Keep it up to date: every new source or bundled asset needs a line here in the same change.

## Data sources
| Source | What we use | Licence | Required credit / notes |
|---|---|---|---|
| OpenStreetMap | roads, buildings, POIs, land use, tags. In use since M1 (Geofabrik "praha" extract, download.geofabrik.de): building names, Wikidata IDs and tags; the drivable road graph, all highway and rail lines; land-use polygons; points of interest; since M2 also trees (`natural=tree` nodes and `natural=tree_row` lines) | ODbL 1.0 | "© OpenStreetMap contributors". Derived databases stay ODbL. https://www.openstreetmap.org/copyright |
| IPR Praha (Prague Institute of Planning and Development), Geoportal Praha | 3D buildings and bridges, orthophoto, land use, flood zones, trees; possibly historical orthophotos. In use since M1: **Budovy 3D** (3D building model, 2020; Shapefile per SM5 sheet), **Mosty 3D** (3D model of every bridge in Prague as faces, one Shapefile for the city; since M4, for bridge deck heights), **Podlažnosti** (floors and roof type per building part, 2026) **Současný stav využití území** (current land use from the planning-analysis base, ÚAP; queried from IPR's ArcGIS feature service) and, since M2b, **Sdílená data o zeleni – vegetační prvky – body** (tree points, elements coded "Strom"; positions and conifer, broadleaf or fruit tree; since 2026-12-29 heights and crowns are measured in ČÚZK's surface model) | Creative Commons Attribution (CC BY 4.0), per IPR's open-data terms | "data base © IPR Praha". Terms: https://www.geoportalpraha.cz/en/data-and-services/open-data. Historical orthophoto terms to be confirmed before use. Since the fix round before M7: **Ortofotomapa Prahy – poslední snímkování** (current colour orthophoto; CC BY 4.0 by its record in IPR's open-data catalogue, item 325519f7f44a4172bb0925e217be2ba7, checked 2026-12-23; credit "datový podklad © IPR Praha"; the catalogue and the service give different flight dates, so the vintage is unverified), changed: one roof colour and class per building is measured from it, the imagery itself is not published; and **Stáří zástavby** (the oldest map or survey period a building appears in; CC BY 4.0, checked 2026-12-23), changed: used as evidence for each building's era. The "Sdílená data o zeleni" tree points are CC BY 4.0 per the IPR open-data hub item (licence field "CC-BY-4.0", checked 2026-11-30). Since M6 (12_flood): **Záplavové území Q5, Q20, Q50, Q100** (flood lines of the Vltava and Berounka, 2009 operational maps), **Záplavové území 2013** (observed extent, June 2013) and **Protipovodňová ochrana** (flood-protection lines: `druh`, `typ`, `navrh_q`), all ArcGIS feature services of IPR Praha (CC BY 4.0, per the IPR open-data hub items, checked 2026-12-18); changed: clipped to the pilot area, rasterised on a 5 m grid and used to calibrate and check the flood model. |
| ČÚZK (Czech Office for Surveying, Mapping and Cadastre): RÚIAN and other open datasets | building attributes, addresses, administrative boundaries, elevation. In use since M1: **RÚIAN** Shapefile for obec Praha (MČ, KÚ, ZSJ boundaries), RÚIAN **VFR** monthly exchange file (stavební objekty with technical-economic attributes), RÚIAN code lists, plot outlines and land types (never owners), **DMR 5G** terrain model (2 m raster from the ČÚZK image service) and, since 2026-12-29, the **surface model** (every tree crown of the city with its height and width was measured on it; heights of the tanks, silo and pipes of the wastewater plant were read off it by hand; the raster itself is not published) | CC BY 4.0 | Credit "ČÚZK, 2026" (year of the data) and link to its terms: https://cuzk.gov.cz/English/Practical-Information/Conditions-of-Provision-for-Spatial-Data-and-Netwo/Conditions-for-CUZK-Spatial-Data-Provision.aspx. Describe modifications when sharing derived data: we merge building attributes onto IPR 3D buildings, resample terrain to 10 m and estimate heights of buildings missing from the 3D model. |
| ČÚZK: Digital Technical Map (DTM), public datasets of the DMVS portal | fences, gates, walls, steps, garden and yard surfaces, pavements, carriageways, sheds, pools (since 2026-12, gardens). Only shapes, kinds and codes are kept, no record of who edited what | public, "bez jakýchkoliv podmínek" (without any conditions) says ČÚZK; no named licence is given, read 2026-12-29 | Credit "ČÚZK, 2026" given anyway. https://cuzk.gov.cz/DMVS/Poskytovani-dat.aspx. Changed: cut to the area, cut at plot lines, gaps filled by rules (marked as generated) |
| AOPK ČR (Nature Conservation Agency): register of memorial trees | species and place of the protected trees in Prague (since 2026-12) | CC BY 4.0 | Credit "AOPK ČR", changed: each tree is moved to the measured crown nearest to it |
| ČSÚ (Czech Statistical Office): Census 2021, population statistics | population by settlement unit and district, demographics, guest statistics. In use since M1: **SLDB 2021 open data** `sldb2021_obyv_byt_cob_zsj` (usual residents per ZSJ) and `sldb2021_pohlavi` (per městská část) | CC BY 4.0 | Credit "ČSÚ, SLDB 2021, CC BY 4.0, upraveno" (modified: ZSJ totals are distributed to buildings in proportion to flats, so per-building numbers are our estimate, not official statistics). Do not imply endorsement; link the terms: https://csu.gov.cz/podminky_pro_vyuzivani_a_dalsi_zverejnovani_statistickych_udaju_csu |
| PID / ROPID: open data | GTFS timetables (all PID lines) | CC BY 4.0 | Credit "PID / ROPID", note changes (changed: cut to the pilot area, deduplicated into patterns and timing profiles). https://pid.cz/o-systemu/opendata/. Contact for systematic use: opendata@pid.cz |
| Golemio (Prague data platform), optional live mode only | real-time vehicle positions, parking occupancy | per Golemio API terms | Used only with each player's own API key; not redistributed |
| Wikidata | building dates, styles, identifiers; since 2026-12-28 also which film people are women and which men | CC0 1.0 | No credit required; given anyway |
| TSK Praha, ŘSD, Magistrát hl. m. Prahy, ČHMÚ, city districts | facts and figures cited in curated records (traffic counts, construction projects, rules, air quality) | facts, cited by source | Each record in `data/curated/` lists its source URLs |
| Zoo Praha (zoopraha.cz) | facts only: exhibits, species, opening hours, feeding talks (checked 2026-12-29) | facts, cited by source | No text, pictures or map copied; the zoo has no part in this project. Barriers and grounds were judged by eye from photos on Wikimedia Commons, none of which is bundled |

## Media
| Item | Author | Licence | Source |
|---|---|---|---|
| _(none bundled yet)_ | | | |

### Recorded sounds
Every clip is cut, filtered, levelled and looped or laid over itself (`pipeline/sounds/cut.py`, recipes in `pipeline/sounds/recordings.yaml`); the
originals are not in the repository. Licences checked on each page on 2026-12-27. CC0: https://creativecommons.org/publicdomain/zero/1.0/ ·
Pixabay Content License: https://pixabay.com/service/license-summary/ (use in a larger work, no credit needed, given anyway; the clips must not be handed on as sounds by themselves).

<!-- recordings:from -->
| Clips (`web/public/audio/`) | Title, place | Author | Licence | Source |
|---|---|---|---|---|
| `weir.ogg`, `bigriver.ogg` | Water running through weir; a small weir at Essay, France | zachrau | CC0 1.0 | https://pixabay.com/sound-effects/water-running-through-weir-75742/ · https://freesound.org/people/zachrau/sounds/191879/ |
| `drizzle.ogg` | Real Rain Sound | FeedTheStrayCats | Pixabay Content License | https://pixabay.com/sound-effects/real-rain-sound-379215/ |
| `rain.ogg` | Heavy Rain - Nature Sounds | JuliusH | Pixabay Content License | https://pixabay.com/sound-effects/heavy-rain-nature-sounds-8186/ |
| `wind.ogg` | Wind Blowing | SoundReality | Pixabay Content License | https://pixabay.com/sound-effects/clean-wind-blowing-457954/ |
| `thunder.ogg`, `thunder2.ogg`, `thunder3.ogg`, `thunder4.ogg` | Thunder Sound | SoundReality | Pixabay Content License | https://pixabay.com/sound-effects/heavy-thunder-sound-375727/ |
| `city.ogg` | Cars on a road / City ambience | OxidVideos | Pixabay Content License | https://pixabay.com/sound-effects/cars-on-a-road-city-ambience-319964/ |
| `market.ogg` | Christmas Market Birmingham; Birmingham: a murmur under Prague's markets, no words to be made out | JonLakeMusic | CC0 1.0 | https://pixabay.com/sound-effects/christmas-market-birmingham-19571/ · https://freesound.org/people/JonLakeMusic/sounds/267400/ |
| `crowd.ogg` | Karl's Bridge ambient with tourists in several languages; Charles Bridge | Dia_Pazon | Pixabay Content License | https://pixabay.com/sound-effects/charles-bridge-ambient-with-tourists-in-several-languages-208852/ |
| `brush.ogg` | STREET SWEEPER; Le Mans, France | SamuelGremaud | CC0 1.0 | https://pixabay.com/sound-effects/street-sweeper-54793/ · https://freesound.org/people/SamuelGremaud/sounds/455051/ |
| `wings.ogg` | Pigeons flying | mcmikai | CC0 1.0 | https://pixabay.com/sound-effects/pigeons-flying-6351/ · https://freesound.org/people/mcmikai/sounds/532180/ |
| `spring.ogg` | 018897_woods, forest, birds, early Spring, light wind, Prague (Modranska rokle), Europe; Modřanská rokle, Prague | Freesound Community | Pixabay Content License | https://pixabay.com/sound-effects/woods-forest-birds-early-spring-light-wind-prague-modranska-rokle-europemp3-54332/ |
| `traminside.ogg` | Prague Tram; inside a tram of line 1, Ohrada to Palmovka | zachrau | CC0 1.0 | https://pixabay.com/sound-effects/city-prague-tram-61380/ · https://freesound.org/people/zachrau/sounds/273141/ |
| `adalbertnoon.ogg`, `adalbertring.ogg`, `strokea.ogg` | Church Bells at noon on Sunday (Prague); St Adalbert (sv. Vojtěch), New Town | felix.blume | CC0 1.0 | https://pixabay.com/sound-effects/prague-church-bells-at-noon-on-sunday-19590/ · https://freesound.org/people/felix.blume/sounds/462474/ |
| `sirentest.ogg` | 003150_Siren test, Prague 3; Prague 3 | Freesound Community | Pixabay Content License | https://pixabay.com/sound-effects/city-003150-siren-test-prague-3-52475/ |
| `snowstep.ogg`, `snowstep2.ogg`, `snowstep3.ogg`, `snowstep4.ogg` | walking on snow; made with AI, says its page | FreeEverythingxx | Pixabay Content License | https://pixabay.com/sound-effects/walking-on-snow-268442/ |
| `trambell.ogg`, `trambell15.ogg`, `trambell52.ogg` | Tram leaves the stop; Prague | Gívan Belá | Public Domain Mark 1.0 | https://sonicity.cz/cs/tram-leave-station |
| `blackbird.ogg`, `blackbird2.ogg`, `blackbird3.ogg`, `blackbird4.ogg` | Sunrise (blackbirds); Prague, March 2022 | Luděk Čertík | Public Domain Mark 1.0 | https://sonicity.cz/cs/sunrise |
| `tit.ogg`, `tit2.ogg`, `tit3.ogg`, `tit4.ogg` | Blue tits; Letná | Luděk Čertík | Public Domain Mark 1.0 | https://sonicity.cz/cs/blue-tits |
| `nightingale.ogg`, `nightingale2.ogg`, `nightingale3.ogg`, `nightingale4.ogg` | Nightingale in the cherry orchard; Prague | Luděk Čertík | Public Domain Mark 1.0 | https://sonicity.cz/cs/nightingale-cherry-orchard |
| `reedwarbler.ogg`, `reedwarbler2.ogg`, `reedwarbler3.ogg`, `reedwarbler4.ogg` | Great reed warbler, Stromovka park; Stromovka | Luděk Čertík | Public Domain Mark 1.0 | https://sonicity.cz/cs/great-reed-warbler-stromovka-park |
| `sparrows.ogg` | Flock of birds, Karlín square; Karlínské náměstí | Peter Cusack | Public Domain Mark 1.0 | https://sonicity.cz/cs/flock-birds-karlin-square |
| `gull.ogg`, `gull2.ogg`, `gull3.ogg`, `gull4.ogg` | Feeding gulls and swans; the embankment | Michal Kindernay | Public Domain Mark 1.0 | https://sonicity.cz/cs/feeding-gulls-and-swans |
| `duck.ogg`, `duck2.ogg`, `duck3.ogg`, `duck4.ogg` | Swans, ducks and pigeons; the embankment | Michael Delia | Public Domain Mark 1.0 | https://sonicity.cz/cs/swans-ducks-and-pigeons |
| `rook.ogg`, `rook2.ogg`, `rook3.ogg`, `rook4.ogg` | Rooks, Čakovice park; Čakovice | Alexander Honzák | Public Domain Mark 1.0 | https://sonicity.cz/cs/rooks-cakovice-park |
| `crickets.ogg` | Crickets, summer night; Prague | Michal Kindernay | Public Domain Mark 1.0 | https://sonicity.cz/cs/crickets-summer-night |
| `leaves.ogg` | Skittering autumn leaves; Prague | Lloyd Dunn | Public Domain Mark 1.0 | https://sonicity.cz/cs/node/2276 |
| `storm.ogg` | Wind beings (wind in the wires); Prague | Miloš Vojtěchovský | Public Domain Mark 1.0 | https://sonicity.cz/cs/wind-beings |
| `beergarden.ogg` | Letná beer garden; Letná | Rob Challis | Public Domain Mark 1.0 | https://sonicity.cz/cs/letna-beer-garden |
| `sacredheartring.ogg` | Bells of the church on náměstí Jiřího z Poděbrad; Vinohrady | Miloš Vojtěchovský | Public Domain Mark 1.0 | https://sonicity.cz/cs/bells-church-namesti-jiriho-z-podebrad |
| `loretaquarter.ogg`, `loretahour.ogg` | Loreta, 7 pm; Loreta | Peter Cusack | Public Domain Mark 1.0 | https://sonicity.cz/cs/loreta-7pm |
| `cock.ogg` | Hens, Hostivař; Hostivař | Jiřina Drahošová | Public Domain Mark 1.0 | https://sonicity.cz/cs/hens-hostivar |
| `rotor.ogg` | Helicopters, Eden; Vršovice | Miloš Vojtěchovský | CC BY 3.0 | https://sonicity.cz/cs/helicopters-eden |
| `river.ogg` | The Vltava near Troja château; Troja | Luděk Čertík | Public Domain Mark 1.0 | https://sonicity.cz/cs/vltava-river-near-troja-palace |
| `swift.ogg`, `swift2.ogg`, `swift3.ogg`, `swift4.ogg` | Swifts on nest | BeeProductive | CC0 1.0 | https://pixabay.com/sound-effects/swifts-on-nest-54454/ · https://freesound.org/people/BeeProductive/sounds/430067/ |
<!-- recordings:to -->

- **All other sounds** are computed by `web/src/audio/` (this project's own code). Some were compared with recordings that are not ours (pitch, rhythm,
  timbre); no part of those is in the game. The market music box and the street guitar play made-up note patterns, no existing song. Stop names on
  board are spoken by the voice of the user's browser.

## Code
Third-party libraries and their licences are listed automatically in `THIRD_PARTY_NOTICES`, generated at build time.

## Inspiration (no code or assets used)
- Andrej Karpathy's *usaciv* (https://karpathy.ai/usaciv/): the idea of a real-data, sourced, lens-based city or country game.
- City-builder games in general, *Cities: Skylines* in particular, for the genre feel. Not affiliated (see LICENSES.md §4).
