# Visual benchmark

These viewpoints are the quality gate for the "Prague look" (ARCHITECTURE §7A.6). The screenshots come from `npm run bench:visual`, and the `visual-reviewer` agent scores them. You also compare them side by side with Mapy.cz 3D or your own photos. That comparison is viewing only: no imagery is copied into the repo.

**Gate:** an average of at least 4.0 and no viewpoint below 3. It must pass before M4, and again before scaling citywide.

## Viewpoints
Camera placement (M2): `web/tests/perf/viewpoints.json` places the camera relative to a named place, which is looked up in the packed search index (street or POI name), with a distance, heading and pitch. No coordinates are hard-coded. The pilot covers ids 1–8, 12–14, 20, 21 and 25 (plus `overview`); the others wait for the citywide scale-up (M9). Manual bookmarks: `?cam=x,y,z,heading,pitch&t=hh:mm&pause=1`.

| # | id | Place | Eras covered | cam |
|---|---|---|---|---|
| 1 | old-town-square | Staroměstské nám. | E01–E03, E06 | _TBD_ |
| 2 | nerudova | Nerudova, Malá Strana | E02–E03 | _TBD_ |
| 3 | parizska | Pařížská, Josefov | E06 (slum-clearance rebuild) | _TBD_ |
| 4 | wenceslas | Václavské nám. | E05, E06, E08, E13, E14 | _TBD_ |
| 5 | narodni | Národní třída | E05–E07, E13 (Nová scéna), E14 | _TBD_ |
| 6 | manesova | Mánesova, Vinohrady | E05 rich, E06 | _TBD_ |
| 7 | seifertova | Seifertova, Žižkov | E05 plain, exposed party walls, infill | _TBD_ |
| 8 | krizikova | Křižíkova, Karlín | E04–E05, E15 conversions, E14 | _TBD_ |
| 9 | vitezne | Vítězné nám., Dejvice | E08, E10 | _TBD_ |
| 10 | baba | Baba villa colony | E08 villas | _TBD_ |
| 11 | orechovka | Ořechovka | E08 garden suburb | _TBD_ |
| 12 | letna | Letná blocks | E08 (ceramic-tile clad), E05 | _TBD_ |
| 13 | holesovice-port7 | Holešovice riverside | E15, E14 | _TBD_ |
| 14 | andel | Anděl, Smíchov | E05, E14 (Zlatý Anděl) | _TBD_ |
| 15 | pankrac | Pankrác plain | E12, E13, E14 high-rise | _TBD_ |
| 16 | chodov-haje | Jižní Město | E12 (Larsen-Nielsen, VVÚ-ETA) | _TBD_ |
| 17 | stodulky | Jihozápadní Město | E12 late, E14 | _TBD_ |
| 18 | bohnice | Bohnice estate | E12 (VVÚ-ETA, L-N, T08B) | _TBD_ |
| 19 | barrandov | Barrandov | E08 terraces, E12 | _TBD_ |
| 20 | vysehrad-cubist | Under Vyšehrad | E07 cubist villas | _TBD_ |
| 21 | castle-panorama | Hradčany from Charles Bridge | landmarks, E03 roofscape | _TBD_ |
| 22 | village-core | an absorbed village core (e.g. Stodůlky or Kunratice) | E09 | _TBD_ |
| 23 | vrsovice | Vršovice | E05, E08 | _TBD_ |
| 24 | industrial-vysocany | Vysočany | E15, E14 | _TBD_ |
| 25 | night-old-town | Old Town at 22:00 | night lights | _TBD_ |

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
