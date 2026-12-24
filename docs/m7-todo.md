# M7 to-do list

Written 2026-12-24, on `ac50a42` (CI green, live). Coordinates are scene metres (x, z).
Status marks: `[ ]` open, `[x]` done, `[-]` missed or dropped, with the reason and the number behind it.

## A. The user's new points (first)

- [x] **A1. Church of Our Lady before Týn (108, -23): floating turrets.** On both spires the upper ring of small turrets
  hangs in the air around the spire. The lower ring on the tower corners is fine. They must grow out of the spire.
  **Done:** the ring stood at a fixed radius while the spire narrows; every turret now sits on the spire as it is at that height.
- [x] **A2. Stronger check for floating parts.** The landmark audit and the see-through test both passed A1. The check has to
  catch any part that does not touch the body it belongs to (turrets, pinnacles, finials, statues, balconies, clocks,
  cornices, props on roofs). Prove it: it must fail on the Týn Church as it is now. Then run it over every landmark, fix
  what it finds, and keep it in CI.
  **Done:** `web/tests/unit/landmark-floating.test.ts` judges every drawn part of all 90 landmarks. Old models: 11 loose parts
  (8 Týn, 2 Jan Hus Memorial, 1 Vítkov); now 0.
- [x] **A3. National Theatre (-548, 741): two facades clip through each other.** On the long front along the tram tracks, near the
  rear part, the composed stone front and the plain yellow city facade with its own windows both show. In the same
  place windows are cut into strips. Look for the same doubling on every landmark with a composed front, and add a check.
  **Done:** composed fronts stood on a simplified straight line while the real wall bows or steps out up to 2.4 m. 75 of 1002
  fronts had it; the models of 32 landmarks changed (list in `M7_REPORT.md`); 2 are left (St Nicholas Lesser Town 1.0 m at -1253,-65 and St Gall 1.5 m at 67,202).
  Check: `landmarks/through.py` and `test_data_landmarks.py`.
  Found on the way: three named fronts stood 8 to 10 m deep in the street: Archbishop's Palace (-1691, -261), Schwarzenberg
  (-1786, -187), Czernin (-2176, -73). They stand on the ground before them now (`landmarks/foot.py`). Two are still 4 m deep,
  St Nicholas Lesser Town's west front and the New Town Hall's west gable: raised, their backs showed over the wall.
- [x] **A4. Doubled and tripled traffic lights**, for example at (405.8, -861.5), "in many places". They were fixed once in
  the seventh M6b round and are back, so find out what brought them back.
  **Done:** one head was made for both ends of every piece of a crossing in the pedestrian net (commits 5a18c40, 94e1416, c26fd79).
  Heads 3140 → 2756, doubled 279 → 0.
- [x] **A5. Traffic light under the bridge and under water** at (410.6, -845.2), y 181. Find the root cause and fix every such case:
  each light stands on the surface of its own road level. Probably related to A4 (not checked).
  **Done:** tram and pedestrian heads were always laid on the ground, also for a street on a bridge. In water 5 → 0, off their
  own street by over 1.5 m → 0, in a house 0.
- [x] **A6. Automatic check for A4 and A5** over the whole area: no two heads for the same movement at one stop line, none
  below the road it serves, none in water or inside a building. Give the count before and after.
  **Done:** `web/tests/unit/sim/lights-pilot.test.ts`, whole area.
- [x] **A7. Very bumpy road at (-314.8, -721.8)**, by Čechův most. It got worse in the last rounds. Find which change did it. The slivers between
  the tram tracks and the rough ground round the tram ramp at (-366, -689) are next to it: solve them together.
  **Done:** every line had a height profile of its own; tracks and streets side by side differed by decimetres. All are settled
  together now (`pack/level_lines.py`). Bumpy places 1455 → 736 in the whole area, steps where lines meet 1306 → 26.
  Check: `test_data_ground.py`. Cost: 20 m more of wall gaps (4.0 % of wall length, limit 4.1 %).
  Side effect found by comparing pictures and fixed: with even streets, two walls under Hlávkův most were joined across a 45 m gap 3 m too low, a trench across the tracks at (1141, -1163). A wall joined under a deck now reaches the ground behind it (`step_core._gap_fill`), and a data check holds every wall at a deck end within 2.6 m of the deck. Left: ten such walls are 1.5 to 2.5 m low (most at (1377, -1240) and (-756, 2335)); no trench shows there.

## B. Still open from the earlier rounds

### Things one can see
- [-] B1. Vehicles fading out in view: 4 in 24 agent-minutes at 4x speed; target 0.
  **Not worked on:** still 4 in 24 agent-minutes at 4x speed.
- [-] B2. Tunnel mouths: 9 of 41 keep a small piece of ground at a corner (two walls share one 5 m grid cell).
  **Not worked on:** still 9 of 41.
