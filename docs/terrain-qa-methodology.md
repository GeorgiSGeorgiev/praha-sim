# Terrain, wall and bridge QA: methodology

How to fix "it looks wrong here" reports about ground, walls, bridges, tunnels and the lines on
them, so that a fix holds everywhere and stays fixed. It comes from the December 2026 rounds (station
walls, the Letná and Vítkov terraces, Štefánikův, Jiráskův and Hlávkův bridges, the Bubny viaduct,
Těšnov, the Letná plain pit, the St Vitus turrets).

**Rule zero: no fix is local.** A report names one spot, but the cause is a rule that is wrong or
missing for every spot like it. Every fix ends as (1) a general rule in the pipeline or renderer,
(2) an automated check over the whole built area, and (3) shots of the reported spot and of two or
three spots of the same kind that nobody reported.

## The loop

1. **Locate.** Turn the screenshot into scene coordinates (x east, z = −north, origin Old Town Square).
   Take a `look.mjs` shot from the same angle, and an `ortho.mjs` top-down view for layout problems.
2. **Real reference.** Find out what is really there before deciding what is wrong:
   - the ČÚZK orthophoto (`ortho.mjs`) for the layout;
   - a Panoramax street photo at the same spot (`street.mjs`) for heights, walls and railings;
   - OSM tags for what is mapped.
   Never fix toward what "looks plausible": the Těšnov junction is flat with the metro underground
   (OSM had left a surface metro piece), and the Letná plain is level (the DEM still held the 2010
   Blanka works). Street photos can mislead on their own: the Těšnov photos stood under the ramp
   flyover, so the OSM tags (Wilsonova at grade, the trams in a 50 m tunnel) decided what was there.
3. **Find the producer.** Find the stage that wrote the wrong thing, and probe its output with a
   scratch script that prints a summary (never open `data/build` files). Measure the drawn ground
   first: `web/tests/e2e/tools/ground.mjs x,z,x2,z2,n` reads the heights the renderer draws (a row of
   arguments makes a small height map), which places a mound or a dip to the metre before any
   theory. Typical producers:

   | Symptom | Producer |
   |---|---|
   | wall top in teeth, holes in a long wall | `pack/steps.py` (Terrace corner heights, joins, crossings) |
   | wall or railing in the middle of a road at a bridge end | per-deck parapet flags (now `pack/deck_outline.py`) |
   | one deck lower than the one beside it | `pack/bridge_lift.py`, deck height per line |
   | a deck end jumping metres | `bridge_lift.building_clearance` near a land end |
   | road spikes or a hump at a tunnel mouth | `pack/portals.py` trench run before the terrace or apron |
   | a ridge between two mouths | each portal's bank in its twin's median (`portals._twin_medians`) |
   | a portal standing proud of flat ground | mouth graded at street level (`grading._headroom`) |
   | tracks gone at a deck end, metro on the surface | OSM gaps (`lines.bury_subway_gaps`) |
   | pits, heaps, old building sites | the DEM's survey date: `data/curated/dem_patches.yaml` |
   | landmark parts floating | `landmark_models.*.yaml` numbers against the body |
   | traffic lights under a deck | `sim/lights.ts` draping on terrain |
   | water or ground showing through a bridge | bare gaps inside the deck outline (`deck_outline._paving`) |
   | a wall missing or dipping under a bridge | wall pieces cut at the deck, not joined (`steps._join`) |
   | a triangle of hillside before a wall's end | the free-end taper in `steps.Terrace.apply` |
   | bumps behind a tunnel headwall, ground in an opening | `portals.terrace_level`, the black back (`tunnel-portal.ts`) |
   | a hill over an underpass, the street humping over it | `Portal.crown`/`top` under a street, the mouth's track line (`grading._portals`) |
   | a mound on a lower quay under a deck end | the deck ends over the quay (`overpass.land_hanging_ends`) |
   | a green V where stairs cross a wall | path crossings cutting tall walls (`steps.clear_crossings`) |
   | a road dipping beside a tunnel mouth, tracks on folds in a cutting | the approach walls and floor (`pack/approach.py`, `portals.trenches`) |
