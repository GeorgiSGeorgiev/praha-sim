# E01 — Romanesque / Gothic (c. 1100–1500 in Prague; facade era = visible medieval fabric)
_Researched 2026-11-29 (batch R1). Numbers are typical ranges, `estimate: true`, mostly `confidence: low` (see era_params.R1.yaml)._

- Where: Staré Město (around Old Town Square, Karlova, Rytířská, Havelská), Josefov and Malá Strana, with isolated
  houses in Nové Město. Share of buildings whose **visible facade** is Gothic: very small, perhaps 1–3 % in
  Staré Město (estimate, no count found). Prague Monument Reservation has about 1,322 protected houses in total (praha1.cz).
- How it changed existing districts: the structure is far more common than the facade. Many Staré Město houses keep
  Romanesque or Gothic cellars and ground floors, but were refaced in Renaissance, Baroque or Classicist style
  (a 1977 Staletá Praha study notes Gothic-Renaissance plans under Baroque fronts). So **structure era != facade era**:
  RÚIAN or OSM dates give the structure, not the look. Default for a medieval core is the later facade era (E03 most
  often, then E04, E05); only rows with visible Gothic fabric get E01.
- Raised street level: the Old Town ground was raised in the 13th century against flooding. Old ground floors became
  cellars, and the Gothic house was built over vaults. Estimates of the raise vary (tour sources say about 2–3 m; low
  confidence, not modelled as geometry).
- Massing: 2–4 floors, storey 3.0–3.8 m, ground 3.5–4.8 m, steep gabled roofs. Deep narrow plots: in the early 14th
  century the Old Town masonry houses stood on plots 6–10 m wide (Kašička 1993), i.e. about 2–4 window bays. Types:
  through-passage (průjezd), hall (síň) and tower houses (Rytířská 400–403).
- Facade: plastered rubble or brick; stone portals, lancet or pointed-arch openings, window w 0.6–1.0 m, h 0.9–1.6 m,
  bay 2.2–3.6 m. Colours today: whitewashed or pale plaster, stone grey, warm ochre.
- Ground floor: pointed or round arcades (Old Town Square, Havelská, Malá Strana), stone portals, small shop openings.
- Corners / specials: few; stepped or plain gable to the street, corbelled oriels rare, house signs on the front.
- Roof: steep gabled, 45–60 degrees, clay tile (bobrovka, plain beaver-tail tile) in red-brown, few dormers.
- Ornament: 1–4 on the 0–7 scale. Rich = arcaded patrician houses on the square, plain = side-street houses.
- Renovation states today: restored and recoloured; most hide their Gothic fabric inside.
- Style variants (keys): `visible` (readable Gothic facade, arcade, portal), `tower` (tower house / stone block).
- Real exceptions to model (curated): Dům U Kamenného zvonu (Gothic front exposed after Baroque layer removed),
  Old Town Hall block, Gothic brick houses Karlova 150/151/153.
- Kit modules: arcade, portal, string_course, house_sign, chimney, shutter.
- Recognise it in data: footprint narrow (6–10 m) and deep, RÚIAN date bin up to 1919 (the bin hides the real age),
  steep roof in IPR LOD2, location in the core of Staré Město. A verified label is needed before E01 is applied.
- Reference photos: not selected (Commons file pages not checked; no download).
- Sources: staletapraha.cz 1977/01/17; digilib.phil.muni.cz 140056 (Kašička); staletapraha.cz 2022/02/06 (Kovář, Musílek);
  portal.cvut.cz HP2007-22 (Rykl); prague.eu Kamenný zvon; denik.cz "neznámé sklepení"; expats.cz Old Town Hall (weak);
  praha1.cz PPR; UNESCO whc.unesco.org/en/list/616.
