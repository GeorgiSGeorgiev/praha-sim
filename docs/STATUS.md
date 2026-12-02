# Status

_Read this first in every session. Keep it under 60 lines. Updated by the `session-close` skill._

## Current milestone: M4 — Simulation core (plan: `docs/m4-plan.md`, 8 parts)
Done when (ARCHITECTURE §11): zero pop-ins in the Playwright pan test, and the timetable accuracy test passes.
- **Parts 1–7 (done 2026-12-02):**
  - 1 sim worker, protocol, LOD window, agent layer; 2 `network.bin`/`transit.bin` (10_transit); 3 PID transit at clock speed, timetable test passes.
  - 4 macro flows (11_demand_assignment, `macro_flows.bin`) drive traffic density and turns; traffic lens (estimate). **Calibration miss:** 34 % of TSK sections within ±25 % (target 70 %), median model/count 1.09.
  - 5 micro traffic (IDM, LOD window); 6 kerb parking (`traffic/parking.ts`); 7 pedestrians (8 archetypes, `sim/peds/`) on `peds.bin` (kind 5: 36k walkable edges, 9k spots; no benches or crossings yet). Rail-yard grading eases along the track network.
  - Pan test: local 0 pop-ins. CI (slow SwiftShader frames) failed on seeding after jumps; fixed: in-view seeding spawns dissolve in, frames after a stall longer than a leave fade are skipped (`gapFrames`, must stay < 1/4).
- Next: part 8 close-out (perf check, CI green on both criteria); then macro calibration (proposal: 6 MSA iterations per calibration round, 12 final); a `?view=` link for bug reports.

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
  - the Lesser Town gate detail (gate widened to meet both towers, 2026-12-02).
- User building report 2026-12-02: flat landmark roofs and the corners round roofs leave on square towers now get a roof-coloured deck (no cream tops); Dancing House keeps its IPR body; Powder Tower lighter, the IPR block around it clipped.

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
- Perf (2026-12-02 late, UHD 630, Medium mean of means): 26.1 ms with M4 agents (was 25.56), worst Malá Strana tower 34.4 ms, at most 298 draws. The sim tick with 3000 peds is not measured by `npm run perf` yet.
- Visual benchmark: **3.13** (2026-12-01).
