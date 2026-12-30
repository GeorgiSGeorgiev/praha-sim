# Praha Sim — Architecture & Plan (approved 2026-11-28; source of truth)

## Context
The project folder is empty, and the only thing installed is Python. The goal is a game-like 3D recreation of present-day Prague, inspired by city-building games. The city should be as close to reality as is practical: geography, buildings by historical era, population, services, public transport, a believable traffic and pedestrian simulation, events, time, weather and seasons, curiosity and street-art collectibles, and a "finish construction" mode. It will be published on GitHub and should be playable for free in any browser.

**Inspiration (usaciv), inspected:** a static site with no build step, written as plain ES modules. It loads real-data JSON files, including a `sources.json`, and offers data "lenses", search, a minimap and URL state. We take the same spirit: data-driven, every number sourced, lenses.

**Decisions (your answers and comments):**
- Sandbox plus interventions. A limited build mode may come much later. A historical mode is out of scope.
- A pilot area first, then the whole city.
- A stylized 3D look, but **not generic**. Buildings must reflect Prague's eras and districts (§7A).
- English UI with a Czech toggle; Czech names everywhere.
- Purpose: fun and education only, no reselling (§9).
- **Workflow:** create the Claude config and spec files first, follow them strictly, and write an efficiency report at the end (§10).
- **Working title: "Praha Sim"**, repo `praha-sim`. The name must not lean on any existing game (§9). You can rename it before M0.

---

## 1. Short answers
| Question | Answer |
|---|---|
| Environment | TypeScript + Three.js (WebGL2) + Vite in the browser. An offline Python (uv) data pipeline. GitHub Pages, deployed by GitHub Actions: `https://<user>.github.io/praha-sim/`, $0. |
| 1:1 or abstraction | **1:1 geography and buildings.** Real footprints, heights, roofs, road network and public transport, plus building era and appearance classified from real data. **Abstracted:** citizens are statistical, and individual agents are simulated only near the camera. |
| Resolution | 1 unit = 1 m. 1 km tiles with 3 levels of detail. Terrain on a 10 m grid (2–5 m along the Vltava, offline, for floods). Facade detail: geometric within about 300 m, shader-drawn up to about 2 km, colour only beyond that. |
| Smooth simulation window as the camera moves | **Yes, achievable** (§7.3b). |
| Biggest hard problem | Believable, era-correct facades for 150–200k buildings. It gets its own research phase, spec, milestone and validation loop (§7A, M2b). |

## 2. Stack
- **Rendering:** Three.js with WebGL2 (a WebGPU renderer is optional later). Instanced and batched meshes, per-tile merged geometry, and custom shaders for facades, night windows, wet roads and snow.
- **Simulation:** Web Workers at about 10 Hz with transferable typed arrays; the main thread interpolates to 60 fps. No SharedArrayBuffer, because GitHub Pages cannot send the headers it needs.
- **UI and libraries:**
  - UI: Preact with signals; lil-gui for developer tweaks.
  - `three-mesh-bvh`: picking and camera collision.
  - `suncalc`: real sun position.
  - `earcut`: polygon triangulation.
  - Web Audio API: positional sound.
  - Tests: Vitest for unit tests, Playwright for e2e, performance and visual benchmarks.
  - Code style: ESLint and Prettier.
- **Pipeline (Python 3.12, managed with uv):**
  - `geopandas`, `shapely` 2, `pyproj`, `pyogrio` (GDAL, incl. the OSM `.pbf` driver), `tifffile` (GeoTIFF): geodata reading and processing. Windows Smart App Control blocks the `osmium` and `rasterio` wheels on the dev PC, so they are not used.
  - `numpy`, `scipy`, `python-igraph`: number crunching and road-graph routing.
  - `gtfs-kit`: PID timetables.
  - `lxml`: CityGML.
  - `scikit-learn`: the building-era classifier.
  - `SPARQLWrapper`: Wikidata queries.
  - `pyyaml`.
  - `aequilibrae` (optional, for traffic assignment; check Windows wheels).
- **Why not Unity, Godot or Unreal:** heavy web exports, threading limits on static hosts, harder to drive from text, and licensing friction.

## 3. What to install (PowerShell)
```powershell
winget install OpenJS.NodeJS.LTS
```
```powershell
winget install Git.Git
```
```powershell
winget install GitHub.cli
```
```powershell
winget install astral-sh.uv
```
```powershell
uv python install 3.12
```
Optional: **QGIS** (inspecting data, checking the era classification visually) and **Blender** (authoring facade kits and hero landmarks).
```powershell
winget install OSGeo.QGIS
```
```powershell
winget install BlenderFoundation.Blender
```
Claude handles `npm install`, `uv sync` and `npx playwright install chromium`.

## 4. Representation and resolution
| Layer | Choice |
|---|---|
| World frame | Sources in S-JTSK / Krovak East-North (EPSG:5514). Local origin at Old Town Square. 1 unit = 1 m, y-up. |
| Tiles | 1 × 1 km. LOD0 full detail (< ~1.5 km). LOD1 simplified (< 2.2 to 5 km by device tier). LOD2 skyline silhouettes. |
| Terrain | 10 m runtime heightmap. 2–5 m DEM in the Vltava corridor, offline, for floods. |
| Buildings | Real footprints. Heights and roof shapes from the IPR 3D model (LOD2 where available). Floors, flats, construction type and use from RÚIAN. Era and style from §7A. Roof colour from the IPR orthophoto. |
| Roads | Real OSM centrelines, lanes and speed limits. The simulation graph merges degree-2 nodes (an estimated 50–80k drivable edges). |
| Population | Exact census totals per settlement unit (ZSJ) and per municipal district, spread to buildings as flats × household size. |
| Time | 1 game day = 24 minutes at 1×. Real calendar and sun position. |
| Agents | Individual agents near the camera, with a hysteresis buffer (§7.3b). A flow model citywide. Public transport always runs from GTFS. |

