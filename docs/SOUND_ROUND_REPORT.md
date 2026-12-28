# Sound round: report

Written 2026-12-27 and 2026-12-28. Merged with M9 round 1 and run in the full city on 2026-12-28.

**The user has listened to the first round: 56 of 78 sounds and places were good.** What was not is redone below ("After the user's notes").
**Of the 29 redone ones the user found 27 good as they are.** The other two are the aircraft (redone once more, below) and the Easter music (now 3 dB softer).
**The third aircraft is good too** (user, 2026-12-28). The listening pages stay in `inbox/sounds-listen/` in the main project folder.

## In the full city (2026-12-28)
Run with the data of the live site, at eye level, in nine places by day, at night, in rain and at Christmas. No errors. It showed what the small made-up scenes could not:
- **Street traffic had been nearly silent in the game, long before this round.** What stands on a street gives its height over that street (0); the sound took it for the height
  above the sea, some 190 m under the listener. A tram 3 m away reached the ear at 0.02 instead of 0.3. Now right for trams, cars, buses, sirens, buskers and steps; a test checks it.
- **Murmur of people:** came from one point in the middle of them, four times too soft on a wide square. Now each person counts by their distance, from 8 people on.
- **Tram bells and air brakes** came one after another at busy places once they could be heard. Now at most one bell in 20 s and one hiss in 9 s.
- **Cost of a look** (ten a second; limit 1 ms) is **missed in busy places**: half of the looks take under 0.6 to 1.9 ms by place, 2.4 ms at a busy tram stop on the live site.
  Measured without a window, on the slow graphics chip.

## After the user's notes (2026-12-27, second round)
| Note | What was wrong, by measurement | Now |
|---|---|---|
| Sirens not real | overtones nearly as loud as the tone (a real siren: 20 to 35 dB softer); 4.3 swings a second instead of 2.7 | curves, speed and overtones as measured; the police use seconds 2 to 7 of the file |
| Tram motors like a barrier alarm | one tone with a fixed wobble | four motors a little apart, gears below; about 100 Hz for each m/s, as the T3 in the door video; loud while pulling or braking |
| Tram too noisy | too much between 600 and 3000 Hz | a dark roll, 40 % softer |
| Wet road like a broken radio | hiss up to 5 kHz | the car itself with a soft spray up to 2 kHz |
| Road works like a laser | 13 clicks a second with a 180 Hz tone | 17 blows a second, each a crack, grit and a thump; an engine between them |
| Beeps on the building site | knocks made of pure tones | nails, shovel, timber, engine; a test now finds beeps in noises |
| Church bells | 11 textbook tones | common bells: recorded strokes of St Adalbert and the Loreto at each bell's pitch; heavy bells: 25 tones, 22 of them measured at St Adalbert |
| Cock | computed | the cock of `hens.mp3` (public domain) |
| Charles Bridge | trees counted fully up to 90 m; a stream's gurgle | distant trees hardly count; a wide, far rush from bridges and quays, the gurgle only at the bank; twice the murmur |
| Christmas market music sad | our own tune in slow minor chords | "Jingle Bells" (1857, free of rights) in our own setting, softer; more crowd. Easter got a brighter tune |
| Jackdaw, steamer, aircraft, fire | guessed | rebuilt after the measured recordings; an aircraft's pitch falls as it passes |
| Doors | the sound came only after 1.2 s of standing, and most trams stand for less | doors are heard at every stop; before a timetabled departure the warning tone of the T3, the 15T or the suburban train |

- **Your new files that are only measured, not used:** the jackdaws, road works, door and siren videos (YouTube shows no free licence that could be read), and `Airplane Sound
  Effect`, `Burning Fire`, `parnikpistaly` and `prague_center_crowd` (no page known). With a page that shows a free licence, the real recordings can go in.
- The fire engine's note named the Charles Bridge file, which has no siren; it was compared with `Prague Fire Department 6 vehicle turnout` instead.
- **Metro doors are not in:** there is no view inside a station, and nothing sounds without its place.
- The real announcements in the door video are not used in any way.

