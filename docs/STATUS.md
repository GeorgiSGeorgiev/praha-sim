# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M2b — Prague look (parts 1–3 done; visual gate NOT met; paused for user review)
Done when (ARCHITECTURE §11): the visual benchmark averages ≥ 4/5 and the era lens shows no glaring district errors.
- User decisions (2026-11-29/30): push at the end of each part; pause after each part; CC0 ambientCG textures allowed (none used yet); report misses honestly; **everything must be free**; IPR tree points approved (2026-11-30).

## Parts 1–2, in short
- Era classifier `04_era_classify` (held-out accuracy 64.3 % vs target 85 %), era lens, `05_facade_params` (edge roles, floors, bays, ground floors, corners, palettes), LOD1 facade shader. Details: git log and `docs/schemas.md`.

## Part 3 result (2026-11-30)
- **LOD0 kits** (`web/src/render/worker/kits/`, `render/tiles/kit-view.ts`):
  - Self-authored low-poly pieces: cornices, string courses, sills, hoods, pediments, cubist prism hoods, pilasters, iron balconies, panel loggias, continuous balconies, shop fascias, canopies, corner oriels and turrets (windowed by the shader), dormers on real LOD2 roof faces, and ridge chimneys.
  - Built in the mesh worker for LOD0 tiles. Bucketed by 125 m cell and band (mid or near), then drawn as merged ranges within the tier radii: Low 150/0, Medium 300/120, High 500/250 m. `?kits=mid,near` overrides the radii.
  - Which pieces a building gets comes from the era's researched detail list, gated by ornament (record byte 27, plus byte 26 bits for chimney and canopy). Counts: cornice 9,041, dormers 8,315, chimneys 7,923, balconies 2,527.
- **User requests (2026-11-30):**
  - Low-sun lighting: a weaker beam, more sky light and an unshadowed fill opposite the sun. The sun position is correct; the noon sun in December stays at about 17°.
  - Shadow edges fade out, so the shadow square no longer shows and shadows no longer pop.
  - Place names are capitalised.
  - **47,469 real tree positions** from IPR "Sdílená data o zeleni" (CC BY 4.0) fill the parks.
- **Also:**
  - The lens colours, lost in the part-2 perf fix, are restored.
  - Window glass reflects the sky.
  - Roof age spread: fresh, weathered, old.
  - A stone ground-floor base on street fronts, and cubist facets at distance.
- **Notable buildings:** fact-checked; 58 of 66 confirmed with sources and 3 cubist buildings added. One researcher claim was corrected by hand (Týn architect).
- **Benchmark:** rounds 2–4 scored 3.1 → 3.13 → 3.06, against a gate of 4.0. **The gate is not met** (see `docs/visual-benchmark.md`). The camera column is filled, 4 near shots were added and the Anděl camera is fixed.
- **Tests:** pipeline 115 unit + 33 data (incl. kit bits); web 41 unit (incl. kit winding, sill alignment, cell ranges); e2e 6/6.

## Next steps (in order)
1. **User review** of the live site: kits up close (e.g. Pařížská, Mánesova), parks, lighting both ways.
2. Cubist villas: check in the era lens that the Vyšehrad cubist houses are E07 and in frame (the reviewer could not see them), then strengthen the facets.
3. Perf on the UHD 630: Medium means are 16–26 ms. Cull trees per cell by distance (47k IPR trees), since kits cost about 1–3 ms.
4. Ground floors: portals and arched doors from the kit, shop rhythm per plot.
5. Variety: neighbour-aware palette and bay jitter in historic streets; ribbon or curtain variants for grey modern blocks.
6. Then decide with the user whether to keep iterating M2b or move on to M3 with the gate waived.

## Blockers / decisions for you
- **Visual gate:** 3.06–3.13 after 4 rounds. Should M2b continue, or should M3 start with the gate waived?
- **Accuracy:** 64 % vs the 85 % target (unchanged).
- **Orthophoto roof colours: blocked**, because no open licence is stated (ask hribal@ipr.praha.eu if wanted).
- **UHD 630:** Medium does not hold 60 fps at dense viewpoints. Iris Xe is untested.
- Carried over: ZSJ 342068 has no census row; 477 buildings have estimated heights; 40 % of roads use the default speed.

## Latest perf / benchmark
- Perf (2026-11-30, UHD 630): Medium mean 15.7–26.2 ms, draws ≤ 136, tris ≤ 1.56 M; Low mean 14.7–21.4 ms; initial download 5.2 MB.
- Visual benchmark: 3.06 (2026-11-30, round 4), with the history in `docs/visual-benchmark.md`.