## 5. Data sources (all free; licences in §9)
| Need | Source |
|---|---|
| Roads, POIs, land use, sports grounds, pools, shops… | OpenStreetMap (Geofabrik `praha` extract, cut to the city boundary; dated monthly files), **ODbL** |
| 3D buildings and bridges (≤0.5 m, CityGML), DEM, orthophoto, land use, flood zones, trees | **IPR Praha Geoportal open data**, CC BY ("data base © IPR Praha"). M1 reads **Budovy 3D** as Shapefile faces per SM5 sheet (ArcGIS items owned by `opendatapraha`), not CityGML (no GDAL CityGML driver here). M4 reads **Mosty 3D** (whole city, one 1.7 MB Shapefile of bridge faces) for bridge deck heights, which the bare-earth DMR 4G lacks. |
| Current land use (complete coverage, 128 classes, public access) | **IPR Současný stav využití území** (ÚAP, CC BY): ArcGIS feature service queried per area bbox; OSM land use adds names and finer features |
| Floors and roof type per building part | **IPR Podlažnosti** (2026, whole city, CC BY): fills buildings newer than the 2020 3D model |
| Terrain | **ČÚZK DMR 4G** (5 m grid, Bpv, GeoTIFF per SM5 sheet, CC BY 4.0); IPR's 1 m DTM (2 GB single file) is kept for the later flood corridor if 5 m is not enough |
| Every tree: where, how high, how wide | **ČÚZK surface model** (DMP OK: heights with trees and houses) minus the terrain (DMR 5G): a tree per crown, outside the houses (`canopy.py`, `tree_layer.py`). Known trees come first: IPR and OSM tree points, memorial trees of AOPK, park signs (`data/curated/parks/`). Kinds without a source are guessed from height, width and place and marked as estimates |
| Plots, fences, gates, walls, garden surfaces | **ČÚZK RÚIAN** plots (kind of land and use, no owners) and the **Digital Technical Map** (public datasets of the DMVS portal, monthly, whole Prague): stages `16_plots` and `17_gardens`, code in `gardens/`. What is mapped is drawn as mapped; the rest is made by rule and marked as generated |
| Photorealistic textured mesh (oblique aerial imagery) | IPR. **Not yet open data:** it is planned as OBJ per map sheet, and parts are free on request. We check its licence before any use (§7A.4). |
| Historical orthophotos (1938, 1945, 1953, 1966, 1975, 1988) | IPR WMS archive. Used offline as a "built by year" signal in the era classifier; check the terms. |
| Building attributes | **ČÚZK RÚIAN**. Fields: completion date (filled mostly for newer buildings), floors, flats, **construction type** (identifies prefab panel buildings), use, **heating type** (for winter smog), elevator. The full attribute set is required only for numbered buildings. |
| Building dates, styles, architects, heritage IDs | **Wikidata (CC0)**, joined via OSM `wikidata=` tags. The NPÚ heritage catalogue as a reference. Archiweb.cz for modern architecture, as a reference only (no copying). |
| Population | ČSÚ census 2021 open data: usual residents per ZSJ (`sldb2021_obyv_byt_cob_zsj`) and per městská část (`sldb2021_pohlavi`); annual district totals later |
| Public transport | PID GTFS, regenerated daily; Golemio API for live data (each user's own key) |
| Parking | TSK paid-parking zones, and Golemio live occupancy where sensors exist (P+R and some garages) |
| Traffic, noise, air | TSK traffic report (calibration). Prague strategic noise maps (check availability). ČHMÚ air-quality stations. |
| Rent, tax, cost of living | Published aggregates (Deloitte Rent Index, ČSÚ); the Prague property-tax ordinance |
| Curiosities and street art | Atlas Obscura, Street Art Cities, visitczechia: **for discovery only**. We write our own text and cite sources. Photos only from Wikimedia Commons with attribution. |

Every curated record (`data/curated/*.yaml`) has `sources: [url]` and `verified: <date>`. The UI shows these in the info panel.

## 6. Architecture
```
praha-sim/
  CLAUDE.md  README.md  LICENSE  LICENSES.md  ATTRIBUTION.md  (§9)
  .claude/settings.json  .claude/skills/*  .claude/agents/*        (§10, created FIRST)
  .github/workflows/deploy.yml
  docs/ ARCHITECTURE.md  schemas.md  STATUS.md  efficiency-log.md  EFFICIENCY_REPORT.md (end)
        architecture-of-prague.md   # era/style guide = spec for §7A (researched, sourced)
        visual-benchmark.md         # viewpoints + scoring rubric
  pipeline/prague_pipeline/
      cli.py  areas.py  fetch/
      stages/ 01_boundaries 02_terrain 03_buildings 04_era_classify 05_facade_params
              06_roads 07_landuse 08_pois 09_population 10_transit 11_demand_assignment
              12_flood 13_air_noise 14_pack
  data/raw (ignored)  data/build (ignored)
  data/curated/ landmarks notable_buildings curiosities street_art companies constructions
                districts_econ district_style_priors events_calendar delivery_profiles
                services_overrides audio_emitters (all .yaml)
  web/src/ core/ data/ render/{terrain,buildings/{massing,facade,kits,roofs},roads,water,
           vegetation,sky,weather,decor(seasonal),vehicles,peds,boats,aircraft,fx,picking,lod}
           sim/{network,macro,micro,lod-window,transit,peds/{archetypes,activities},logistics,
           enforcement,emergency,fire,flood,air,noise,citizens,happiness,events,construction,
           boats,aviation,utilities}
           audio/ ui/ i18n/
  web/assets/kits/  # facade module kits per era (glTF), CC0 textures
```
- **Runtime data:**
  - `index.json` lists tiles and global files.
  - Tiles are `.bin.gz` with quantized coordinates, decompressed in the browser with `DecompressionStream`.
  - Per building: a facade parameter record (~32 bytes).
  - Global files: `network.bin`, `transit.bin`, `macro_flows.bin`, flood depth rasters, air and noise grids.
- **Budgets:** ≤20 MB initial load, ≤250 MB total (the Pages limit is 1 GB).
- **Threads:** main (render, UI), simulation worker, mesh worker (tile decoding, extrusion, facade module placement).

## 7A. "Prague look": era-aware, data-driven buildings (the core quality problem)
**Your concern is right.** Generic copy-paste buildings are what makes city games look fake. Prague is layered. Each period added new districts and also reshaped existing ones: Baroque facades over Gothic houses, the slum clearance of Josefov, panel buildings filling gaps in 19th-century blocks, rooftop extensions, insulated and recoloured panel estates, glass offices among tenements. The system must model this layering.

**Honest limit:** no dataset describes every facade of all 150–200k buildings. The closest realistic result in a browser combines five things:
- real geometry and roofs
- real colours where imagery allows
- era-correct construction kits whose rhythm comes from each building's real dimensions
- a curated tier of notable buildings
- a measured validation loop

The result is not photoreal, but every building is unique and plausible for its place.

### 7A.1 Research first, then code
- The researcher writes `docs/architecture-of-prague.md` **before any facade code**. For each era it covers:
  - date range and visual characteristics (materials, colours, window types and proportions, bay widths, floor heights, cornices, roofs, ground floors, ornament)
  - typical districts
  - how the era changed existing districts
  - CC-licensed reference photo links
  - the list of kit modules needed
- `district_style_priors.yaml` gives era shares per cadastral area (112), sourced.
- This document is the spec Claude follows. That saves tokens and keeps the style consistent.

### 7A.2 Era and style taxonomy (to be refined by the research)
| Code | Era / style | Where (examples) |
|---|---|---|
| E01 | Romanesque/Gothic (mostly landmarks, rotundas, Gothic cores) | Castle, Old Town, Vyšehrad |
| E02 | Renaissance (sgraffito, gables, arcades) | Hradčany, Malá Strana, Old Town |
| E03 | Baroque burgher houses and palaces (pastel plaster, window surrounds, mansard roofs with dormers, house signs, portals) | Malá Strana, Old Town, Hradčany, older parts of Nové Město |
| E04 | Classicism / Empire (plain, regular, pediments) | early Karlín, Nové Město |
| E05 | Historicist tenements, 1860–1900 (perimeter blocks with courtyards, rusticated ground floor, pediments, corner oriels). Rich vs. plain variants. | Vinohrady (rich), Žižkov (plainer), Smíchov, Karlín, Holešovice, Nusle, Libeň |
| E06 | Art Nouveau (floral stucco, curved gables, ironwork, mosaics) | Josefov after slum clearance (Pařížská), Wenceslas Sq., Vinohrady |
| E07 | Cubism / Rondocubism, **curated individually** (rare, unique to Prague) | Under Vyšehrad, Celetná, Na Poříčí |
| E08 | Interwar functionalism (white or ceramic-tile cladding, ribbon windows, flat roofs, rounded corners); villas and garden suburbs | Dejvice, Letná, Holešovice, Vršovice; Baba, Ořechovka, Spořilov, Barrandov |
| E09 | Village cores and family houses, all eras | Old villages absorbed into the city (Stodůlky, Chodov, Kunratice…), outskirts |
| E10 | Sorela / early post-war (symmetric, classicizing) | Dejvice (Hotel International), Hloubětín, Strašnice |
| E11 | Early panel (T06B, G-systems), 1955–70 | Early housing estates (verify list) |
| E12 | Mature panel estates, 1970–92: **VVÚ-ETA, Larsen-Nielsen, T08B…** Each system has its own facade pattern. State: original grey or insulated and recoloured. | Jižní Město (Larsen-Nielsen and VVÚ-ETA dominate), Bohnice (VVÚ-ETA, L-N, T08B, 1972–80), Jihozápadní Město, Černý Most, Modřany, Řepy, Barrandov |
| E13 | Socialist modernism and brutalism, **mostly curated** | Kotva, Máj, Federal Assembly, InterContinental, Congress Centre, Žižkov TV Tower |
| E14 | Post-1990 and contemporary (curtain-wall offices, malls, developer housing, logistics boxes) | Pankrác, BB Centrum, Chodov, Karlín riverside, Anděl, outskirts |
| E15 | Historic industrial (brick, sawtooth roofs, chimneys, loft conversions) | Smíchov, Karlín, Holešovice, Vysočany |
| T* | Typologies that cut across eras | Schools (historicist vs. socialist pavilion types), pavilion hospitals, churches, garages, allotment huts, kiosks, metro entrances |

### 7A.3 Era classification pipeline (`04_era_classify`), strongest evidence first
1. A curated override (`notable_buildings.yaml`, `landmarks.yaml`).
2. Wikidata inception date and style, or the heritage catalogue (via OSM `wikidata`, `ref:ÚSKP`).
3. RÚIAN completion date, or OSM `start_date` / `building:architecture`.
4. RÚIAN construction type (prefab panel → E11 or E12; steel or prefab → industrial or modern; timber → huts).
5. Historical orthophoto presence flags (1938, 1953, 1975, 1988). A small classifier checks whether each footprint is built in each year, which bounds the building's age.
6. Shape features:
   - footprint shape (slab depth and length as multiples of panel modules, point towers)
   - perimeter-block membership and shared walls
   - storey height (height ÷ RÚIAN floors: more than about 3.6 m suggests historic, about 2.8 m suggests panel)
   - roof form from LOD2 (mansard with dormers vs. flat)
   - plot size
7. The district prior breaks ties.

Output per building: `era`, `style_variant`, `confidence`, `evidence`, plus **layering fields**:
- `facade_era` (what you see) vs. `structure_era`
- `roof_mod`: rooftop extension, detected from LOD2 and orthophoto
- `renovation`: none, restored, or insulated and recoloured
- `infill`: a building that does not fit its block, such as a modern or panel building in a historic block

These are shown in the info panel, e.g. "historicist tenement c. 1890 (estimate, medium confidence); roof extension post-2000".

**Accuracy check:** a labelled sample of 300 or more buildings (from Wikidata, heritage records and RÚIAN dates, held out of training). Target: at least 85% correct era bin before scaling. A debug **"Era lens"** colours the map by era, so you can spot wrong districts and fix them through priors or overrides.

### 7A.4 Facade parameters (`05_facade_params`), unique per building
- **Edge roles:** a street front gets windows; a courtyard side gets simpler windows; a **party wall shared with a neighbour stays blank**. A party wall left exposed by a gap or demolition shows the blank fire walls typical of Žižkov.
- **Floors:** RÚIAN floor count. Storey height comes from the real height, with a taller ground floor on commercial streets.
- **Bays:** real frontage length ÷ era bay width (e.g. Baroque ~2.6–3.2 m, panel module 3.6 or 6 m). The window rhythm therefore follows each building's true size.
- **Ground floor:**
  - shopfronts where OSM shops or venues sit inside the building, with the real shop category as plain text and **no logos**
  - carriage entrances on tenements
  - arcades where mapped (Malá Strana, Old Town Square)
  - garage doors
- **Corners:** oriels and turrets on historicist corner buildings; rounded corners on functionalist ones.
- **Roof:** real LOD2 shape. Dormers by era and roof area. **Colour sampled from the IPR orthophoto** (real red tile vs. grey sheet metal vs. green copper vs. flat bitumen).
- **Facade colour:**
  - Priority 1: sampled from the IPR textured mesh, if its licence allows.
  - Priority 2: the era × district palette with seeded variation, wide in the historic centre and narrow within one panel estate (realistic). Panel estates get the colour schemes typical of insulation renovations.
- **Ornament level:** era × prominence (on a square or boulevard) × the district's historical wealth (Vinohrady and Malá Strana richer, Žižkov plainer).
- **Details:** iron balconies (historicist piano nobile), continuous balconies (functionalist), loggia grids per panel system, house signs (curated famous ones), weathering vs. restored.

### 7A.5 Rendering technique
- **LOD0 (< ~300 m): real geometry.**
  - Window, surround and pediment modules, cornice profiles swept along the eaves, string courses, balconies, oriels, dormers and shopfronts.
  - All instanced from **era kits** of about 20–60 modules each (Baroque, historicist rich and plain, Art Nouveau, functionalist, Sorela, panel kits per system, modern, industrial, village).
- **LOD1 (300 m–2 km):** shader-drawn facade from the per-building parameter texture. Window grid, colours and relief maps.
- **LOD2 (> 2 km):** colour plus night window lights.
- **Materials:** CC0 PBR-lite sets (plaster, brick, stone, concrete, glass, metal, roof tile) in world space, tinted, with grime and ambient occlusion.
- **Notable tier (200–500 buildings):** hand-tuned parameters or custom models, e.g. Dancing House, Kotva, Myslbek, Zlatý Anděl, Palladium (behind its historic facade), Fantova budova, Veletržní palác, Baťa, Lucerna, City Tower, Masaryčka. The **heroes (30–50 landmarks)** get full models.
- **Optional stretch:** if IPR releases the textured mesh as open data, a "high-fidelity core" streams decimated mesh tiles for a few historic blocks.

### 7A.6 Validation loop
- `docs/visual-benchmark.md` lists about 25 viewpoints covering every era and district, for example:
  - Old Town Square, Nerudova, Mánesova (Vinohrady), Seifertova (Žižkov), Křižíkova (Karlín)
  - Vítězné nám. (Dejvice), Baba, Ořechovka
  - Chodov/Háje, Stodůlky, Bohnice
  - Pankrác, Port7 Holešovice, Anděl, Barrandov, Letná
- The `perf-check` skill renders them, and the `visual-reviewer` agent scores them against the rubric: massing, era, colour, roof, ground floor, signature details, each 1–5.
- You compare side by side with Mapy.cz 3D or your own photos. This is viewing only; we never copy their imagery.
- Gate: an average of at least 4/5 before M4, and again before scaling citywide.

## 7. Simulation and features (numbers in brackets = your list)
**7.1 Clock and calendar:**
- Real dates, weekdays, holidays and school breaks.
- `events_calendar.yaml` holds recurring events with verified dates.
- **Christmas:**
  - Street decorations and lights from late November.
  - Christmas markets at Old Town Square (with the **big Christmas tree** and its lighting ceremony), Wenceslas Square, Náměstí Míru and Republic Square.
  - Live-carp sellers just before Christmas Eve.
  - New Year's Eve crowds.
- **Other events:** Easter markets; witch-burning night (30 April); Majáles; Prague Marathon; Prague Spring; Prague Pride; Signal festival; summer Letná and Náplavka life.
- **Random beer and food festivals** at Náplavka and in parks (Letná, Riegrovy sady, Stromovka…), plus the Saturday Náplavka farmers' market.
- Events change crowds, closures, noise and the city feed.

**7.2 Citizens and districts [2, 7]:**
- Each building's residents = flats × household size, scaled to the ZSJ census total.
- Households carry sampled attributes; jobs are estimated per building.
- Clicking a pedestrian shows a generated profile.
- District panel: population, density, rent per m², property-tax coefficient, unemployment where published, air and noise. Each metric shows its source, or is marked "estimate".

**7.3 Traffic [8, 9]:**
- **Macro layer, offline:** time-of-day demand (homes ↔ jobs, schools, shops, plus external commuters via D0, D1, D5, D8, D10, D11), mode split, and an hourly assignment with BPR delay curves. Calibrated to about 20 TSK count profiles (±25%).
- **Micro layer, near the camera:** Intelligent Driver Model car-following, lane changes, fixed-time signals and priority rules, yielding to trams, parking.

**7.3b Smooth simulation window (your concern): yes, achievable**
- **Three zones** around the camera's ground footprint:
  - *visible*: simulated and rendered
  - *buffer*: 25% past the draw distance, at least 250 m (40–60% until the fix round before M7); simulated, not rendered
  - *outside*: macro flows only
- Agents spawn only in the buffer outside the view, or at natural sources (garages, car parks, side streets, tunnel portals). They despawn only outside both the buffer and the view, or at natural sinks. **No pop-in or pop-out at the screen edges.**
- The buffer is pre-filled from macro density and speed, so roads you pan to already carry the right traffic.
- Jumps (search, teleport) pre-seed the target area at equilibrium before showing it, behind a short camera move or fade.
- Zooming out cross-fades agents to cheap point sprites with the **same IDs**, so motion stays continuous.
- Over budget: density is thinned only in the buffer, never in view.
- **Test:** a Playwright pan across busy roads counts visible pop-ins (new IDs appearing inside the view and not at a source). It must be zero.

**7.4 Vehicles [15]:** about 25 instanced models:
- Cars of several sizes, EVs, taxis.
- Vans; 3.5 t, 7.5 t and 12–18 t trucks; articulated trucks (TIR).
- Motorbikes, e-scooters, bikes.
- Buses and coaches.
- Garbage trucks, sweepers, snowplows.
- Police, fire engines, ambulances.
- Grocery-delivery, parcel and postal vans.

**7.5 Public transport [5]:**
- All lines from GTFS, timetable-accurate: metro A/B/C (61 stations, x-ray underground view), trams, buses, trolleybuses, S-trains, ferries, the Petřín funicular.
- Real depots: metro Hostivař, Zličín, Kačerov; tram depots and bus garages.
- Night lines replace the metro at night.

**7.6 Pedestrians with archetypes [8, your comment]** (state machines plus "activity spots"; only near the camera, so the cost is low):
| Archetype | Behaviour |
|---|---|
| Tourist | Follows the Royal Route; stops at landmark viewpoints; photos and selfies; souvenir shops; guided groups following an umbrella |
| University student | Near faculties and libraries; sits on benches reading notes; groups; cafés |
| Office worker | Fast and direct; coffee in the morning; lunch around 12–13 |
| Police patrol | Slow, in pairs, scanning; reacts to violations and incidents nearby |
| Others | Joggers (Stromovka, embankments), dog walkers, parents with prams, elderly people (slower, benches), school groups, buskers on Charles Bridge, food couriers, market vendors |
| People experiencing homelessness; intoxicated night revellers | Portrayed **respectfully, without caricature**. Placed by time and place, not by district stigma. A contact can lower a nearby agent's mood slightly and briefly. Outreach workers and municipal police may respond. The effect on district statistics stays negligible. |

- About 10 vertex-animation poses: walk, run, stand, sit, photo/selfie, read, phone, talk, point, celebrate.
- Weather changes the mix: umbrellas, fewer tourists in rain, sledders in snow.

**7.7 Logistics and truck rules [18]:**
- Delivery windows:
  - Supermarkets: early morning plus a midday wave.
  - Centre shops: vans before about 10:00.
  - Parcel vans: daytime.
  - Garbage trucks: by district schedule.
- Articulated trucks (TIR) travel only on roads allowed for heavy goods vehicles, between motorways and distribution centres.
- Encoded rules (confirm in M5):
  - A zone above 6 t has covered the wider centre since 1993; permit only, Euro 6 for permits since 2022.
  - In the historic centre, vehicles above 3.5 t are banned on weekdays 8–18, and buses at all times.
  - A 12 t transit ban on approaches from D0 junctions.

**7.8 Enforcement [18]:**
- Small probabilities per trip: a truck strays into a restricted zone, a car speeds or runs a red light, someone parks in a bus lane, someone drives drunk at night.
- Detected by cameras or a nearby patrol.
- Response: police are dispatched, the vehicle is stopped at the roadside (briefly blocking a lane), and a fine appears in the city feed. A tow truck can come for bus-lane parking.
- Accident risk rises with speeding and with rain or ice.

**7.9 Emergency services [5, 11]:**
- Prague fire brigade (HZS) and volunteer units; state and municipal police; Prague ambulance service (ZZS HMP) bases; hospitals with ERs.
- The nearest unit by travel time responds, using priority routing (tram tracks, bus lanes, oncoming lanes).
- Cars pull aside and form the **Czech emergency corridor** (*záchranářská ulička*); signals give priority.
- Congestion still slows response.

**7.10 Fire:**
- Intensity grows and can spread to adjacent buildings.
- The building evacuates and onlookers gather.
- Police close the street; an ambulance and a ladder truck come where needed.
- The fire is extinguished, and the building goes from damaged to repaired.

**7.11 Flood:**
- Scenario slider up to the 2002 level (~5,160 m³/s) and beyond.
- Precomputed depth rasters, with and without mobile barriers, validated against the official Q20, Q100 and 2002 zones.
- Effects:
  - Roads close and traffic reroutes.
  - Flood gates close metro stations; replacement buses run.
  - Residents evacuate to shelters.
  - Firefighters pump.
  - "Deploy barriers" takes time to complete.

**7.12 Other events:**
- Accident; tram breakdown; district power outage (signals go dark, police direct traffic).
- Burst water main; snowfall (snowplows); heatwave; smog inversion.
- Marathon or demonstration closures; football derby or hockey celebration; big concerts.

**7.13 Time, weather and season [13]:**
- Visuals: sun, sky, fog, rain and snow, wet roads, snow on roofs, seasonal foliage, cherry blossom on Petřín, night lights, seasonal decorations.
- Behaviour:

| Condition | Behaviour |
|---|---|
| Rain | Fewer pedestrians, more PT, slower traffic |
| Snow | Slower, more accidents, snowplows, sledding in parks |
| Heat | Pools, beer gardens, Náplavka, boats |
| Night | Nightlife zones, night PT |
| Weekend and holidays | No commuter peaks |

**7.14 Boats [12]:**
- Tourist boats and historic paddle steamers, PID ferries, pedal boats, rowers, barges, moored hotel and restaurant boats.
- Locks (Smíchov, Štvanice, Troja) work as timed holds.

**7.15 Airports [16]:**
- LKPR, runways 06/24 and 12/30, with scripted approaches and departures.
- Kbely (LKKB, plus the aviation museum), Letňany (LKLT), Točná (LKTC).
- Hospital helipads with an air ambulance.

**7.16 Constructions and "Finish building" [14]:**
- Each project in `constructions.yaml` has: a before state (fences, cranes, partial mass), an after state, effects (happiness in a radius, network changes) and a status.
- **D0 northern ring, stages 518 (Ruzyně–Suchdol) and 519 (Suchdol–Březiněves), linking D7 and D8:**
  - Three tunnels (~1.2 km in total) and a bridge over the Vltava at Suchdol, with tunnels on both sides.
  - Environmental approval (EIA) granted; ŘSD's planned start was 2027–28 as of 2025 sources (recheck).
  - Shown as a *planned* corridor. "Finish building" adds it to the network, and truck transit shifts off city streets, which links to the 12 t ban.
  - Optionally stage 520 (Březiněves–Satalice).
- **Others (status to verify):** Metro D (Pankrác–Nové Dvory), Dvorecký most, D0 stage 511, Smíchov terminal and Smíchov City, Vltavská filharmonie, Bubny-Zátory, new tram lines, the airport rail link, the parallel runway at LKPR.

**7.17 Happiness and lenses [7]:**
- Happiness weighs: services within walking distance (school, health, police, fire, parks, PT), noise, air, commute, rent burden, construction nuisance, flood exposure, events.
- Lenses: population, rent and tax, traffic, PT coverage, noise, air, green access, each service type, flood risk, constructions, happiness, **era**.

**7.18 Collectibles [10, your comment]:**
- **Curiosities (40–60):** unmarked; they appear when you zoom close. Tracker "found n/N" in localStorage, hints per district. Items include:
  - The **R2-D2 vent**: a painted vent of the 1962 fallout shelter in the upper part of Folimanka park, Prague 2, near Bělehradská. Prague 2 decided to keep it.
  - Folimanka and Parukářka bunkers
  - Kafka rotating head
  - TV Tower babies
  - Černý's "Piss" fountain
  - Hanging Freud
  - Vinárna Čertovka pedestrian traffic light
  - Cubist lamp post
  - Wenceslas on an upside-down horse (Lucerna)
  - The thief's arm at St James
  - Devil's Column
  - Wallenstein Garden dripstone wall
  - New Town Hall paternoster lift
  - Speculum Alchemiae
  - Letná metronome
  - Petřín mirror maze and Hunger Wall
  - Abandoned Vyšehrad station
  - Křižík fountain
  - Strahov cabinet of curiosities
  - "Brown-nosers" at Futura gallery
  - Střešovice PT museum
  - Old-New Synagogue attic
  - Kafka's grave (New Jewish Cemetery)
  - All to verify.
- **Street-art gallery (new):** discovered pieces go into a gallery screen. Examples:
  - Artwall Gallery (Letná riverside)
  - Holešovice warehouse murals (Tusarova and Argentinská, e.g. the Tim Marsh Attenborough mural)
  - MeetFactory (Smíchov)
  - Těšnov legal "hall of fame"
  - Lennon Wall
  - Selected works by Pasta Oner
  - Street art changes often, so each item has a `verified` date.
- **Copyright:** we do not reproduce artworks as textures. In-game we place a stylized placeholder or silhouette. The gallery card shows our own text, the artist and a link, plus a Wikimedia Commons photo with attribution where one exists. Character-like objects (R2-D2) are modelled as a simplified painted vent and named factually.
- **Landmarks [1]:** 30–50 with facts and sources.
- **Companies [17]:** verified addresses (ARES or official sites). Office centres list their tenants.

**7.19 Added scope, from your comments:**
- **Utilities:** power (PRE substations, outage events), water and the Podolí waterworks, the central wastewater plant and the historic Bubeneč plant, district heating and the Malešice waste-to-energy plant, Pražské služby waste collection by schedule with recycling points, street cleaning, TSK winter maintenance.
- **Government:** Prague Castle (President), Chamber of Deputies (Thun Palace), Senate (Wallenstein Palace), Government Office (Straka Academy), ministries, Prague City Hall and the 57 district town halls, courts, Pankrác prison, embassies (incl. Schönborn Palace), police HQ.
- **Tourism:** hotels with seasonal occupancy (calibrated to ČSÚ guest statistics), hotspots, tour groups and coach parking, souvenir shops. This feeds the tourist archetype.
- **Sports:** stadiums (Letná, Eden, Strahov), O2 arena, Štvanice, **public pools** (Podolí, Šutka and others), natural swimming spots, winter rinks, and **sports courts and pitches from OSM** (good Prague coverage; notable venues verified). Event-day traffic.
- **Cemeteries:** Olšany, Vyšehrad (Slavín), the Old and New Jewish cemeteries, Malvazinky, Ďáblice and others.
- **Air quality:** emissions from traffic flow plus heating, using RÚIAN heating type (solid-fuel houses on the outskirts → winter smog), plus weather (wind and inversion). A 100 m grid, calibrated to ČHMÚ stations. Winter is visibly worse.
- **Noise:** from road, tram, rail and flight paths; checked against the strategic noise maps.
- **City feed:** short fictional citizen posts reacting to events, weather, constructions and the trams.
- **Shareable state:** URL bookmarks for camera, time and weather; scenario save and load.
- **Accessibility (built in from M2, not bolted on):** keyboard control, colour-blind-safe lenses, scalable UI, labelled panels, reduced-motion option, subtitles for audio.
- **Live Prague mode (M9):** your own Golemio key brings real PT positions and **live parking occupancy** where sensors exist; elsewhere it is simulated and labelled as such. The key stays in your browser.
- **Ride-along camera:** follow a tram, bus, metro train, ambulance or boat. It uses a spring arm with BVH raycasts, so it **never enters a building volume**: it shortens or rises in narrow streets. A cab view looks out of the front of the vehicle (no interior needed); the metro uses a tunnel camera. Test: automated ride-alongs assert "camera inside a building" is never true.
- **Ambient audio, location-true:**
  - Sound emitters exist only where the source exists. Tram bells come only from tram agents; church bells from the actual main churches on their schedule; the Astronomical Clock chime on the hour; river, park birds by season, traffic hum from flows, crowds by density, construction sites, weather.
  - When you follow a bus or tram, "Příští zastávka: {stop}" is spoken from GTFS stop names. It uses the browser's Czech speech voice where available, with a fallback to pre-generated clips from a licence-checked TTS voice. We never use real DPP recordings, which are copyrighted.
  - Terminal-stop and request-stop phrases too, where the data has them.
- **"About the data" screen:** sources, dates, estimates marked as estimates.
- **Out of scope for now:** historical mode. Build mode maybe later.

## 8. Performance tiers and simplifications
| Tier | Micro vehicles | Pedestrians | Facade LOD0 radius | Shadows/effects |
|---|---|---|---|---|
| Low | 1,500 | 1,000 | 150 m | none |
| Medium | 5,000 | 3,000 | 300 m | near shadows |
| High | 12,000 | 8,000 | 500 m | cascaded shadows, ambient occlusion |

Simplified:
- Statistical citizens.
- Micro simulation near the camera with a buffer.
- No interiors.
- Kit-based facades driven by data rather than per-building photo textures.
- Vertex-animated pedestrians.
- Fixed-time signals.
- Precomputed floods.
- Fire spreading between neighbouring buildings.
- Scripted boats and aircraft.
- Air and noise on a coarse grid.

Targets: Medium at 60 fps on an Iris Xe class laptop in the pilot; Low at 30+ fps citywide. Under 500 draw calls (instancing), under 1.5 GB memory, simulation tick under 8 ms.

## 9. Publishing and licensing (`LICENSE`, `LICENSES.md`, `ATTRIBUTION.md`, in-game credits)
Written carefully and honestly. It is not legal advice; any commercial use would need a lawyer.

**Code**
- **PolyForm Noncommercial 1.0.0**: free for personal, educational, research and hobby use; commercial use and reselling are not allowed.
- The README states honestly that this is *source-available*, not OSI "open source".

**Our own content**
- Models, textures, texts and audio: **CC BY-NC-SA 4.0**.

**Data (honest exception)**
- OSM-derived data stays under **ODbL 1.0**, which allows commercial use. We **cannot add a no-commercial-use condition to it**, and we say so.
- Attribution "© OpenStreetMap contributors".

**Other attributions**
- IPR Praha: CC BY, "data base © IPR Praha".
- ČÚZK RÚIAN, ČSÚ, PID/ROPID GTFS: their open-data terms (exact wording verified in M0).
- Wikidata: CC0.
- Wikimedia Commons photos: per-file licence and author.
- CC0 textures (ambientCG, Poly Haven).
- Fonts under OFL.
- TTS voice: its licence checked before use.
- Third-party code notices are generated automatically (Three.js MIT, Preact MIT, suncalc BSD…).

**Trademarks and affiliation**
- "Cities: Skylines" belongs to Paradox; it is named only in the legal notes (no affiliation, some inspiration), never as a name or logo of ours.
- Company, shop and transit brands are used only as text to identify real places. No logos; no affiliation or endorsement implied.
- R2-D2 is named factually and simplified.

**Third-party works**
- Street art and curiosity texts: we never copy third-party text or artworks.

**Accuracy and privacy disclaimer**
- Estimates are labelled as estimates.
- Not for navigation, emergency planning or real flood risk; we point to the official maps.
- Generated citizens are fictional.
- No tracking; settings are stored only locally.

**Deploy**
- GitHub Actions restores cached raw data, runs the pipeline, builds and deploys to Pages.
- Generated data never enters git history.

## 10. Claude Code setup, created FIRST, with efficiency measured
**M0 creates these files before any feature code**, and later work must follow them:
1. **`CLAUDE.md`** (under ~120 lines): stack, commands, directory map, coordinates, performance rules, "facts need sources", "never open generated data, use `uv run pp.py stats` or `docs/schemas.md`", "facades follow `docs/architecture-of-prague.md`".
2. **`.claude/settings.json`:**
   - Deny `Read` on `data/raw/**`, `data/build/**`, `web/public/data/**`, `node_modules/**`, `dist/**`.
   - Allow-list `npm run *`, `uv run *`, `git status/diff`.
   - A light PostToolUse hook running Prettier and ESLint on the edited file.
3. **Skills:**

   | Skill | Purpose |
   |---|---|
   | `prague-data` | Pipeline stages, adding layers, running one stage on the pilot or fixture area, schemas |
   | `curate-facts` | YAML schemas and verification rules (primary source, OSM or Wikidata match, own wording, licence of any image) |
   | `facade-kit` | Adding or adjusting an era kit, classification rules and district priors; how to run the era lens and the benchmark |
   | `sim-system` | Template for a simulation system or event (worker module, protocol, tick budget, seeded RNG, test) |
   | `perf-check` | Performance table plus benchmark screenshots against budgets |
   | `session-close` | Updates `STATUS.md` and appends an `efficiency-log.md` entry |

4. **Subagents** (few, because each starts cold):

   | Agent | Model | Tools | Role |
   |---|---|---|---|
   | `fact-researcher` | Sonnet | WebSearch, WebFetch, Write only to `data/curated/**` and `docs/architecture-of-prague*` | Batch research; returns only YAML or doc sections |
   | `gis-pipeline` | Sonnet | | `pipeline/**` |
   | `test-runner` | Haiku | | Runs tests and benchmarks; returns only failures and summary tables |
   | `perf-reviewer` | Sonnet | read-only | Hot-loop and draw-call review of `render/` and `sim/` diffs |
   | `visual-reviewer` | Sonnet | Read (screenshots) | Scores benchmark screenshots against the rubric and the architecture guide |

   The main session (Opus) keeps the architecture, simulation algorithms, shaders and facade system design.
5. **Habits:**
   - One milestone per session, starting in plan mode.
   - `session-close` at the end, then `/clear`.
   - Files under ~400 lines.
   - A fixture tile for tests.
   - CLI summaries instead of opening data files.
6. **Efficiency report:**
   - Each `efficiency-log.md` entry records: goal, session tokens and cost (from the app's usage view or the `explain-usage` skill), subagent tokens (reported by each agent call), files read, rework, which skill or agent helped or hurt, and spec gaps found.
   - An interim report after M3 lets us adjust the setup early.
   - The final **`docs/EFFICIENCY_REPORT.md`** comes at the end: what saved tokens, what did not, and reusable templates and lessons for your future projects.

## 11. Roadmap
| # | Milestone | Done when |
|---|---|---|
| M0 | Claude files (§10), repo skeleton, licence documents (§9), GitHub repo, Pages "hello Prague" | URL loads; licence documents reviewed by you |
| M1 | Pipeline v1 for the pilot (Praha 1, 2 and the river corridor of 3/5/7/8): boundaries, terrain, buildings (IPR, RÚIAN, OSM), roads, land use, POIs, population | `pp stats` matches ČSÚ ZSJ totals exactly |
| M2 | Renderer v1: massing, LOD2 roofs, orthophoto roof colours, roads, river, parks, trees, camera, sun and time, picking and info panel, lenses, search, minimap, accessibility basics | 60 fps Medium in the pilot |
| **M2b** | **Prague look:** architecture guide and priors (research) → era classifier (≥85% on the labelled set) → facade parameters → era kits (LOD0, LOD1) → notable tier → benchmark loop | Benchmark average ≥4/5; era lens shows no glaring district errors |
| M3 | Content: landmarks, curiosities, street-art gallery, services, utilities, government, sports and pools, cemeteries, tourism, companies, district economics. **Interim efficiency report.** | All records sourced and coordinate-checked |
| M4 | Simulation core: transit (GTFS), macro flows, micro traffic with **smooth LOD window**, pedestrian archetypes, parking | Zero pop-ins in the pan test; timetable accuracy test passes |
| M5 | Logistics, truck rules, enforcement, accidents, utilities vehicles | Truck violation stopped within N game minutes |
| M6 | Events: fire, flood, outage, closures, emergency corridor | Fire e2e passes; flood matches the official zones |
| M7 | Environment: weather, seasons, Christmas and festivals, air and noise, boats, airports, location-true audio | Toggles change behaviour statistics; no out-of-place emitters |
| M8 | Citizens, happiness, city feed, constructions incl. D0 518/519 "Finish building" | Finishing changes the network, happiness and truck routes |
| M9 | Whole city scale-up, tier tuning, live mode (PID, parking), ride-along cams, shareable state, i18n polish, credits, **final efficiency report**, release | Low tier 30 fps citywide; ride-along tests pass; public release |

## 12. Risks and limitations
- Facade realism is bounded by data. We report era-classification accuracy openly and show estimates as estimates.
- The IPR textured mesh licence is unknown, so the plan does not depend on it.
- Construction statuses (e.g. D0 north), truck-zone details, street art and company addresses change. Every record has a `verified` date, and the researcher rechecks before release.
- Traffic is believable, not predictive (±25% against counts). The flood model is static, not hydraulic.
- PolyForm Noncommercial may put off some contributors. ODbL data stays commercially reusable by law.

## 13. Verification
- **Pipeline (pytest):** population sums equal ČSÚ; era classifier accuracy on the held-out set; no zero-height buildings; connected graph; GTFS stops snap to the network.
- **Unit (vitest):** Intelligent Driver Model stability, routing, truck restrictions, deterministic seeds, GTFS position accuracy, facade bay and floor derivation.
- **E2E (Playwright via `test-runner`):**
  - loads with no console errors; landmark panel opens
  - collectible tracker increments; gallery entry added
  - fire is responded to; flood closes roads and stations
  - construction swaps the geometry
  - **pan pop-in count is zero**
  - **ride-along camera is never inside a building**
  - audio emitters only near their real sources
- **Visual:** the benchmark viewpoints scored by `visual-reviewer`, plus your side-by-side check with Mapy.cz 3D or photos.
- **Performance:** `perf-check` on the Low and Medium tiers.
- **Deploy:** open the Pages URL in a clean browser profile after each milestone.

## Sources consulted during planning
- usaciv: https://karpathy.ai/usaciv/
- IPR open data (CC BY): https://www.geoportalpraha.cz/en/data-and-services/open-data
- IPR 3D buildings: https://geoportalpraha.cz/en/data-and-services/articles-and-projects/3d-model/3d-model-budovy-mosty
- IPR photorealistic mesh: https://geoportalpraha.cz/en/data-and-services/articles-and-projects/3D-model/3D-mesh
- IPR historical orthophotos: https://geoportalpraha.cz/en/data-and-services/articles-and-projects/ortofoto/ortofoto-cernobile
- RÚIAN building attributes: https://cuzk.gov.cz/ruian/Poskytovani-udaju-ISUI-RUIAN-VDP/Ciselniky-ISUI/Atributy-stavebniho-objektu.aspx and https://cuzk.gov.cz/ruian/Poskytovani-udaju-ISUI-RUIAN-VDP/Ciselniky-ISUI/Atributy-stavebniho-objektu/Druhy-konstrukci-stavebniho-objektu.aspx
- Building age in RÚIAN, OSM discussion (2017): https://lists.openstreetmap.org/pipermail/talk-cz/2017-January/015658.html
- Panel systems: https://www.estav.cz/cz/5773.konstrukcni-soustavy-panelovych-domu-jejich-vyvoj-a-typy-pudorysy and https://www.archip.eu/wp-content/uploads/2024/05/ARCHIP_MA2020_Shovikova-Yelyzaveta_BOOKLET.pdf
- PID open data: https://pid.cz/o-systemu/opendata/
- Truck zones: https://tn.nova.cz/auto/clanek/422512-praha-vyhani-z-ulic-nakladaky-starsi-vozidla-se-do-centra-nedostanou , https://ekonomickydenik.cz/praha-rozsiri-zakaz-tranzitni-nakladni-dopravy-nad-12-tun-pres-rezidencni-ctvrti-mesta/
- D0 518/519: https://md.gov.cz/getattachment/Media/Media-a-tiskove-zpravy/RSD-vypise-architektonickou-soutez-na-most-pres-Dr/infoletak_d0-518-ruzyne-suchdol.pdf.aspx , https://forbes.cz/severni-cast-prazskeho-okruhu-ma-stanovisko-eia-stat-na-podzim-zacne-vykupovat-pozemky/ , https://www.denik.cz/podnikani/prazsky-okruh-sever-20250930.html
- R2-D2 vent: https://www.atlasobscura.com/places/r2d2-of-prague , https://www.archiweb.cz/en/n/home/praha-2-nebude-z-vyduchu-bunkru-na-folimance-odstranovat-robota
- Street art: https://streetartcities.com/cities/prague , https://www.visitczechia.com/en-us/news/2026/05/n-discover-czech-mural-and-street-art