- [-] B3. Footpaths with a visible jump over 1 m: 209 places.
  **Polish round, 2026-12-24:** 91 places left (counted as a data check does it, without the ground under the new short ramps).
  The worst are at tunnel mouths and along wall tops.
- [x] B4. Small teeth in the paving along the terrace wall at (942, 869), and on wall tops in general (test limit now 6.6 %).
  **Done:** the light on level ground no longer reckons with ground beyond a retaining wall, at every wall in the city. A faint stair edge in the
  colour of the asphalt is left.
- [x] B5. (with A3) National Theatre: the upper auditorium walls keep the old window grid (do it with A3). State Opera: the stage block is blank.
- [x] B6. The zebra at (-497.5, 1156.4) ends about 3 m short of the west pavement.
  **Done** (with A4): it ends about 0.7 m from the kerb.
- [-] B7. Covered service lane at the main station (937.8, 611) is level; the real one dips 2.5 m.
  **Missed:** no free source gives the height of the dip.
- [-] B8. St Peter at Poříčí and Hanavský Pavilion: upper parts still come from the IPR model.
  **Not worked on.**
- [x] B9. Leaf colours switch by month at midnight; they should change day by day, tree by tree (sketch in `docs/lighting.md`). Belongs to C1.
  **Done:** the day of the year goes to the tree and ground shaders; every tree turns on its own days.
- [-] B10. Deck ends off the road they meet: about 30 over 0.5 m, worst 1.8 m. Decks that block a line below: 20. (Round 1 figures, measure again.)
  **Missed:** measured again: 37 deck ends over 0.5 m (was about 30), worst 1.5 m (was 1.8), lines blocked under a deck 13 (was 20).

### Speed (Intel UHD 630, Medium, 1080p)
- [-] B11. Frame time 41.6 ms at Old Town Square and 44.4 ms at the Lesser Town bridge tower; 60 fps would be 16.7 ms. The new light
  costs 9 to 10 %. Win time back before the weather adds more, without touching the look or the shadows.
  **Missed:** 36 to 43 ms, as before (target 16.7). It is the number of corners the chip has to work through: 20 of 26 ms at Old Town Square, 28 of 32 ms at
  the bridge tower. House details outside the picture are skipped now (their triangles halved, 40 fewer draw calls), which pays for the weather's own work and the
  Christmas markets. On top come rain 1.8 ms, snow 2.3, fog 1.7, storm 1.2. What would help is fewer triangles in walls, which means a poorer look.
- [x] B12. Sim tick: 7.8 ms mean at the bridge tower, two of three runs over 8 ms. Repeat the 25-second test; rounds 2 to 4 did not.
  **Done:** 3.3 ms paused, 5.7 ms at 1x at the bridge tower over 25 s; 3.4 to 5.5 ms at the other five views (budget 8 ms).
- [x] B13. Measure the faster graphics card (RTX 2070) too, if a headless run can be made to use it. It has never been measured.
  **Done:** `npm run perf -- --gpu fast`. 13.3 ms at all six views, which is the 75 Hz limit of the display: at least 60 fps.

### Behaviour
- [-] B14. Parking in bus lanes, with tow truck; drink-driving at night (open since M5).
  **Half done:** at night 0.3 % of drivers have been drinking (estimate): they weave in their lane, crash more often and the police stop them, in the test
  all 23 within 295 s. **Missed:** bus lanes and the tow truck for them; the road network does not say where bus lanes are.
- [-] B15. Flood: fire engines pump; fixed flood walls drawn; people go to real shelters.
  **Missed:** the free data does not say which fixed flood lines are walls and which are earth banks; the only shelter lists are from 2002, incomplete
  and without places; pumping after a flood is not built.
- [x] B16. Railway signals (OSM `railway=signal`).
  **Done:** 322 of the 712 mapped signals (the others have no direction or type, or stand on bridges or in tunnels). The next main signal of a train
  turns green, and red behind it. The timetable moves the trains, not the signals.
- [x] B17. School groups and food couriers (planned people types; never built).
  **Done:** school classes (14 children, 2 adults, walking in pairs) on weekday mornings in term time, at most two in view; a tenth of the cyclists
  carry a delivery box without a name on it. Both numbers are estimates.

### Targets missed, not planned for M7 unless there is time
- [-] B18. Look score 2.89 of 5 (target 4), last measured before rounds 2 to 4. **Score it again at the end of M7.** What cost most then: ground floors, repeated
  window grids, grey modern boxes at Wenceslas Square and Národní, cubist villas and Zlatý Anděl, few chimneys.
  **Missed:** scored again: 2.86 (target 4), 12 of 19 views below 3, lowest Wenceslas Square 2.17, best Castle panorama 3.50. Costs most: ground floors,
  one window grid repeated, grey blocks at Wenceslas Square, Národní and Anděl.