| a tunnel opening drawn above its road | the headwall step moved by `step_grid`, portal ground by a fixed distance (`portals._along`) |
| a V in a long straight wall | the line weaving across a grid row, or a road's band reaching across it (`step_grid.off_grid_lines`, `Terrace.apply`) |
| a road and tram in one tunnel at two levels, ground sloping across the opening | the road's mouth not at the tracks' level (`grading._shared_mouths`); the two mouths taken for twins, so neither walled the other's side and the headwall step ended inside the opening (`portals.same_opening`) |
| a step where a side road meets a cutting | the road mapped on the tracks inside the walled approach (OSM geometry; not fixed) |
| a spike between twin mouths | the headwall gap between them, or step lines meeting end to end (`steps.from_portals` median wall overlap) |

4. **Name the general cause.** Say it as a rule about a whole class, for example "the cells along a
   wall's upper edge keep the hillside heights, so the coping follows the slope" and not "the Letná
   wall has teeth". Then list every other place the class occurs; the data check below finds them.
5. **Fix the rule.** Change the producer so the whole class comes out right. Prefer:
   - deciding from the whole object, not one sample: one railing around a whole deck outline,
     instead of a flag per deck from its middle point;
   - one shared value where two producers meet: blended deck heights side by side, wall top equal to
     the cut cells' corner heights;
   - fixing the order of passes: the portal trench runs last, after the terrace;
   - a curated correction with `sources`, `verified` and `estimate` only where the input data is
     simply out of date (a DEM patch), never to hide a rule bug.
6. **Add the check.** Add a `-m data` test that measures the class over the whole built area, and
   lists its worst spots with scene coordinates. Use a ratchet: allow the share measured after the
   fix, write the date and the count in a comment, and lower it as spots get fixed. Add a unit test
   on a small synthetic case for the rule itself.
7. **Rebuild and verify.** Rebuild the pilot pack in the background (about 9 min), run all data
   checks, then shoot the reported spot, the same view as the user's, and two unreported spots of the
   same class. Compare with the real reference, not with the old shot.
8. **Write it down.** Put the rule in `docs/schemas.md` (format or producer), the check's purpose in
   its module docstring, and any new symptom → producer pair in the table above.

## Rules this produced (keep them true)

- **Walls (terrain steps, kind 6):**
  - the coping is flat: the cells within 1.5 cells of the upper edge take the wall top;
  - pieces of one wall up to 50 m apart are joined where the DEM shows the wall going on;
  - pieces of one wall up to 80 m apart are joined where a bridge deck passes over the gap (the DTM
    has no wall under a deck: the quay wall goes on under the bridge);
  - at a free end only the top comes down: the foot side stays level with the road in front;
  - a crossing line cuts a wall only where it rises at most 6 m (footways and stairs any wall up to
    the wall limit: leaving tall walls whole under stairs opened more gaps and teeth than it closed);
  - where a line crosses past a wall's end (a crossing cut), that end is not free: no taper;
  - no wall inside a tunnel portal's zone (the headwall is its own step);
  - no kerbside parking within 4 m of a wall (network vertex flags bits 2 and 3).
- **Bridges:**
  - one railing along the outer edge of each whole deck, a parapet wall where the deck stands clear;
  - none where the deck rests on the ground or meets a ground line;
  - no railing between decks side by side, and none round a hole the deck encloses: a hole under
    2000 m² is paved at deck level (the Jiráskův bridgehead junction is one paved surface);
  - everything inside the outline that no deck covers is paved (gaps up to 3 m between lanes);
  - decks side by side within 1.5 m in height share one surface;
  - a deck ending over ground 3 m lower that rises to its top within 8 m (a quay wall) goes on along
    the ground line to the wall top, only when the rise is sheer (all within 4 m: a ramp is not a
    quay); a ground piece at most 8 m long from deck to deck is deck too: no mound on the quay under it
    (Palackého most: a 3 m road stub between two decks);
  - a deck end's apron never raises the lower side of a wall near it; an apron hanging past a wall
    moves onto the wall top;
  - building clearance never lifts a land end more than the 1:EASE ramp allows;
  - traffic lights and signs on a deck stand at the deck height.
