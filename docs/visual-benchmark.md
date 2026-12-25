# Visual benchmark

These viewpoints are the quality gate for the "Prague look" (ARCHITECTURE §7A.6). The screenshots come from `npm run bench:visual`, and the `visual-reviewer` agent scores them. You also compare them side by side with Mapy.cz 3D or your own photos. That comparison is viewing only: no imagery is copied into the repo.

**Gate:** an average of at least 4.0 and no viewpoint below 3. It must pass before M4, and again before scaling citywide.

## Viewpoints
Camera placement (M2): `web/tests/perf/viewpoints.json` places the camera relative to a named place, which is looked up in the packed search index (street or POI name), with a distance, heading and pitch. Where no place name fits, `at: [x, z]` gives scene coordinates (the Vyšehrad cubist houses, located with the era lens); `season` picks the season. The pilot covers ids 1–8, 12–14, 20, 21 and 25 (plus `overview`); the others wait for the citywide scale-up (M9). Manual bookmarks: `?cam=x,y,z,heading,pitch&t=hh:mm&pause=1`.

| # | id | Place | Eras covered | cam |
|---|---|---|---|---|
| 1 | old-town-square | Staroměstské nám. | E01–E03, E06 | Staroměstské náměstí · 380 m · hdg 40° · pitch 30° · 14:00 |
| 2 | nerudova | Nerudova, Malá Strana | E02–E03 | Nerudova · 320 m · hdg 290° · pitch 28° · 14:00 |
| 3 | parizska | Pařížská, Josefov | E06 (slum-clearance rebuild) | Pařížská · 320 m · hdg 340° · pitch 28° · 14:00 |
| 4 | wenceslas | Václavské nám. | E05, E06, E08, E13, E14 | Václavské náměstí · 450 m · hdg 135° · pitch 28° · 14:00 |
| 5 | narodni | Národní třída | E05–E07, E13 (Nová scéna), E14 | Národní · 380 m · hdg 270° · pitch 26° · 14:00 |
| 6 | manesova | Mánesova, Vinohrady | E05 rich, E06 | Mánesova · 380 m · hdg 100° · pitch 28° · 14:00 |
| 7 | seifertova | Seifertova, Žižkov | E05 plain, exposed party walls, infill | Seifertova · 380 m · hdg 80° · pitch 28° · 14:00 |
| 8 | krizikova | Křižíkova, Karlín | E04–E05, E15 conversions, E14 | Křižíkova · 400 m · hdg 80° · pitch 28° · 14:00 |
| 9 | vitezne | Vítězné nám., Dejvice | E08, E10 | _TBD_ |
| 10 | baba | Baba villa colony | E08 villas | _TBD_ |
| 11 | orechovka | Ořechovka | E08 garden suburb | _TBD_ |
| 12 | letna | Letná blocks | E08 (ceramic-tile clad), E05 | Letenské náměstí · 400 m · hdg 20° · pitch 28° · 14:00 |
| 13 | holesovice-port7 | Holešovice riverside | E15, E14 | _TBD_ |
| 14 | andel | Anděl, Smíchov | E05, E14 (Zlatý Anděl) | Anděl (tram/metro stop) · 400 m · hdg 320° · pitch 28° · 14:00 |
| 15 | pankrac | Pankrác plain | E12, E13, E14 high-rise | _TBD_ |
| 16 | chodov-haje | Jižní Město | E12 (Larsen-Nielsen, VVÚ-ETA) | _TBD_ |
| 17 | stodulky | Jihozápadní Město | E12 late, E14 | _TBD_ |
| 18 | bohnice | Bohnice estate | E12 (VVÚ-ETA, L-N, T08B) | _TBD_ |
| 19 | barrandov | Barrandov | E08 terraces, E12 | _TBD_ |
| 20 | vysehrad-cubist | Under Vyšehrad | E07 cubist villas | at (−150, 2330) · 360 m · hdg 180° · pitch 30° · 14:00 (Kovařovic villa, triple house, Neklanova 30) |
| 21 | castle-panorama | Hradčany from Charles Bridge | landmarks, E03 roofscape | Karlův most · 1100 m · hdg 290° · pitch 12° · 15:00 |
| 22 | village-core | an absorbed village core (e.g. Stodůlky or Kunratice) | E09 | _TBD_ |
| 23 | vrsovice | Vršovice | E05, E08 | _TBD_ |
| 24 | industrial-vysocany | Vysočany | E15, E14 | _TBD_ |
| 25 | night-old-town | Old Town at 22:00 | night lights | Staroměstské náměstí · 450 m · hdg 40° · pitch 30° · 22:00 |
| 1n | old-town-square-near | near shot | 3D kits, cubist relief | Staroměstské náměstí · 90 m · hdg 70° · pitch 12° · 14:00 |
| 3n | parizska-near | near shot | 3D kits, cubist relief | Pařížská · 70 m · hdg 165° · pitch 12° · 14:00 |
| 6n | manesova-near | near shot | 3D kits, cubist relief | Mánesova · 80 m · hdg 100° · pitch 14° · 14:00 |
| 20n | vysehrad-cubist-near | near shot | 3D kits, cubist relief | at (51, 2270) · 70 m · hdg 225° · pitch 14° · 14:00 (cubist corner house, Neklanova) |
| s1 | karlovo-autumn | Karlovo náměstí | seasons: autumn trees | Karlovo náměstí · 260 m · hdg 160° · pitch 30° · 14:00 · autumn |
| s2 | karlovo-winter | Karlovo náměstí | seasons: bare trees, January sun | Karlovo náměstí · 260 m · hdg 160° · pitch 30° · 12:00 · winter |

