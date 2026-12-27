# M9 round 1: where it stopped (2026-12-27, usage limit), and how to go on

Delete this file when the round is closed. Specification: `docs/m9-plan.md`; for the films `docs/film-shoots.md` (replaces plan section C2).
Live is still `2047f42`. Everything after it is committed locally only, **not pushed**.

## Done, committed locally
- Costumes (`afd6dcb`), Ballerina (`a620c29`).
- Last commit: Mission: Impossible, Casino Royale, Bourne, xXx, Blade Runner on their real places; the invented spy film "The Astrolabe Protocol";
  Film shoots menu (key 9); rehearsal stage; restart of a take; start by hand with weather, season, hour and their return; shoots that begin by themselves.
  One commit for all of these, not one per film: their files are intertwined.
- Looked at in pictures: the scenes of MI, Casino, Bourne, xXx (tray, look-out), Blade Runner. Changed after their last picture, not seen again: fog at eye height,
  soft wall lamps, raincoats, steam, camera places at Kampa Park and V Cípu.

## Checked
tsc, eslint, ruff, validate-curated clean. `test_gatherings.py` without data 2 of 2. Film and event unit tests 308 of 309: `film-scenes.test.ts` reads the packed
data, which is older than the new sets ("aquarium"); it must pass after the repack.

## Not done
1. Repack: `14_pack` (about 15 min), `15_content`, `uv run pp.py publish --area pilot`, `npx vite build`; then the failing test and the data tests.
2. Pictures of the xXx road race and the agent chase (`films.mjs`, parts `rasinovo-road`, `film-agent-chase`): never seen in their new form. The race also has no
   test run in the city yet.
3. Menu: never opened in a browser. `tests/e2e/films.spec.ts` and `tests/e2e/tools/shoots.mjs` (starts and stops every set) never run.
4. Trams on 17. listopadu and Rašínovo nábřeží: a set shuts them for the whole shoot; the spec wants them held only briefly. Wrecks towed: not built.
5. Full vitest, pytest, local e2e (new tests in view, life, events specs never run); frame time old against new; numbers `PERF_NUMBERS`, `FLY_NUMBERS`,
   `FOLLOW_NUMBERS` in the plan; simulation step was 8.5 ms against a limit of 8.
6. Docs: tick parts 13, C2, 14 in the plan; `m9-todo.md`, `events-list.md`, `schemas.md`, tools README; `docs/M9_ROUND1_REPORT.md`; the browser report with
   pictures; `session-close`.
7. Push, CI green (search the log for `retry #1`), live check.

## Known, for the report
- Radnické schody is a smooth slope in the city, no steps. On Charles Bridge walkers pass through the set (the bridge stays open to them).
- Hradčanská: no picture shows what was played there and its platform is under ground, so one sees only the crew's base. What is played at the New Stage is ours.
- An earlier slip: prettier reformatted the docs. Tracked ones were restored; the user's own `docs/PLAN_REVIEW.md` was rebuilt with every word, its exact spacing cannot be proven.