- **Tunnels:**
  - the approach is level with the mouth: the trench runs after every other terrain pass (terraces
    and deck aprons included);
  - the trench reaches at least one terrain cell past the opening, so the drawn ground does not lean
    into the approach;
  - the ground between twin mouths (two carriageways, two tubes) is cut to their level, no ridge;
  - a mouth sits at least its opening height + 0.5 m below the ground over the tube behind it, and
    the road dips to it at its grade limit, at most 5 m (a draped street put the Těšnov mouth at
    street level); tracks dip only to the least clearance (4.6 m + 0.8 m slab), and not beside a
    bridge deck end on their own track (within 40 m of the mouth: a deck merely beside the mouth, the
    rail viaduct at Těšnov, still lets the trams dip);
  - an underpass (a tube under other lines) fits its opening under the street over it (crown =
    street − 0.8 m, at least 4.2 m road / 4.6 m rail), its headwall top is the street, and it raises
    no banks: the Těšnov tram underpass stood 9 m over the junction; the web portal follows the
    same rule from the ground inside the mouth;
  - a portal's track height comes from a line of its own kind (a service road ending at the tram
    mouths gave them the street level);
  - twin mouths' headwalls are joined by a drawn median wall that runs 6 m on along both headwalls
    (the renderer leaves a step line's end cells uncut: separate lines left sloped spikes at joints);
  - a tunnel approach in a cutting has a wall on each side at the opening's edge (`pack/approach.py`),
    from behind the headwall out to where the track comes within 0.5 m of the ground beside it; the
    floor between the walls, and the track's own band on to 90 m, is the track's graded profile, and
    the trench in front of a mouth with both walls is only as wide as the opening (the streets
    beside the Těšnov trams dipped 3-5 m and the trams rode on folds);
  - ground floors first, mouth trenches after: a neighbour's floor never overwrites a trench;
  - each portal decides in front / behind by its headwall's final step line (after `step_grid`
    moved it off vertices), not by a fixed distance: a vertex 1 m behind the mouth fell in front of
    the moved line, and the west Blanka opening was drawn 5 m over its road;
  - a subway piece under 250 m between two tunnel or bridge ends is a tunnel;
  - behind each headwall the ground is one level terrace at the wall's top: the median ground over
    the backfill, at least 2 m over the crown (bumps lowered, bowls filled, not under a graded line);
  - the opening is black: the drawn tube ends 0.15 m behind the face in a black back, so no ground,
    path or wall behind the headwall shows through. Checked by `hotspots.mjs --set portals` (the
    `-inside` shots from the mouth's level must be darker than 40 of 255 in the middle).
- **Walls and grid:** a wall running along a terrain grid row or column keeps all its points
  0.35 m on its upper side of it (`step_grid.off_grid_lines`, before the vertex detours): weaving
  across the row left cells uncut (in and out through one edge) and they sloped into a V; a road's
  band owns a vertex across a wall from its centre only 0.5 m inside the band (tracks keep theirs),
  and no line's band reaches past its end (a tram starting on the quay wall raised the abutment's
  DEM cell on Náplavka into a mound).
- **Shared mouths:** a road mouth within 8 m of a track mouth (trams in a road tunnel) is no higher
  than the tracks, and the two portals are one opening, not twins (`portals.same_opening`: both
  approach walls stand); a line entering the same mouth widens the approach walls past it (at most
  6 m), and graded lines over an underpass keep their own level in the backfill. A road crossing
  an underpass's tube right behind the headwall lies at least at crown + 0.8 m there (easing back at
  6 %), and within 40 m of an underpass mouth the road carriageways are put back on their own
  profile as the last ground pass before the trenches: a terrace or a wall's level reaching under a
  carriageway made the streets over the Těšnov tram tube humpy (up to 2.7 m). Over the tube a
  road's margin claims only up to the headwall top (a higher road alongside lifted the backfill
  2.25 m), deck-end aprons keep the deck's height, the raise runs before the deck ends meet
  (raised after, it left a deck end 1.2 m under its street), and the trench before the mouth leaves
  road vertices beside the opening alone (Vyšehrad: a 6.7 m step).
- **Two step lines in one cell:** the renderer keeps up to two chords per terrain cell
  (`terrain-steps.ts` `cut2`): a cell is clipped by both, and a piece's corners take heights only
  from grid corners in that piece. With one chord, the approach wall crossing the headwall's run in
  the Těšnov south mouth's corner cell was lost and the street over it dipped 5 m. A third line
  through a cell is still dropped. To find such cells, sample the drawn ground (`ground.mjs`) on a
  1 m grid around a headwall's corners: a dip along the cell diagonal is a lost chord.