## The aircraft (third round)
- **Note:** "It sounds like a steam engine, not like a jet." True: its loudness swung two to three times a second, which is how a steam engine puffs. The recording has no such beat.
- **Now two sounds that pass into each other:** ahead of the aircraft its fan sings (28 blades by 106 turns a second, measured), behind it the jets roar, dark and even. The
  pitch falls by about 1.5 times as it flies by. A test now fails if the loudness beats.
- `Airplane Sound Effect.mp3` itself is still only measured: the user asked to take it as the source, but no page with a free licence is known. With one, the recording can go in.

## What is new
- **The mix.** Six groups with a level of their own, distance that dulls, a little echo between houses, wide beds that never repeat audibly, a limiter
  at the end. From high above the single cars fade and a soft hum of the city stays, with bells and sirens. Loud events press the rest down by at most 4 dB.
- **Two sliders** beside the volume, one for nature, weather and people, one for traffic, and a switch for the murmur of people.
- **Traffic.** Three kinds of cars with small differences, hissing tyres on wet roads, a tram motor whose tone climbs with the speed, doors at stops with their warning, bus
  brakes, the inside of a tram while you ride along, building sites, a hum from the real traffic round you.
- **Sirens** by service, in five patterns measured on recordings. They sound only while the simulation has the blue lights on. Before, fire engines and
  ambulances howled on the way home too, and police cars had no siren. The tone rises as they come and falls as they go.
- **Bells.** Real recordings of St Adalbert, the Sacred Heart church in Vinohrady and the Loreto. Better computed bells elsewhere. The Astronomical Clock now
  runs in order: Death's bell, the cock, then the hours, 1 to 24. The monthly siren test sounds like a siren.
- **Nature.** Blackbirds, tits, sparrows, a nightingale only on Petřín, a great reed warbler only in Stromovka, crickets on warm nights, leaves in autumn,
  strong wind, four kinds of thunder, steps in the snow. Each has its months, hours and places.

## Recorded or computed
| Recorded (70 files) | Computed by the program |
|---|---|
| rain, river, weir, wind, storm, leaves, thunder | tram, train and motor, wheels in curves, doors, bus brakes |
| all birds except pigeons cooing and jackdaws; crickets; pigeons taking off | cars, buses, lorries, road works, building site |
| tram bells, inside of the tram, street sweeper, helicopter | all sirens of the services |
| hum of the city, murmur at markets, in crowds and in the beer garden | heavy bells, the bells of the Astronomical Clock, the Vyšehrad tunes |
| bells of St Adalbert, the Sacred Heart and the Loreto, and from their strokes most church bells; the cock; siren test; steps in snow | boats, aircraft, fire, buskers and stage music (our own tunes) |

- **Size: 5.5 MB of the 6 MB allowed.** Each file loads when it is first needed, nothing before the first click.
- If a file does not load, or an older browser cannot play it, the computed sound takes its place where there is one. This was tested.
- **No words can be made out, by measurement:** the murmurs are six to ten passages laid over each other. The usual sign of speech (loudness that swings
  with the syllables) is down to 0.10 to 0.12, from up to 0.38 in the originals. Please check this one by ear, and the bells too: they were recorded in the street, where a faint voice can never be ruled out.

## Credits
All 34 sources are named with author, licence and page in `ATTRIBUTION.md`: 17 Public Domain Mark, 7 CC0, 9 Pixabay licence, 1 CC BY 3.0 (the helicopter by
Miloš Vojtěchovský). The Pixabay sounds are only used cut, filtered and mixed, never as the original file.
- **Read by the main session, not again by this one:** the licences of the recordings from sonicity.cz.
- **Made with AI, says its own page:** the steps in the snow (`walking-on-snow`). Tell us if you do not want it.
- **Only measured, no part of them used:** the new files named above, `tram-bell` and the four YouTube files (police, fire engines, Astronomical Clock, U Fleků).
- **Not used, because no page was found:** `cricket_sounds`. If you know where it comes from, please tell us.

