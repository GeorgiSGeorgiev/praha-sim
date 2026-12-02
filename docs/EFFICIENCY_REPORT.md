# Efficiency report

_The final report comes at M9 (ARCHITECTURE §10.6). This is the **interim** section after M3, built
from `docs/efficiency-log.md`. It is meant to adjust the setup early._

## Interim (after M3, 2026-12-02)

### What was measured, and what was not
- **Subagent tokens** are measured: each Agent result reports them.
- **Main-session tokens and cost** were never available inside a session. Every log entry says `n/a`. The app's usage view (or `/explain-usage`) is the only source, and nobody read it out. So the totals below cover the subagents only, and the main session is the larger, unknown part.

| Milestone | Subagent calls | Subagent tokens | Main session | Outcome |
|---|---|---|---|---|
| M0 setup | web-fetch × 1 | 6k | n/a | done |
| M1 pipeline | Explore × 3 (plan mode) | 422k | n/a | done; population exact |
| M2 renderer | fact-researcher × 1 | 44k | n/a | done; 60 fps Medium at 10 of 14 views (UHD 630) |
| M2b Prague look (8 rounds) | fact-researcher × 21, test-runner × 14, visual-reviewer × 7, perf-reviewer × 1 | ≈ 2.7M (part of round 6 not recorded) | n/a | gate not met: 3.13 against 4.0 |
| M3 content (so far) | fact-researcher × 22 | ≈ 1.5M | n/a | parts 1–9 done (see STATUS) |

M3 research by batch:
- landmarks: 182k
- curiosities: 343k
- street art: 216k
- government, utilities, services: 327k
- sports, cemeteries, office centres, economics: 298k
- tourism and companies: 139k

### Trends
- **Research is the biggest measured cost.** It averages 70–90k tokens per batch of about 12 records, so roughly 6–7k per sourced record. Batches that had to find OSM objects themselves cost more than batches that copied ids from existing records (landmark facts: about 45k per batch).
- **Rework per session fell after M2b round 8, but did not vanish.** The causes moved from "the shader doubled the frame time" (found by profiling) to "the user saw it before my screenshots did" (tunnels, portals, roofs).
- **Validators turned research errors into cheap fixes.** `pp check-coords` caught:
  - 6 utility positions (closed OSM rings were read as lines);
  - a 442 m Wikidata gap on a 1.1 km viaduct;
  - 2 ids clashing between files.

  None of these reached the game.

### Top 3 savers
1. **Research in the background, in parallel, while coding.** Four `fact-researcher` batches ran while the content pipeline, the markers and the lens were written. The pages they read never entered the main context, and the wall-clock time was shared.
2. **Counters instead of data reads.** `pp stats`, `pp inspect`, `pp check-coords` and the stage reports (`bridge_groups_lifted`, `portals`, `trees_cleared_at_portals`, `named_from_sole_place`) made each fix measurable without opening generated data.
3. **A/B on the same machine on the same day.** A worktree of the pre-M3 commit, linked to the same `node_modules` and data, settled in about 12 minutes whether a +1.4 ms gap was M3's fault. It was not: +0.1 ms. Comparing against numbers from another day would have sent the work the wrong way.

### Top 3 wastes
1. **Problems the user found first.** M2b rounds 7–8 and the M3 follow-up list (tunnels, the Old Town Hall roof, the Florenc flyover, the building name) were all visible in close views that had not been taken. The perf-check close-view checklist from round 8 helps only when it is used for every touched object.
2. **Flaky e2e on CI's software renderer.** Two red CI runs in M3 came from timing:
   - a building pick gave up after 15 s;
   - a find notice expired before the click.

   A third run went red when a temporary debug script was committed by mistake. Each cost a CI cycle of about 30 minutes.
3. **Overlap and blind spots in research batches.** Three examples:
   - Two curiosity batches researched the same objects, and the street-art batch re-researched a curiosity.
   - Researchers cannot run `validate-curated` or `check-coords`, so every batch needed a validation pass in the main session.
   - Overpass outages pushed researchers to Nominatim, which gives no outlines, so more positions needed checking.

### Adjustments already made
- perf-check:
  - shoot close, steep views of every touched object, plus a contact sheet (round 8);
  - stop other `vite preview` processes before `npm run perf` (M3 part 2).
- curate-facts documents the content files and `pp check-coords`.
- The pipeline now refuses an id used by two content files. A record with no OSM or Wikidata id is shipped only when it lies on a building wall, and `extent_m` covers long structures.
- e2e tests never click transient UI (notices). They open finds through the collection, and they wait for the expected search result before pressing Enter.

### Proposed setup changes (approved and applied 2026-12-02)
1. **Give `fact-researcher` a narrow shell** (only `uv run pp.py validate-curated` and `pp check-coords`), so a batch comes back already validated. This saves one main-session round-trip per batch.
2. **Tell researchers about siblings.** The brief for parallel batches should list the ids and objects the other batches cover. Each researcher should also Grep every content file before choosing an object, not only its own type.
3. **Cap parallel researchers at 4.** Six at once hit the 5-hour usage limit in M3, and two batches had to be resumed.
4. **Keep the screenshot helpers in the repo** (`web/tests/e2e/tools/`: look-at-spots, contact sheet, search-and-shoot) instead of rewriting temporary scripts each session. One of those temporary scripts was committed by mistake.
5. **Add a testing note to CLAUDE.md:** "e2e on CI runs on SwiftShader. Never assert on transient UI. Give flights and tile loads at least 60 s."

How they were applied:
- 1: `fact-researcher` has `Bash`, and its rules allow only the two validators. The limit is a rule in the agent file, not a hard block: the frontmatter cannot narrow Bash to single commands. Its report now ends with the validator results.
- 2: the agent Greps every curated file before choosing an object; parallel briefs list the sibling batches (curate-facts workflow, CLAUDE.md).
- 3: the cap of 4 is in the curate-facts workflow and CLAUDE.md.
- 4: the helpers are in `web/tests/e2e/tools/`: `look.mjs` (new: scene points, phone viewport, contact sheet), `sheet.mjs` (new, also used by `hotspots.mjs`), and the moved `screenshot.mjs` and `shot-search.mjs`.
- 5: CLAUDE.md has a "Testing notes" section.
