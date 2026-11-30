# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2b — Prague look (closed after round 5; visual gate NOT met; paused for user review)
Done when (ARCHITECTURE §11): the visual benchmark averages ≥ 4/5 and the era lens shows no glaring district errors.
- User decisions (2026-11-29/30): push at the end of each part; pause after each part; CC0 ambientCG textures allowed (none used yet); report misses honestly; **everything must be free**; IPR tree points approved; "one last M2b round" (2026-11-30).

## Parts 1–3, in short
- Era classifier (held-out accuracy 64.3 % vs target 85 %), era lens, facade parameters, LOD1 facade shader, LOD0 kits, 47,469 IPR trees, low-sun lighting. Details: git log, `docs/schemas.md`.

## Round 5 (2026-11-30): final M2b round + user requests
- **Light:** stronger sun against sky and fill, so shadows read (`render/sky.ts`).
- **Kits:**
  - Three bands with 3D distance from the camera: far (cornices, dormers, chimneys, oriels, shop fascias), mid (balconies, loggias, string courses, cubist panels, portals, shop piers), near (sills, hoods, pilasters). Radii: Low 260/130/0, Medium 500/280/140, High 800/450/250 m.
  - Each band dissolves in over the outer quarter of its radius (kit material variant with an ordered dither; `KIT_FADE` in `render/materials.ts`), so pieces no longer pop.
- **Seasons** (`core/season.ts`, `render/tiles/tree-look.ts`):
  - A Season picker in the time panel (and `?season=`) moves the date to a representative day, so the sun follows.
  - Broadleaf trees are fresh green in spring (IPR fruit trees blossom white or pink; new tile tree flag bit 2), green in summer, yellow, orange or rust in autumn, and bare twig crowns in winter that cast no crown shadow.
  - Conifers stay green. Later snow should read `clock.season`.
- **Windowless blocks fixed:**
  - Upper walls with a level top more than 2.4 m high, and near-vertical LOD2 roof faces, are drawn as windowed facades (edge role 6, `worker/massing.ts`).
  - `05_facade_params` derives storeys from the body height when the data floor count describes only a low wing (`floors_raised`).
  - Windows stay as floor bands at oblique angles.
- **M2b round:**
  - Cubist pyramid panels and crystalline hoods.
  - Portal stone arches, shopfront piers.
  - Cheaper far-tile trees (14 vs 30 triangles).
  - The cubist cameras now aim at the real houses, which the era lens shows are E07 (`at: [x, z]` viewpoints).
- **Phone layout:** the time and settings panel folds behind a ☰ button below 720 px; smaller minimap; the info panel docks at the bottom; no mouse hint on touch screens (`styles-narrow.css`).
- **Tests:** pipeline 116 unit + 33 data; web 41 unit; e2e 7/7 (new: season picker).

## Next steps (in order)
1. **User review** of the live site: seasons, kits fading in, windows on the big blocks, phone layout.
2. Decide: move on to M3 with the visual gate waived (recommended; 5 rounds stayed at about 3.0–3.1) or keep polishing.
3. If polishing: per-building roof colour and slate or copper share; facade and dormer variety per plot; ground floors (signage bands, shutters); smaller, noisier tree crowns; tone down near-black curtain-wall towers; a stronger cubist roof and plaster.
4. Perf on the UHD 630: Medium is still 16–30 ms. Candidates: per-cell tree culling, fewer shadow casters, a cheaper facade path on Low.

## Blockers / decisions for you
- **Visual gate:** 3.03 after round 5 (rounds: 3.05, 3.1, 3.13, 3.06, 3.03). Move to M3 with the gate waived?
- **Accuracy:** 64 % vs the 85 % target (unchanged).
- **Orthophoto roof colours: blocked**, because no open licence is stated.
- **UHD 630:** Medium does not hold 60 fps. Low holds 30 fps everywhere.
- Carried over: ZSJ 342068 has no census row; 477 buildings have estimated heights; 40 % of roads use the default speed.

## Latest perf / benchmark
- Perf (2026-11-30, UHD 630, 1920×1080): Medium mean 16.2–29.9 ms, p95 ≤ 40 ms, draws ≤ 159, tris ≤ 1.7 M; Low mean 14.1–24.4 ms, p95 ≤ 26.8 ms; initial download 5.1 MB.
- Visual benchmark: 3.03 (2026-11-30, round 5), with the history in `docs/visual-benchmark.md`.
