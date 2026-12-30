# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Build and check automations: done 2026-12-30 (what each does: `docs/ring-debugging-review.md`, ideas 1, 2, 5, 9 and half of 4)
- `pp status|build|publish`: fingerprint per stage (`fingerprint.py`), only stale stages run, tried on `fixture` first; publish refuses stale stages. **Pilot outputs read `unknown`**: the next `pp build --area pilot` rebuilds all, unless the user confirms them current (`pp adopt --area pilot`, then `--confirm [--despite STAGES]`).
- One queue for heavy work: `.heavy/`, `heavy.py`, `web/tests/tools/slot.mjs`; `npm run check:push` before every push (full run of all browser groups not tried yet: only `smoke`).
- Not done: the new commands are not yet in `CLAUDE.md`, the `prague-data` skill, the review doc and `m9-todo.md` (auto mode blocked that edit; needs the user's OK). `fixture` takes about 11 minutes to build from nothing.

## M9 round 2, ring 1: live since 2026-12-29 (`docs/M9_RING1_REPORT.md`, plan `docs/m9-plan.md`, left over `docs/m9-todo.md`)
The city is 76.3 km² with 461,070 residents (22.7 and 185,842 before); 13 districts new or completed, from Troja to Pankrác and from Břevnov to Libeň.
- Room: everything along the streets comes by squares of 1 km (`sim/region/`, `render/agents/region.ts`, `pack/near.py`, `props/near-first.ts`); small street things are drawn by squares (`props/squares.ts`).
- Areas `RING_1A/B/C` in `areas.py`; facts in `data/curated/*.R1A|R1B|R1C.yaml`; sights with categories `docs/sights-by-district.md`.
- CI builds the data in four jobs; raw data 2.8 of 3 GB: **ring 2 must fetch district by district first**.
- Misses: frame time in the old area +1.4 to 1.7 ms (limit 1); bodies in walls; the north end of Trojský most; 7 crucial sights without a model.
- What each building is (home, technical, garage or shed, other, uncertain), done 2026-12-30: stage `13_use` (`usage/`), by hand `data/curated/building_use.yaml`, `pp use --at=x,z | --report DIR`; wastewater plant `landmark_models.U1.yaml` (part type `works`); 7,293 stay "use uncertain".
- Parks, trees and waters, done 2026-12-30: 405,869 trees from the national surface model (`canopy.py`, `tree_*.py`), 23 kinds with light models from 120 m (`render/trees/`, `tiles/near-trees.ts`), banks and life (`render/nature/`, `render/parks/`); tree cover 34.3 % (real 38.3 %, before 6.4 %). Divoká Šárka lies outside the built area.
- Gardens and plots, done 2026-12-30: 34,626 properties, 1,338 km of fences (70 % real), paths, gates, 82,000 small things; stages `16_plots`, `17_gardens` (`gardens/`, `pp gardens --report | --at=x,z`), looks `render/gardens/`, facts `data/curated/gardens.yaml`. **Open: streets full of trees run at half the old frame rate** (Juliska 24 to 46 ms a frame, `--novsync`); trees cost most.
- Prague Zoo, done 2026-12-30: 116 yards, 797 animals of 138 species; facts `data/curated/zoo_*.yaml`, data `pipeline/.../zoo/` (`pp zoo --table | --check`), looks `render/zoo/`, pictures `zoo-shots.mjs`; most barriers and numbers are estimates.

## Walls, fixture, 13 points of the user: done 2026-12-28
- Vehicles and walls: `pack/clear_room.py` (walls step back from the vehicles' room, decks as wide as theirs, no parapet across a lane); check `web/tests/unit/walls-pilot.test.ts`, tool `bodycheck.ts` on `bodies.ts`; what is left in `docs/m9-todo.md`.
- Film sets: women and men as Wikidata has them (`film_people.yaml`), a click on nobody lets go, a small camera panel.
- Sound: steadier tram whine, one siren per vehicle, louder fire, the hoses' water, crickets June to August, six more towers that count the hour (`docs/SOUND_ROUND_REPORT.md`; judged good by the user).

## Fix-up round for M9 round 1: done 2026-12-28 (`docs/M9_FIXUP_REPORT.md`, left over `docs/m9-todo.md`)
- Film sets shut all round (`setcheck.ts`), a camera that holds, things held in the fist; police stops only with police.
- Trees, benches, bins, lamps, stairs: `pack/{vehicle_room,street_trees,furniture,staircases,solids}.py`, `render/props/`; checked on the real city by `bodycheck.ts` and `pedwatch.ts`.
- People: who goes where by room and distance `sim/peds/{populate,share,spots,waiting}.ts`; seats and picnics `seats.ts`; lives `core/life.ts` + `ui/PersonLife.tsx`.

## M9 round 1: done 2026-12-27 (`docs/M9_ROUND1_REPORT.md`, plan `docs/m9-plan.md`, left over `docs/m9-todo.md`)
- Traffic: Czech rules per way, roundabouts, circles of waiting let out in turn; tools `longrun.ts`, `crowdfuzz.ts`.
- Film shoots `pipeline/.../pack/scenes/`, `web/src/render/street/film/`; who plays is worked out ahead in `core/acting/`; check with `film-frames.mjs`.
- People and things beside the roads no longer hang 25 cm in the air: ask `tiles.streetAt`, not `heightAt`, for what one stands on.

## Sound round: done 2026-12-28 (`docs/SOUND_ROUND_REPORT.md`, plan `docs/sound-round-plan.md`)
Recordings with credits (5.5 of 6 MB), a new mix, sirens by service, bells, birds by season; every sound judged good by the user. In the full city street traffic had been silent (height over the street read as height above the sea): fixed. An agent's height for the ear: `heightOf` in `audio/scene.ts`.

## Done before: M8 citizens and constructions, done 2026-12-25 (`docs/M8_REPORT.md`, plan `docs/m8-plan.md`)
Done when (met, `m8-finish.test.ts`): finishing a project changes the network, happiness and lorry routes, and undoing gives them back.
- Projects `web/src/projects/`, `data/curated/constructions.C*.yaml`, sites `render/sites/`; traffic `demand/projects.py`, `sim/traffic/project-flows.ts`.
- Happiness `sim/mood/`, people `sim/mood/people.ts` + `ui/PersonCard.tsx`, map views `render/{home,area}-lens.ts`, city feed `sim/feed/` + `ui/feed/`.

## Polish round after M7 (38 points of the user), done 2026-12-24 (`docs/POLISH_REPORT.md`)
## M7 environment (done 2026-12-24; `docs/M7_REPORT.md` with a checklist of places, every point in `docs/m7-todo.md`)
Finish test met: weather and season change what people and traffic do (`weather-effects.test.ts`); no sound without its source (`sound.test.ts`).

## Next, in order
1. The user checks the live site and puts photos of sights into `inbox/photos/` (list: `docs/sights-by-district.md`).
2. Ring 2 (`docs/m9-plan.md`): its list of sights first, then fetching by district, then the build. Not started.
3. Points of `docs/m9-todo.md` ("wall under a road", bodies in walls). Points marked `[-]` in `docs/m7-todo.md`.

## M3-M6, done (`docs/M4_REPORT.md`, `M5_REPORT.md`, `M6_REPORT.md`)
- Open from M6: flood pumping; fixed flood walls not drawn; buses at closures; free-flow dispatch; no soot on landmarks. Q100 without barriers IoU 0.51, a miss.
- Open from M5: bus lanes, seed-fragile scenario tests. From M3: IPR-only dome colours, landmark models against photos, the Lesser Town gate detail.

## Blockers / decisions for you
- Carried over:
  - Era accuracy is 67.4 % against the 85 % target (limit of the free data, see the report).
  - IPR gives two dates for the aerial photo (August 2026, June 2024); its licence is in ATTRIBUTION.md.
  - `test_terrain` LZW round trip fails locally (Smart App Control); it passes in CI.

## Latest perf / benchmark
- Perf (2026-12-30, with parks, gardens, zoo and works, UHD 630, Medium, 1080p, 25 views): mean 43.2 ms (38.3 before them, same day), worst p95 mean 59.4; close views with trees 12 to 17 ms slower; draw calls 382, one view 548 (limit 500). Sim step 3.8 ms. First visit 9.90 MB (limit 10). Another build: `npm run perf -- --base <url>`.
- Visual benchmark: **2.83** (2026-12-25; 2.86 the day before, 3.13 on 2026-12-01).
