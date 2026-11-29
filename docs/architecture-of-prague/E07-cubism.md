# E07 — Cubism / Rondocubism (c. 1911-1925)

Research batch R2, verified 2026-11-29. Cubist buildings are few and curated one by one. The numbers in `era_params.R2.yaml` are only fallbacks for neighbours that sources call cubist but that are not curated.

- Where: a handful of buildings in Staré Město (727024), Nové Město (727181), Vyšehrad (727300) and Žižkov (727415). Share of any KÚ is under 1%.
- How it changed existing districts: single new houses on the plots of older ones, e.g. the Black Madonna house replaced older Gothic and later houses on Celetná. Rondocubism (after 1918) used rounded forms instead of crystal prisms and appears on bank and commercial palaces.
- Massing: 4-5 floors, storey height 3.2-3.6 m, ground floor 4-5 m (estimate). Large department-store or office blocks are taller.
- Facade: plaster with prismatic faceting, angled window frames and pilasters. Colour data is not sourced (low confidence, pale grey/ochre/cream).
- Ground floor: shopfronts and portals (Black Madonna house had shops on the ground floor and a cafe above).
- Corners / special elements: faceted oriels and angular corners.
- Roof: mansard or high hipped roofs, few dormers, with faceted dormers on some buildings.
- Ornament level: 3-6. Rondocubism uses arches and bands instead.
- Renovation states seen today: restored, many in museum or office use.
- Style variants to model: `cubist` (prismatic, c. 1911-1914) and `rondocubist` (curved, 1918-1925).
- Real exceptions to model (curated): see the list. All of them should be notable_buildings records in another batch.
- Kit modules needed: window_surround, pilaster, oriel, cornice, attic_storey, portal, shopfront, arcade.
- How to recognise it in data: do not detect automatically. Match by OSM way or wikidata of the listed buildings.
- Reference photos: none verified.

## List inside the pilot KÚ (names and addresses from search summaries and an estav.cz article; check each before use)
| Building | Address (as found) | KÚ | Architect, year |
|---|---|---|---|
| Dům U Černé Matky Boží | Celetná 34, corner Ovocný trh | Staré Město | Gočár, 1911-1912 |
| Dům Diamant | Spálená 82/4 | Nové Město | Králíček, 1912-1913 (geometric Secession with cubist elements) |
| Palác Archa (Legiobanka) | Na Poříčí 24 | Nové Město | Gočár, 1920-1923, rondocubist |
| Palác Adria | Jungmannova 36/31 | Nové Město | Janák and Zasche, 1922-1926, rondocubist |
| Myšákův dům | Vodičkova 31 | Nové Město | one source says Čapek 1922, another "probably Gočár"; contested |
| Cubist lamp | Jungmannovo náměstí | Nové Město | Králíček; a street object, not a building |
| Hodek apartment house | Neklanova 98/30 | Vyšehrad | Chochol, 1913-1914 |
| Triple house (Belada, Hodek, Bayer) | Rašínovo nábřeží, below Vyšehrad | Vyšehrad | Chochol, 1913 |
| Kovařovicova vila | Libušina, below Vyšehrad (number not found) | Vyšehrad | Chochol, c. 1912-1913 |
| House at Neklanova 56/2 | Neklanova 56/2 | Vyšehrad | Belada, 1913 |
| Mrázek villa | Rašínovo nábřeží 50/26 | Vyšehrad | Králíček |
| Husitská houses | Husitská (numbers not found) | Žižkov | Kestřánek and Homoláč |
| Bethlehem Chapel (T01) | Prokopova 216/4 | Žižkov | Králíček, 1914, cubist interior |
Outside the pilot: Ďáblice cemetery gate.
Not found: OSM way ids (not looked up here), Wikidata ids, and a complete list. The Mapamátky map "Skrytá geometrie Prahy" lists about 200 sites.

## Sources
estav.cz "Kubismus v pražské architektuře"; prague.eu article on Prague's cubist architecture; e-architect cubist list; search summaries for the addresses. See YAML.