- [-] B19. Building era 67.4 % (target 85 %): the limit of the free data, see `FIX_ROUND_REPORT.md`.
  **Not worked on.**
- [-] B20. Traffic volumes: 70.8 % overall, but about 55 % on streets left out of the tuning; lorries 18 %. Part of it needs the whole city (M9).
  **Not worked on.**
- [-] B21. Source files over 400 lines.
  **Not worked on.**

## C. M7 itself: weather, seasons, river, air, sound

Numbers as in the user's plan. ★ = asked for by the user.

- [x] **C1 (M7.1) Weather:** rain, snow, fog, heat, wind, storms; wet roads, puddles, snow on roofs, trees and ground, all fading in and out.
  Builds on the new light (`docs/lighting.md`) and the existing snow-cover switch. Seasonal defaults, and a control to choose the weather.
  Done, live 9dccae4; near trees also bend and rock in the wind, still with "Reduce motion", no measurable cost. Cost on the Intel UHD 630: rain +1.8 ms, snow +2.3, fog +1.7, storm +1.2.
- [x] **C2 (M7.2) Reactions:** umbrellas, fewer tourists, more people on public transport, slower traffic and longer gaps, more crashes on wet and
  icy roads (the `surface` flag from M5 is ready), snowploughs and gritters driven by the weather instead of the calendar, heat → river banks, pools and shade.
  Done, live. Storm: people 1452 → 1002, stops 1 → 16 %; snow: cars 29.1 → 22.1 km/h; heat: people in parks 0.2 → 11 %. **Miss:** in heat people go to parks only, not to the river banks and pools; misting stations are not drawn.
- [x] **C3 (M7.3) ★ Christmas:** street decorations and lights, markets on Old Town Square (with the big tree), Wenceslas Square, náměstí Míru and
  náměstí Republiky, carp sellers before Christmas Eve, New Year's Eve crowds. Also Easter markets.
  Done, live. 138 garlands, 77 lit trees; stalls 26 of 30 on náměstí Míru, 39 of 40 on Jiřího z Poděbrad.
- [x] **C4 (M7.4) ★ Festivals:** beer and food festivals at Náplavka and in parks (Letná, Riegrovy sady, Stromovka where inside the area), the Saturday
  farmers' market, and the other yearly events of the plan. Dates sourced in `events_calendar.yaml`.
  Done, live. **Miss:** ten events without a fixed place or with a route are left out (Pride and majáles parades, Signal, Navalis, United Islands, Tylovo, Žižkov masopust, Mikuláš, Three Kings, lamplighter).
- [x] **C5 (M7.5) Air and noise:** a coarse grid from traffic, heating type and weather (★ worse in winter), each with a map lens, checked against
  published measurements where they are free.
  Done. Air within a factor 1.2 of all five ČHMÚ stations; noise at the main roads within the band of the noise map. **Miss:** two parks 2 to 6 dB too quiet (Vojanovy sady 49, Riegrovy sady 53, map 55 to 60).
- [x] **C6 (M7.6) Boats:** tourist boats, steamers, pedal boats, rowers, barges, moored boats; locks as timed stops. None in a flood.
  Done. About 0.7 ms a frame together with the birds and the lenses.
- [x] **C7 (M7.7) ★ Birds** in the sky, on the river and on squares.
  Done.
- [x] **C8 (M7.8) Airports:** Ruzyně, Kbely, Letňany and Točná lie outside the pilot area, so now: aircraft on real approach paths where they can be seen from
  the area, and hospital helipads with the air ambulance. The airport grounds come with M9.
  Done. Planes pass 7.3 km north or 5.7 km south-west of Old Town Square, as in reality, so they are small. The air ambulance lands at
  Zítkovy sady (`-460, 1700`), about every third day (estimate) or when asked for. **Miss:** police flights (no source); the other helipads lie outside.
- [x] **C9 (M7.9) ★ Sound only where its source is:** trams, bells of the real churches, the Astronomical Clock, river, birds by season, traffic, crowds,
  sirens, works, weather; also the buskers, silent until now. Volume control, mute, subtitles.
  Done. All sounds are synthesised, none recorded. **Miss:** the daily noon and evening bells and most strike notes are estimates; nobody has listened to the sounds yet.
- [x] **C10 (M7.10) ★ "Příští zastávka …"** when following a bus or tram, from the timetable's stop names, spoken by a free voice. No recordings of DPP.
  Done: "Get on the nearest tram or bus". **Miss:** without a Czech voice in the browser the stops are only written.

**Finish test (ARCHITECTURE §11):** weather and season switches change the measured behaviour of people and traffic; no sound
plays where its source is not.