- **Opening corners:** where several graded lines of a portal's kind enter it, approach walls, their
  corridor and the cutting floor follow the portal's centre line (the line shifted by its offset at
  the mouth): walls laid out from one track stood inside the opening (main station). A single track
  in an opening widened by a stub keeps them about itself (centred, its wall stood 3 m from the
  Těšnov trams and they humped). The headwall step runs 6 m on past each side (at the wall top where
  an approach wall stands, at track level where none does; not towards a twin), so the corner cell
  is not its uncut end cell; that run at track level is a real step, drawn as a wall (`portal_run`,
  listed before the headwall step and reaching 6 m in behind it): undrawn, it left a slot beside the
  Letná headwall through which the tube showed; headwall steps come first in the step list (the renderer keeps the
  first step line through a cell); a road crossing a headwall never cuts it inside the opening, nor
  its run past a walled side (at the wall top, no step for the road: a road cut it 0.9 m past the
  Těšnov tram opening and the corner cell, its uncut end cell, rose 2.6 m inside the opening).
  The cutting floor reaches each approach wall's **final** line (`Portal.wall_lines`, set by
  `steps.find` after the grid clearance): `step_grid` moves a wall off grid corners onto its upper
  side, 0.35 m at a time, and one detour can push the next stretch past another corner (the Těšnov
  east wall stood 0.8 m past its plan). A corner outside the planned wall but inside the drawn one
  kept the street level, and the trams rode a 1.3 m ramp in the cell along it. Any rule that levels
  ground up to a step line must use the final line, not the planned offset. To find such a ramp, sample the drawn ground across the
  approach (`ground.mjs`): a linear rise over one cell ending at the wall is an unfloored corner.
- **Not yet explained (2026-12-08):** two wall-top notches ((1064, 738), (3180, −535)) sit in cells
  the step line crosses cleanly, and the 29 deck ends 1–3 m off their street (1123, −1154; Výtoň rail
  591, −2553) have a wall beside the street; neither a grid-edge nudge nor dropping the quay-hang
  apron rule there changed them (both tried and reverted).
- **Road areas:** the IPR road and parking landuse colours sit between the ribbons' two asphalts
  (`style.ts` 10 and 13), so where the areas and ribbons differ there is no light patchwork.
- **Ground:** pits and heaps the orthophoto does not show are DEM survey leftovers, so patch them in
  `dem_patches.yaml` (`fill_to_rim_plane` or `level_to_rim_plane`) with sources.
- **Landmarks:** every part rests on what it stands on: turrets end at the body top, stages run on
  without gaps (`tests/test_landmark_support.py`).

## The checks

| File | What it measures |
|---|---|
| `tests/test_data_ground.py` | grades, steps and draping of the drawn ground under lines |
| `tests/test_data_walls.py` | walls where the ground steps, wall heights |
| `tests/test_data_shape.py` | humps on streets and tracks, bare cliffs beside streets, deck ends against the ground |
| `tests/test_data_finish.py` | wall copings smooth, no holes between wall pieces, railings on outer deck edges only, decks side by side level, portal approaches level, no closed pits, deck ends against the line going on |
| `tests/test_data_bridges.py` | no open holes inside a bridge, no ground over a deck, ground level with a wall's foot |
| `tests/test_data_portals.py` | no underpass raises the ground over its tube above the street (portals.json `level`) |
| `web/tests/e2e/tools/portal-floors.mjs` | every opening's floor as drawn in the app (0.5–3 m in front, across 85 % of the width) within 0.5 m of the track level; the pipeline's ground model does not reproduce the corner cells, so this reads the running app |
| `web/tests/visual/hotspots.mjs --only finish-` | every place the user reported in the terrain rounds, shot again after each fix |
| `web/tests/visual/hotspots.mjs --set portals` | shots of every portal; the `-inside` shot must be black in the middle |
| `tests/test_landmark_support.py` | landmark parts resting on their body |

Run them with `uv run --no-sync python -m pytest -m data tests/test_data_*.py -q -k pilot` after a
rebuild. A failure prints the worst spots, so shoot those first.
