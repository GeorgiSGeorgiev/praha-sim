# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M4 — Simulation core (plan: `docs/m4-plan.md`, 8 parts)
Done when (ARCHITECTURE §11): zero pop-ins in the Playwright pan test, and the timetable accuracy test passes.
- **Part 1, sim foundation (done):**
  - Simulation worker: `web/src/sim/` with `protocol.ts` v1, `core.ts`, `agents.ts` (pool with stable ids), `lod-window.ts`, `world.ts`, `registry.ts` (no systems yet) and `worker.ts`.
  - Main thread: `render/agents/` with `sim-client.ts` (snapshots and interpolation), `agent-layer.ts` (one instanced box mesh plus one sprite cloud with per-instance dither ranges) and `blend.ts`.
  - Two clocks: agents move physically, transit is locked to the clock. New "Real time" speed step and `?speed=rt|0|1|4|16`.
  - Tier agent budgets and draw distances: `core/tier.ts`.
  - Search no longer lists OSM places that repeat a curated place (`mergePlaces`, V1/U1 clean-up).
- Next parts:
  2. Network and transit data;
  3. transit sim with rail-yard grading;
  4. macro flows;
  5. micro traffic with the LOD window and the pan test;
  6. parking;
  7. pedestrians;
  8. close-out.

## M3 — Content (done 2026-12-02)
- 343 of 347 located records coordinate-checked. The 4 unconfirmed are not shipped: 3 street-art pieces and the Wenceslas Square rink.
- `15_content` stage; discovery and collection; services lens; "About the data" dialog.
- Interim efficiency report: `docs/EFFICIENCY_REPORT.md`.
- User fix lists of 2026-12-02 (three rounds) pushed (236de6c). The visual check tool is `web/tests/visual/hotspots.mjs`.
- Open:
  - item 4 (rail and tram on several levels, e.g. Wilsonova);
  - a yard portal just outside the pilot raises a hump across tracks;
  - the dome roof colours of IPR-only domes;
  - check all 80 landmark models against photos;
  - the Lesser Town gate detail.

## M2b backlog (from docs/visual-benchmark.md 2026-12-01)
- Near-tree crown gaps
- Ground-floor portals and shopfronts
- Cubist villas
- Facade variety
- Night lighting
- Low-confidence landmark positions

## Blockers / decisions for you
- **Setup changes** proposed in the efficiency report (still waiting):
  - researcher shell for the validators;
  - briefs that list sibling batches;
  - at most 4 parallel researchers;
  - helpers kept in `tests/e2e/tools/`;
  - a CLAUDE.md testing note.
- **Temporary worktree** `D:\Programming\ai_projects\praha-ab`: the sandbox blocks its removal.
- **Carried over:**
  - Era accuracy is 57.4 % against the 85 % target.
  - Orthophoto roof colours have no stated licence.
  - ZSJ 342068 has no census row.
  - Vítkov is recorded twice.
  - `test_terrain` LZW round trip fails locally (Smart App Control); it passes in CI.

## Latest perf / benchmark
- Perf (2026-12-02, UHD 630, Medium mean of means): 25.56 ms (worst Malá Strana tower 34.4 ms, at most 294 draws). Part 1 adds no draws while there are no agents.
- Visual benchmark: **3.13** (2026-12-01).
