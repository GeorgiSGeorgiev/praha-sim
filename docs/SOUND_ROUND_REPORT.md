# Sound round: report

Written 2026-12-27, on the branch `claude/sound-round-9328df`. Nothing is pushed: it waits until M9 round 1 is live.

**Nobody has judged these sounds by ear yet.** Claude cannot hear. Everything below was measured, not listened to. Please open
`inbox/sounds-listen/index.html` in the main project folder: every sound before and now, 14 typical places, and a field for your notes.
**And it has not run inside the full city yet:** fetching the city data into this working copy was refused, so the places were rendered with small
made-up scenes through the game's real sound code. The first run in the real city comes after the merge, on the build server and the live site.

## What is new
- **The mix.** Six groups with a level of their own, distance that dulls, a little echo between houses, wide beds that never repeat audibly, a limiter
  at the end. From high above the single cars fade and a soft hum of the city stays, with bells and sirens. Loud events press the rest down by at most 4 dB.
- **Two sliders** beside the volume, one for nature, weather and people, one for traffic, and a switch for the murmur of people.
- **Traffic.** Three kinds of cars with small differences, hissing tyres on wet roads, a tram motor whose tone climbs with the speed, doors at stops, bus
  brakes, the inside of a tram while you ride along, building sites, a hum from the real traffic round you.
- **Sirens** by service, in five patterns measured on recordings. They sound only while the simulation has the blue lights on. Before, fire engines and
  ambulances howled on the way home too, and police cars had no siren. The tone rises as they come and falls as they go.
- **Bells.** Real recordings of St Adalbert, the Sacred Heart church in Vinohrady and the Loreto. Better computed bells elsewhere. The Astronomical Clock now
  runs in order: Death's bell, the cock, then the hours, 1 to 24. The monthly siren test sounds like a siren.
- **Nature.** Blackbirds, tits, sparrows, a nightingale only on Petřín, a great reed warbler only in Stromovka, crickets on warm nights, leaves in autumn,
  strong wind, four kinds of thunder, steps in the snow. Each has its months, hours and places.

## Recorded or computed
| Recorded (67 files) | Computed by the program |
|---|---|
| rain, river, weir, wind, storm, leaves, thunder | tram, train and motor, wheels in curves, doors, bus brakes |
| all birds except pigeons cooing and jackdaws; crickets; pigeons taking off | cars, buses, lorries, road works, building site |
| tram bells, inside of the tram, street sweeper, helicopter | all sirens of the services |
| hum of the city, murmur at markets, in crowds and in the beer garden | most church bells, the Astronomical Clock, the Vyšehrad tunes |
| bells of St Adalbert, the Sacred Heart and the Loreto; siren test; steps in snow | boats, aircraft, fire, buskers and stage music (our own tunes) |

- **Size: 5.3 MB of the 6 MB allowed.** Each file loads when it is first needed, nothing before the first click.
- If a file does not load, or an older browser cannot play it, the computed sound takes its place where there is one. This was tested.
- **No words can be made out, by measurement:** the murmurs are six to ten passages laid over each other. The usual sign of speech (loudness that swings
  with the syllables) is down to 0.10 to 0.12, from up to 0.38 in the originals. Please check this one by ear, and the bells too: they were recorded in the street, where a faint voice can never be ruled out.

## Credits
All 33 sources are named with author, licence and page in `ATTRIBUTION.md`: 16 Public Domain Mark, 7 CC0, 9 Pixabay licence, 1 CC BY 3.0 (the helicopter by
Miloš Vojtěchovský). The Pixabay sounds are only used cut, filtered and mixed, never as the original file.
- **Read by the main session, not again by this one:** the licences of the recordings from sonicity.cz.
- **Made with AI, says its own page:** the steps in the snow (`walking-on-snow`). Tell us if you do not want it.
- **Only measured, no part of them used:** `tram-bell` and the four YouTube files (police, fire engines, Astronomical Clock, U Fleků).
- **Not used, because no page was found:** `cricket_sounds`. If you know where it comes from, please tell us.

## Measured: before and now
Loudness is weighted as the ear hears it, at the usual volume. "Off a recording" is the average difference in eight bands of tones: smaller is closer.
Only the four rows marked * are a fair test. In the other rows the clip in the game comes from that same recording, so being close is no surprise.

| Place | Loudness before → now | Off a recording before → now |
|---|---|---|
| Old Town Square at noon * | -33.0 → -35.5 dB | 4.1 → 2.6 dB |
| Tram stops and leaves * | -46.5 → -40.1 dB | 6.7 → 1.1 dB |
| Summer storm * | -30.6 → -30.9 dB | 5.6 → 4.1 dB |
| Rainy night * | -35.3 → -35.0 dB | 2.9 → 2.8 dB |
| Main road | -33.3 → -31.9 dB | 0.9 → 0.7 dB |
| Weir | -36.9 → -36.9 dB | 3.2 → 0.5 dB |
| Charles Bridge at dawn | -49.2 → -45.1 dB | 3.3 → 2.5 dB |
| Winter market | -39.7 → -41.9 dB | 3.4 → 2.6 dB |
| August night in a park | -58.1 → -51.7 dB | 4.6 → 2.1 dB |
| May morning in Stromovka | silent → -45.1 dB | none → 4.6 dB |
| 500 m above the city | -49.9 → -44.3 dB | no recording |
| Fire engine and police | -25.7 → -21.4 dB | no recording |
| Riding along with a tram | -44.2 → -37.3 dB | no recording |

- **Nothing clips:** at full volume the loudest of the three loudest places reaches 0.78 of the limit.
- **No jumps:** on a flight from the street to 700 m and back the level never moves by more than 1.4 dB in a tenth of a second.
- **Weak spots:** the rainy night hardly came closer, and the storm is still 4 dB off: our wind has too little depth.

## Checks that now run by themselves
- Unit tests: licence, credit, group and subtitle of every file; budget; loops close; at most 24 loops at once; no jumps on a flight or a change of weather; every
  sound has a source; sirens with blue lights only; doors at stops only; birds by month, hour and place; murmur soft and silent when switched off.
- `pipeline/sounds/check.py`: seams, loudness, peaks and speech in the clips. `web/tests/e2e/tools/sounds.mjs` with `pipeline/sounds/places.py`: the table above.

## Decisions
- **No ticking traffic lights for blind people.** The guideline of the city's road administration (TSK) says they are silent by default and switched on by a blind person's
  remote for some minutes. Nobody in the simulation carries one.
- **Sirens are not softer at night:** no source says they are.
- **The ambulance's patterns, the hours of the building sites (Monday to Friday, 7 to 18) and the daily noon at the Sacred Heart are estimates.**

## Not solved
- [ ] Judged by ear by nobody. This comes first.
- [ ] Not run in the full city; the cost per look (limit: 1 ms) is not measured, because M9 was measuring speed on the same computer.
- [ ] No sound in metro stations and no warning tone of tram doors: there is no view inside a station, and the moment the doors close is not known.
- [ ] No hail: the weather has none.
- [ ] Not improved: aircraft, boats, steamer and its horn, jackdaws, pigeons cooing, buskers' and stage music. No free recording was at hand, or it was music.
- [ ] The Loreto and Vyšehrad play tunes of our own, not the real ones.
- [ ] Beside high houses, a bell behind them is not duller than one in the open.
