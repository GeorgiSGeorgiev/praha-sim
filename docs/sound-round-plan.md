# Sound round (parallel to M9 round 1), planned 2026-12-27

The user's words: "My main goal is realism but also satisfaction and smooth ambience."
The files: `inbox/sounds-analysis.md` (71 files, sorted by licence and use). The files themselves are in
`D:\Programming\ai_projects\cities_skylines_prague\data\curated\external_sounds` (main checkout, kept out of git by `.git/info/exclude`).

## Rules
1. **Rights.** Only recordings with a confirmed free licence go into the game: the file's own page is found (title, author, licence), or the user
   confirms it. Expected: the 21 "likely Pixabay" files. Pixabay forbids handing on unchanged files, so a clip is always cut, filtered, looped
   and mixed; it is listed in `recordings.json` and `ATTRIBUTION.md`. All others are **reference only**: measure them (pitch, rhythm,
   timbre, length, how loud against the surroundings) and improve our own computer-made sound. No piece of them in the game, in git
   (not even in a local commit), in an upload or in an online tool. If a site blocks automatic reading, do not get round it.
2. **No understandable speech, no music by others, no real station or stop announcements.** People are a murmur without words.
3. **Every sound has a source in the city** (`sound.test.ts`). Birds and insects by season, hour and place.
4. **Nothing pops.** Everything fades in and out; loops have no audible seam and no audible repeat.
5. The user once had the crowd sound removed because it was disliked. A new murmur is soft, only at markets, beer gardens and full squares, and can be turned off.
6. Free tools only. Nothing loads before the first click. All recordings together at most **6 MB** (was 3), each loaded when first needed.
7. No fewer agents, no slower picture. The sound costs at most about 1 ms on the main thread per look (ten looks a second).

## What the game needs, against what we have
| Need | Today | Files that help | What to do |
|---|---|---|---|
| Tram bell, tram leaving a stop | three computed bells, never compared | `tram-bell`, `prague_tram_bells…` (reference) | match strike, pitch and ring to the recording |
| Tram running, motor, rails, ride-along | one loop for all | `prague-t3-tram-interior` (to be confirmed) | motor pitch follows speed; braking; rail joints; an inside sound for the ride-along camera |
| Sirens | one pattern for all; police cars have none at all | police (five patterns), fire engine (reference) | patterns per service; pitch shift when passing; softer at night if that is the practice |
| Rain | two short loops | `real-rain`, `heavy-rain` | recorded beds, light to heavy without a step |
| Hail, storm, thunder | thunder computed | `heavy-thunder`; hail and storm (reference) | 3 to 5 different claps; late and dull when far |
| Wind | one loop | `clean-wind`, `soft-wind` | bed by strength, gusts, leaves in autumn |
| River, weir, stream | computed | `flowing-river`, `small-river`, `weir` (steady, very good) | recorded beds |
| Bells | computed, mostly estimates | `prague-church-bells…`; Vyšehrad, Loreto, Jiřího z Poděbrad (reference) | better timbre, uneven swing of real bells, far bells dull |
| Astronomical Clock, siren test | cock is a plain tone; the test is in the data but not played | clock (reference), siren test (to be confirmed) | better cock and bell; test on the first Wednesday at noon |
| Birds | gull, duck, pigeon, rook, jackdaw, swift | `woods-forest`, `swifts`, `pigeons-flying`; blackbird, tits, nightingale, reed warbler, sparrows (reference) | add song birds: dawn in spring, parks, reeds, night |
| Insects | none | three cricket files (reference) | summer evenings on grass |
| Traffic from afar | single cars only, no city hum | `cars-on-a-road` | a soft bed from real nearby flow, quiet at night |
| Street sweeper | computed brush | `street-sweeper` | recorded pass |
| People at markets, beer gardens, bridge | none | `open-market`, `christmas-market`, `shopping-mall`, `charles-bridge` | soft murmur, see rule 5 |
| Helicopter | computed | two files (reference) | match blade rhythm, approach and leaving |
| Snow | none | `walking-on-snow`, `sound-of-falling-snow` | damped city when snow lies; steps close by |
| **No file at all** | | | doors of tram and metro, metro in stations, ticking lights for blind people, steamer, jet, car variety, building site, fire: improve or make by computer |

## The mix (where most of the "smooth ambience" comes from)
Seen in the code: one compressor for everything, no echo, no dulling with distance, mono beds, very short loops (some 3 s), equal treatment at street level and from high up.
1. Groups with their own level: ambience, traffic, trams, people, nature, bells, events. A slider for ambience and one for traffic at most; no more.
2. Distance dulls (low-pass), narrow streets echo a little, open squares and the river less. Cheap: a few shared effects, not one per voice.
3. Wide stereo beds under single sounds. Two long loops of different length per bed so nothing repeats audibly.
4. From high above: a soft city bed, wind, bells and sirens; single cars fade away. Going down brings the street back without a step.
5. Loud events (siren, thunder, bells) lower the ambience slightly. Limiter at the end; nothing clips. Equal loudness across recordings.
6. Small random differences in pitch and level, so ten cars are not one car ten times.

## Order
- [x] A. Rights: 66 of 71 files usable (main session: `inbox/sound-sources.md`); one without a page left out.
- [x] B. Cutting script `pipeline/sounds/cut.py`, recipes `pipeline/sounds/recordings.yaml`, check `check.py`.
- [x] C. The mix: `web/src/audio/{mix,graph,player,buffers}.ts`.
- [x] D. Weather and water: `emit-nature.ts`, `emitters.ts`.
- [x] E. Trams and traffic: `emit-traffic.ts`, `vehicles-synth.ts`.
- [x] F. Sirens and bells: `ringing.ts`, `metal.ts`, `core/bells.ts`; blue lights asked from the simulation.
- [x] G. Birds, insects, people, snow: `emit-nature.ts`, `surroundings.ts`.
- [x] H. Missing sounds: doors, brakes, building site, city hum, inside of the tram. [-] metro stations, door warning tone, hail, ticking lights (reasons in the report).
- [x] I. Check, listening page, `docs/SOUND_ROUND_REPORT.md`.
- [x] Second round after the user's notes (`inbox/sounds-listen/`, table in the report): sirens, motors, doors, bells, works, market, bridge.
- [x] Third round: aircraft without a beat, fan ahead and roar behind; Easter music softer. Everything else was judged good (2026-12-27).
- [x] After the go (2026-12-28): rebased on `main`, all tests, run in the full city, cost per look, pushed.

Commit each part on the branch. Fix causes, look for exceptions, check that it worked; what fails goes on a to-do list in the report.

## Checks
- Automatic: seam of every loop, loudness, peaks, budget, licence entry, every sound has a source and a caption, voices never above the limit, no jump in level on a camera flight and on every change of weather.
- Render typical places offline (Old Town Square at noon, Charles Bridge at dawn, weir, main road, rainy night, spring morning in Stromovka, winter market, high above) before and after, and compare level, brightness, and closeness to the reference.
- Claude cannot hear. So make a **local listening page** `inbox/sounds-listen/index.html` in the main checkout (kept out of git): each sound old and new, and the places above, with a field for notes. Say clearly in the report that nobody has judged it by ear yet.

## Push
**Not before M9 round 1 is finished and live and the parent session says go.** Then rebase on the new `main`, keep M9's sounds (`shot`, `boom`, `crash`, `bang()`), run all tests, push, CI green (also search the log for `retry #1`), live check.
