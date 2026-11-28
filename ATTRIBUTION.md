# Attribution

Required credits for the data, media and code used by Praha Sim. The same list appears on the in-game "Data & sources" screen. Keep it up to date: every new source or bundled asset needs a line here in the same change.

## Data sources
| Source | What we use | Licence | Required credit / notes |
|---|---|---|---|
| OpenStreetMap | roads, buildings, POIs, land use, tags | ODbL 1.0 | "© OpenStreetMap contributors". Derived databases stay ODbL. https://www.openstreetmap.org/copyright |
| IPR Praha (Prague Institute of Planning and Development), Geoportal Praha | 3D buildings and bridges, terrain, orthophoto, land use, flood zones, trees; possibly historical orthophotos | Creative Commons Attribution (CC BY), per IPR's open-data terms | "data base © IPR Praha". Terms: https://www.geoportalpraha.cz/en/data-and-services/open-data. Historical orthophoto terms to be confirmed before use. |
| ČÚZK (Czech Office for Surveying, Mapping and Cadastre): RÚIAN and other open datasets | building attributes, addresses, administrative boundaries, elevation | CC BY 4.0 | Credit "ČÚZK" and link to its terms: https://cuzk.gov.cz/English/Practical-Information/Conditions-of-Provision-for-Spatial-Data-and-Netwo/Conditions-for-CUZK-Spatial-Data-Provision.aspx. Describe modifications when sharing derived data. |
| ČSÚ (Czech Statistical Office): Census 2021, population statistics | population by settlement unit and district, demographics, guest statistics | CC BY 4.0 | Credit "ČSÚ" without implying endorsement; link the terms: https://csu.gov.cz/conditions_for_use_and_further_dissemination |
| PID / ROPID: open data | GTFS timetables (all PID lines) | CC BY 4.0 | Credit "PID / ROPID", note changes. https://pid.cz/o-systemu/opendata/. Contact for systematic use: opendata@pid.cz |
| Golemio (Prague data platform), optional live mode only | real-time vehicle positions, parking occupancy | per Golemio API terms | Used only with each player's own API key; not redistributed |
| Wikidata | building dates, styles, identifiers | CC0 1.0 | No credit required; given anyway |
| TSK Praha, ŘSD, Magistrát hl. m. Prahy, ČHMÚ, city districts | facts and figures cited in curated records (traffic counts, construction projects, rules, air quality) | facts, cited by source | Each record in `data/curated/` lists its source URLs |

## Media
| Item | Author | Licence | Source |
|---|---|---|---|
| _(none bundled yet)_ | | | |

## Code
Third-party libraries and their licences are listed automatically in `THIRD_PARTY_NOTICES`, generated at build time.

## Inspiration (no code or assets used)
- Andrej Karpathy's *usaciv* (https://karpathy.ai/usaciv/): the idea of a real-data, sourced, lens-based city or country game.
- City-builder games in general, *Cities: Skylines* in particular, for the genre feel. Not affiliated (see LICENSES.md §4).
