# Efficiency log

One entry per working session, appended by the `session-close` skill. Use measured values only; write `n/a` if unknown. This log feeds the interim report after M3 and the final `docs/EFFICIENCY_REPORT.md`, which records lessons for your future projects.

**Baseline idea:** the setup (CLAUDE.md, skills, agents, read-denies) is meant to cut tokens by:
- never loading raw data
- keeping web research in a cheaper subagent
- returning only test failures
- making specs reusable instead of re-deriving them

Track whether that actually happens.

---
### 2026-11-28 — M0 — Plan, Claude setup and scaffold
- Outcome: done. M0 is published: the repo is public, CI and the Pages deploy are green, and the live URL renders with no console errors.
- Main session tokens / cost: n/a (copy it from the app's usage view or run the `explain-usage` skill and add it here)
- Subagents: web-fetch × 1 (usaciv page; 5,598 subagent tokens). None of the project agents were needed yet.
- Files read (approx.): about 3 file reads (2 screenshots, 1 plan copy); 0 data files. The node_modules deny rule fired once and stopped a README read; an executable probe answered the question instead.
- Rework:
  - (1) suncalc 2.x changed its API (ESM, degrees, azimuth from north). Found by running a probe, not by reading docs.
  - (2) uv's Python download failed, and Windows Smart App Control blocked the osmium and rasterio DLLs and the generated `pp.exe`/`pytest.exe` launchers. Fixed by switching to system Python 3.11, `pp.py`, `python -m pytest`, Edge for Playwright, and pyogrio/tifffile instead of osmium/rasterio.
  - (3) PowerShell `Set-Content` wrote a BOM into `pyproject.toml` and broke the build backend.
- Helped: having the approved plan as the spec; writing the skills and agents before any code; the cross-language coordinate fixture (pyproj ↔ TS), which caught the projection choice early.
- Hurt / missing: the plan did not foresee Smart App Control or WebGL software rendering on Windows. The first estimate of tool versions was wrong (Node 26, TS 6, Vite 8, ESLint 10 are current).
- Setup change applied: added Windows/Smart App Control and BOM notes to CLAUDE.md, and switched the docs to `uv run pp.py` and `python -m pytest`.
- Publish step (same day): repo created and pushed. The first CI run failed at ESLint (`process` undefined in `tests/e2e/screenshot.mjs`), costing one extra CI round-trip. Root cause: the session started before winget installed Node, gh and uv, so the format hook could never run (its `node` command was not on PATH) and never reported the error. The earlier pipe-test passed only because PATH was set by hand. Lesson: test a hook the way the harness runs it, and restart the app after installing tools. Setup change: CLAUDE.md now says this, and ESLint gives Node globals to test scripts and configs.
