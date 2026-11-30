# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2b — Prague look (round 6 polish done; visual gate NOT met; paused for user review)
Done when (ARCHITECTURE §11): the visual benchmark averages ≥ 4/5 and the era lens shows no glaring district errors.
- User decisions (2026-11-29/30): push at the end of each part; pause after each part; CC0 ambientCG textures allowed (none used yet); report misses honestly; **everything must be free**; IPR tree points approved; "one last M2b round" (2026-11-30).

## Round 5 (2026-11-30): final M2b round + user requests (parts 1–3: git log, `docs/schemas.md`)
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

## Round 6 polish (2026-11-30, user requests)
- **Trees:**
  - Packed into LOD1 tiles too, so they no longer pop at the LOD switch. They are drawn to 1.5/2.5/4 km (Low/Medium/High) and dissolve over the outer 30 % (`tree-look.ts`, `uTreeRadius`).
  - Crowns are narrower (0.5 × height) and irregular.
  - `07_landuse` drops trees inside footprints (3,701), shrinks those whose crown would reach a wall (914) and drops the ones squeezed below 3.5 m (327).
- **Churches:** typology dimensions now win over era variants (`era_record`). Hall typologies ignore the data floor count. Gothic churches get lancets. The shader draws a single tall storey as one window row (no ground-floor band).
- **Black buildings:**
  - Faces steeper than about 66° are walls (was 75°).
  - Cubist facets are shallower and wall-coloured.
  - Curtain-wall and dormer glass are lighter.
  - St. Ignác was black from far away because of its slate roof over a 9-floor apartment-style window grid; it is now a hall.
- **Variety:** roof colour spread of five looks per building (`palettes.py`); shed or gabled dormers and dormer width per building; shop sign bands in muted colours, shared by the shader and the kit fascia.
- **Spring:** several greens plus a few white- and pink-flowering trees. Autumn is softer, with yellow-green and brown.

## Next steps (in order)
1. **User review** of the live site: seasons, kits fading in, windows on the big blocks, phone layout.
2. Decide: move on to M3 with the visual gate waived (recommended; 5 rounds stayed at about 3.0–3.1) or keep polishing.
3. If polishing: ground floors first (shop glazing, recessed doors, arcades; blank on residential streets), then a distinct cubist module (roof, two-tone plaster), facade variety per plot, ribbon windows with mullions on modern slabs, glass with frames up close.
4. Perf on the UHD 630: Medium is still 16–30 ms. Candidates: per-cell tree culling, fewer shadow casters, a cheaper facade path on Low.

## Blockers / decisions for you
- **Visual gate:** 2.95 after round 6 (rounds: 3.05, 3.1, 3.13, 3.06, 3.03, 2.95). Move to M3 with the gate waived?
- **Accuracy:** 64 % vs the 85 % target (unchanged).
- **Orthophoto roof colours: blocked**, because no open licence is stated.
- **UHD 630:** Medium does not hold 60 fps. Low holds 30 fps everywhere.
- Carried over: ZSJ 342068 has no census row; 477 buildings have estimated heights; 40 % of roads use the default speed.

## Latest perf / benchmark
- Perf (2026-11-30, round 6, UHD 630, 1920×1080): Medium mean 14.9–29.8 ms (one 51 ms hitch on parizska-near, p95 30.6), draws ≤ 168, tris ≤ 1.84 M; Low mean 14.9–24.3 ms, p95 ≤ 30.1 ms.
- Visual benchmark: 2.95 (2026-11-30, round 6), with the history in `docs/visual-benchmark.md`.
