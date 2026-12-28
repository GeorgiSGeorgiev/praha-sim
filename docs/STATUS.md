# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Walls, fixture, 13 points of the user: done 2026-12-28
- Vehicles and walls: `pack/clear_room.py` (walls step back from the vehicles' room, decks as wide as theirs, no parapet across a lane); check `web/tests/unit/walls-pilot.test.ts`, tool `bodycheck.ts` on `bodies.ts`; what is left in `docs/m9-todo.md`.
- The `fixture` area builds again and its data tests run on it.
- Film sets: women and men as Wikidata has them (`film_people.yaml`), a click on nobody lets go, a small camera panel.
- Benches in rings and single rows (`pack/bench_rows.py`), markets clear of them; St Ignatius' portico on its church.
- Sound: steadier tram whine, one siren per vehicle, louder fire, the hoses' water, crickets June to August, six more towers that count the hour (`docs/SOUND_ROUND_REPORT.md`, listen: `inbox/sounds-listen/round-3.html`, not judged by the user yet).

## Fix-up round for M9 round 1: done 2026-12-28 (`docs/M9_FIXUP_REPORT.md`, left over `docs/m9-todo.md`)
- Film sets shut all round (`setcheck.ts`), a camera that holds, things held in the fist; police stops only with police.
- Trees, benches, bins, lamps, stairs: `pack/{vehicle_room,street_trees,furniture,staircases,solids}.py`, `render/props/`; checked on the real city by `bodycheck.ts` and `pedwatch.ts`.
- People: who goes where by room and distance `sim/peds/{populate,share,spots,waiting}.ts`; seats and picnics `seats.ts`; lives `core/life.ts` + `ui/PersonLife.tsx`.
- Sky `render/{gradient-sky,sky-noise,sky-look}.ts`, lightning `render/fx/bolt.ts`.

## M9 round 1: done 2026-12-27 (`docs/M9_ROUND1_REPORT.md`, plan `docs/m9-plan.md`, left over `docs/m9-todo.md`)
Everything of parts 1-14 and the film shoots, before the rings of the city are added.
- Traffic: Czech rules per way, roundabouts, circles of waiting let out in turn; tools `longrun.ts`, `crowdfuzz.ts`.
- Cards for all vehicles, stops, sweepers, follow camera, flyovers, more cars and trams, visitors from abroad, protests and yearly events.
- Film shoots `pipeline/.../pack/scenes/`, `web/src/render/street/film/`; who plays is worked out ahead in `core/acting/`; check with `film-frames.mjs`.
- People and things beside the roads no longer hang 25 cm in the air: ask `tiles.streetAt`, not `heightAt`, for what one stands on.
- All words on signs go through `render/lettering.ts`, which measures them.

## Sound round: done 2026-12-28 (`docs/SOUND_ROUND_REPORT.md`, plan `docs/sound-round-plan.md`)
Recordings with credits (5.5 of 6 MB), a new mix, sirens by service, bells, birds by season; every sound judged good by the user. In the full city street traffic had been silent (height over the street read as height above the sea): fixed. An agent's height for the ear: `heightOf` in `audio/scene.ts`.

## Done before: M8 citizens and constructions, done 2026-12-25 (`docs/M8_REPORT.md`, plan `docs/m8-plan.md`)
Done when (met, `m8-finish.test.ts`): finishing a project changes the network, happiness and lorry routes, and undoing gives them back.
- Three bugs of the user first (window flicker, people wiggling, deadlocks `sim/traffic/jams.ts`), and shadows that glide.
- Projects `web/src/projects/`, `data/curated/constructions.C*.yaml`, sites `render/sites/`; traffic `demand/projects.py`, `sim/traffic/project-flows.ts`.
- Happiness `sim/mood/`, people `sim/mood/people.ts` + `ui/PersonCard.tsx`, map views `render/{home,area}-lens.ts`, city feed `sim/feed/` + `ui/feed/`.

## Polish round after M7 (38 points of the user), done 2026-12-24 (`docs/POLISH_REPORT.md`)
## M7 environment (done 2026-12-24; `docs/M7_REPORT.md` with a checklist of places, every point in `docs/m7-todo.md`)
Finish test met: weather and season change what people and traffic do (`weather-effects.test.ts`); no sound without its source (`sound.test.ts`).
- Landmark checks: loose parts, fronts behind walls, traffic lights. Misses: look 2.86 (4.0), 60 fps on the UHD 630, bus lanes, flood walls and pumping.

## Next, in order
1. The user listens to the new sounds (`inbox/sounds-listen/round-3.html`) and checks the live site.
2. Roads drawn too low over others (`docs/m9-todo.md`, "wall under a road").
3. M9 round 2: the rings of the city (`docs/m9-plan.md`). Not started. Points marked `[-]` in `docs/m7-todo.md`.

## M3-M6, done (`docs/M4_REPORT.md`, `M5_REPORT.md`, `M6_REPORT.md`)
- Open from M6: flood pumping; fixed flood walls not drawn; buses at closures; free-flow dispatch; no soot on landmarks. Q100 without barriers IoU 0.51, a miss.
- Open from M5: bus lanes, seed-fragile scenario tests. From M3: IPR-only dome colours, landmark models against photos, the Lesser Town gate detail.

## Blockers / decisions for you
- None blocking.
- The smoke draw-call flake is explained: a frame that redraws the shadow map draws the scene twice (567 against 223). The test now takes the median of 15 frames.
- Carried over:
  - Era accuracy is 67.4 % against the 85 % target (limit of the free data, see the report).
  - IPR gives two dates for the aerial photo (August 2026, June 2024); its licence is in ATTRIBUTION.md.
  - `test_terrain` LZW round trip fails locally (Smart App Control); it passes in CI.

## Latest perf / benchmark
- Perf (2026-12-28, after the walls, UHD 630, Medium, 1080p, 25 views): mean 34.7 ms (34.5 before); Old Town Square 45.0, near 51.8, castle panorama 45.6. Sim step 2.2–5.5 ms (2–5.2 before); widest view 8.1 before, not measured again (limit 8). Another build: `npm run perf -- --base <url>`.
- Visual benchmark: **2.83** (2026-12-25; 2.86 the day before, 3.13 on 2026-12-01).
