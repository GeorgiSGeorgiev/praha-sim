# Architecture of Prague: the facade spec

**Status: skeleton (M0).** The `fact-researcher` agent fills this document in milestone **M2b**, *before* any facade code is written. Facade code must follow it (the `facade-kit` skill). Every section needs sources, using CC-licensed reference photo links only, and our own wording.

## How to fill each era section (template)
```markdown
## Exx — <name> (<date range>)
- Where: districts / cadastral areas, with rough shares (also in district_style_priors.yaml)
- How it changed existing districts: ...
- Massing: typical floors, storey height (m), depth, block type
- Facade: materials, wall colours (palette with sRGB), trim, window type and proportions, bay width (m)
- Ground floor: ...
- Corners / special elements: ...
- Roof: shapes, dormers, materials and colours
- Ornament level and its variation (rich vs plain streets)
- Renovation states seen today: ...
- Real exceptions to model (curated): ...
- Kit modules needed: ...
- Reference photos (Wikimedia Commons, CC): ...
- Sources: ...
```

## Era list (from ARCHITECTURE §7A.2; refine with research)
- **E01** Romanesque / Gothic: mostly landmarks; Gothic cores hidden behind later facades.
- **E02** Renaissance: sgraffito, gables, arcades.
- **E03** Baroque burgher houses and palaces.
- **E04** Classicism / Empire: early Karlín, Nové Město.
- **E05** Historicist tenements, 1860–1900: rich (Vinohrady) vs plain (Žižkov) variants.
- **E06** Art Nouveau: incl. the rebuilt Josefov (Pařížská) after the slum clearance.
- **E07** Cubism / Rondocubism: curated individually.
- **E08** Interwar functionalism; villas and garden suburbs.
- **E09** Village cores and family houses.
- **E10** Sorela / early post-war.
- **E11** Early panel, 1955–70.
- **E12** Mature panel estates, 1970–92.
- **E13** Socialist modernism and brutalism: mostly curated.
- **E14** Post-1990 and contemporary.
- **E15** Historic industrial.
- **T\*** Typologies that cut across eras: schools, hospitals, churches, garages, allotment huts, kiosks, metro entrances.

## Facts already verified during planning (2026-11-28)
- **Panel systems:**
  - Jižní Město is dominated by the Larsen-Nielsen and VVÚ-ETA systems. Source: estav.cz, "Konstrukční soustavy panelových domů…" (https://www.estav.cz/cz/5773.konstrukcni-soustavy-panelovych-domu-jejich-vyvoj-a-typy-pudorysy).
  - Bohnice estate: VVÚ-ETA, Larsen-Nielsen and T08B, built 1972–1980. Source: ARCHIP booklet (https://www.archip.eu/wp-content/uploads/2024/05/ARCHIP_MA2020_Shovikova-Yelyzaveta_BOOKLET.pdf).
  - VVÚ-ETA was derived from T08B; T08B has a 6 m span, and T06B/T07B/T08B have been in use since 1962 (estav.cz, same article).
- **RÚIAN** records completion date, floors, flats, construction type and heating type per building. The full attribute set is mandatory only for numbered buildings, and the completion date is mostly filled only for newer buildings. Sources: ČÚZK attribute list (https://cuzk.gov.cz/ruian/Poskytovani-udaju-ISUI-RUIAN-VDP/Ciselniky-ISUI/Atributy-stavebniho-objektu.aspx); OSM talk-cz 2017 (https://lists.openstreetmap.org/pipermail/talk-cz/2017-January/015658.html).
- **IPR historical orthophotos** (1938 centre only, 1945, 1953, 1966, 1975, 1988) are available via WMS (https://geoportalpraha.cz/en/data-and-services/articles-and-projects/ortofoto/ortofoto-cernobile). They are used as a "built by year" signal. Check the terms first.
- **The IPR photorealistic textured mesh** is not yet open data (OBJ release per map sheet is planned; parts available on request). Source: https://geoportalpraha.cz/en/data-and-services/articles-and-projects/3D-model/3D-mesh. Do not depend on it.

## Open research questions for M2b
1. Era shares per cadastral area (112). Which sources (IPR studies, NPÚ, the history of district development)?
2. Typical bay widths and storey heights per era. Verify against measured examples (RÚIAN floors vs IPR heights).
3. Facade colour palettes per era and district: what the historic paint research says, and what panel insulation colour schemes are typical.
4. A list of the panel systems used per estate (Paneláci.cz database? the Zadražilová publication?).
5. Notable buildings list (200–500) by district: modern, brutalist and contemporary insertions in historic areas.
6. Rooftop extensions (půdní vestavby): how to detect them from IPR LOD2 and orthophotos.