## Measured: before and now (first round)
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

### The places redone in the second round
| Place | Loudness first → second round | Off a recording first → second |
|---|---|---|
| Charles Bridge, crowded (new place) | none → -41.3 dB | none → 4.0 dB |
| Charles Bridge at dawn | -45.1 → -48.9 dB | not compared |
| Christmas market | -41.9 → -39.7 dB | 2.6 → 1.7 dB |
| Tram stops and leaves | -40.1 → -40.8 dB | 1.1 → 2.1 dB |
| Fire engine and police | -21.4 → -24.8 dB | no recording |
| Road works in a street (new place) | none → -41.4 dB | no recording |

- **The tram stop moved away from its recording on purpose:** that recording holds much street noise, which the user did not want.
- **The crowded bridge is still 4 dB off** the recording of tourists there. The murmur stays soft and without words, so it will not come much closer.

## Corrections of 2026-12-28 (points of the user; judged good by the user the same day)
- **Tram motors no longer howl like the wind.** Measured on a recording the user named (listened to and measured only, nothing of it is in the game): the whine of a KT8D5 is one narrow line that climbs
  and falls with the speed, 20 dB clear of the noise, its double 14 dB below it, swelling by about 3 dB. Ours was four equal motors beating against each other in two bands of noise. Now one motor
  leads, and its pitch follows an evened speed, not the steps of the simulation.
- **Sirens:** the blue lights are matched by the vehicle's number instead of by a place up to 1.5 s old, a siren holds 4 s after the last sign of them, and each vehicle keeps one tune (it changed every 15 to 23 s).
- **Fire** is heard nearly twice as far; its snaps no longer press the rest down. **New:** the jet of water at a fire (`waterjet`, computed), from the nozzles that are drawn.
- **Six more towers strike the hour,** one or two by turns, softly, 7 to 20 h but for 12 and 18 (`sound-tower-clocks`, an estimate). Žižkov and Smíchov also ring at noon.
- **Crickets** from June to August only.

## Checks that now run by themselves
- Unit tests: licence, credit, group and subtitle of every file; budget; loops close; at most 24 loops at once; no jumps on a flight or a change of weather; every
  sound has a source; sirens with blue lights only; doors at stops only; birds by month, hour and place; murmur soft and silent when switched off;
  doors warn once, by type; motors climb with the speed; no beeps in machines, fire and wet tyres; common bells ring from recordings.
- `pipeline/sounds/check.py`: seams, loudness, peaks and speech in the clips. `web/tests/e2e/tools/sounds.mjs` with `pipeline/sounds/places.py`: the table above.

## Decisions
- **No ticking traffic lights for blind people.** The guideline of the city's road administration (TSK) says they are silent by default and switched on by a blind person's
  remote for some minutes. Nobody in the simulation carries one.
- **Sirens are not softer at night:** no source says they are.
- **The ambulance's patterns, the hours of the building sites (Monday to Friday, 7 to 18) and the daily noon at the Sacred Heart are estimates.**

## Not solved
- [x] Every sound on the listening pages is judged good by the user (2026-12-28).
- [ ] **Charles Bridge has too few people** (5 to 7 within 55 m on a June afternoon), so its murmur is seldom heard. The count of 2,748 people an hour is in `footfall.yaml`, but
  `pack/footfall.py` divides each count by the median of the busiest places, which makes the bridge a side street. A matter of the crowds, not of the sound.
- [ ] The cost of a look is over its limit in busy places (up to 2.4 ms instead of 1).
- [ ] No sound in metro stations: there is no view inside one.
- [ ] The warning tone is heard only where the timetable has a wait (often only at the ends of lines); at a stop without one the tram leaves at once.
- [ ] No hail: the weather has none.
- [ ] Not improved: motor boats, pigeons cooing, buskers' and stage music (all marked good, or not named).
- [ ] The Loreto and Vyšehrad play tunes of our own, not the real ones.
- [ ] Beside high houses, a bell behind them is not duller than one in the open.