## Rubric (each 1–5)
- **Massing:** heights, block structure, courtyards, skyline match reality.
- **Era:** the dominant style is correct for the place, including real exceptions (infill, modern insertions).
- **Colour:** plausible wall, trim and roof colours. Variation matches the place (wide in historic streets, narrow in panel estates).
- **Roofs:** shapes, dormers and materials (tile, sheet metal, copper, flat).
- **Ground floor:** shops, portals and arcades where they exist; blank where they don't.
- **Details:** signature features of the era (cornices, oriels, ribbon windows, loggias, panel joints).

**Automatic penalties:** identical adjacent facades in historic streets; windows on party walls; a wrong-era signature feature.

## Score history
| date | build | avg | lowest (id: score) | notes |
|---|---|---|---|---|
| 2026-11-29 | M2b part 2 (LOD1 shader facades, Medium, UHD 630) | 3.05 | vysehrad-cubist: 2.3 | Window grids, party walls and night lights work. Weak: uniform terracotta roofs, ground floors like upper floors, no cornices/dormers, flat grey modern blocks, cubist villas not identified. After scoring: roof weathering, ground-floor band and bolder cornice added (not re-scored). |
| 2026-11-30 | M2b part 3 round 2 (LOD0 kits, low-sun lighting, IPR trees) | 3.1 | vysehrad-cubist: 2.4 | Trees and parks good; dormers and cornices read. Weak: uniform roofs, dormers identical white dots, ground floors faint, Anděl camera misplaced (fixed after). |
| 2026-11-30 | M2b part 3 round 3 (roof age spread, roof-clad dormers, stone ground-floor base, cubist facets at distance, near shots) | 3.13 | andel: 2.8, vysehrad-cubist: 2.8 | First near shots that look like Prague (Mánesova 3.5, Pařížská 3.3). Black fascia slabs, oversized street trees. |
| 2026-11-30 | M2b part 3 round 4 (trim fascias, grey metal, narrower crowns, smaller street trees) | 3.06 | vysehrad-cubist(-near): 2.5 | Stricter reviewer; roughly flat. **Gate (4.0) not reached after 4 rounds.** Remaining: cubist villas not recognisable, some near-black kit pieces (canopies, fixed after scoring, not re-scored), roof and facade repetition, ground-floor portals and shop rhythm, flat grey modern blocks. |
| 2026-11-30 | M2b round 5, final (windows on stepped volumes and vertical roof faces, storeys from body height, floor bands at oblique angles, kits dissolve in and reach 500 m, cubist pyramid panels, portal arches, shop piers, stronger sun, seasons; cubist cameras re-aimed) | 3.03 | vysehrad-cubist: 2.3, andel: 2.7 | Flat against round 4. Seasons, windows on big blocks and near shots read well. Still weak: one roof colour everywhere, facade and dormer repetition, ground floors, oversized icosphere trees, near-black glass towers, cubist villas not recognisable from 360 m. **M2b closes with the gate not met (3.0 vs 4.0).** |
| 2026-11-30 | M2b round 6, polish (roof colour spread, churches as halls, steep faces as walls, tinted curtain glass, shop sign bands, shed dormers, shallower cubist facets, narrower irregular trees kept out of buildings and drawn to 2.5 km, softer autumn, varied spring) | 2.95 | vysehrad-cubist: 2.4, vysehrad-cubist-near: 2.5, andel: 2.6 | Flat (within reviewer noise of 3.03). Better: roof variety, trees, churches, near shots (Pařížská and Mánesova 3.3). Still weakest: ground floors (about 2 everywhere), cubist houses not recognisable, facade repetition, grey modern slabs, flat navy glass up close. Screenshots now go to `web/bench-shots/`. |
| 2026-12-01 | M2b rounds 7–8 (ground floors, LOD cross-fades, shadow cascades; 80 landmark models, bridge parapets, graded terrain and quay walls, aligned ground layer, grass detail, seasonal ground, conifers, vineyards) | 3.13 | vysehrad-cubist: 2.5, vysehrad-cubist-near: 2.8 | Same 19 ids. +0.2, partly reviewer noise. Best: Karlovo náměstí 3.6, castle panorama 3.5, Old Town Square 3.4; landmark shots (not counted) 3.5–3.6. Weak: near trees with shard-like gaps, ground floors still dark slots, cubist villas, facade repetition and grey modern blocks, dark low winter sun and no street lights at night. **Gate (4.0) not met.** |
| 2026-12-22 | Fix round, before Part 7 (era and roof colours of Part 3 in) | 2.78 | n/a | Same 19 ids. Navy asphalt and black shade, one flat roof red, ground floors faint, dark night. |
| 2026-12-23 | Fix round, Part 7 step 1 (own tone curve without the dark toe, exposure for a low sun, street light at night, winter trees) | 2.76 | n/a | Flat on the absolute scale. |
| 2026-12-23 | Fix round, Part 7 step 2 (tile rows and patches on roofs, lit displays, awnings, window frames, pediments, colour) | 2.89 | vysehrad-cubist: 2.3 | **Target 4.0 not met**; 9 of 19 below 3, best castle-panorama 3.5. The absolute scale drifts between reviews, so the versions were also compared blind in pairs with the order shuffled: the new one was better in 19 of 19 views (2.42 before, 3.12 after). Still costing most: ground floors, repeated window grids, grey modern boxes at Wenceslas Square and Národní, cubist villas and Zlatý Anděl not recognisable, few chimneys. |
| 2026-12-24 | M7 (weather, boats, birds, fairs, signals) | 2.86 | wenceslas: 2.17 | **Target 4.0 not met**; 12 of 19 below 3, best castle-panorama 3.5. Flat: M7 did not work on facades. Costs most: ground floors not readable from 300 m, one window grid everywhere, grey blocks at Wenceslas Square, Národní and Anděl, cubist houses and Zlatý Anděl not recognisable. |
| 2026-12-25 | M8 (building sites, residents, happiness) | 2.83 | wenceslas: 2.08 | **Target 4.0 not met**; 13 of 19 below 3, best castle-panorama 3.5. Flat: no work on facades. Costs most: ground floors not readable from 300 m, one window grid everywhere, flat December light. Building sites look bare from above. |
