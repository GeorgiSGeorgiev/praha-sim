# Praha Sim: project guide for Claude

A browser 3D simulation of **real, present-day Prague**. It is a sandbox with interventions (events, policies, "finish construction"), inspired by city-builder games. It is **not affiliated with Cities: Skylines or Paradox**. The project is for fun and education only and is non-commercial (see LICENSES.md).

- Source of truth for scope and design: `docs/ARCHITECTURE.md` (the approved plan).
- **Read `docs/STATUS.md` first in every session.** It holds the current milestone, what is done and what comes next.

## Stack
- `web/`: TypeScript (strict), Vite, Three.js (WebGL2), Preact + @preact/signals, Web Workers, Vitest, Playwright.
- `pipeline/`: Python ≥3.11 via **uv** (geopandas, shapely 2, pyproj, pyogrio/GDAL, tifffile, igraph, gtfs-kit, ruff, pytest).
- **Windows note:** Smart App Control on the dev PC blocks some unsigned native binaries (the `osmium` and `rasterio` wheels, generated `*.exe` launchers; probably also Playwright's own Chromium, which was not tested). So: read OSM `.pbf` through pyogrio's GDAL OSM driver, read GeoTIFF with `tifffile`, run `uv run pp.py` and `uv run python -m pytest` (not `pp`/`pytest`), and run e2e tests in the installed Edge. Before adding a native dependency, check that `uv run python -c "import X"` works.
- If `node`/`npm`/`uv`/`gh` are "not recognized", the session started before they were installed: ask the user to restart the Claude app (until then the format hook does nothing). Always run `npm run lint` before committing; CI is the backstop.
- Never write project files with PowerShell 5.1 `Set-Content`/`Out-File`: they add a UTF-8 BOM that breaks TOML/JSON tooling. Use the Write/Edit tools.
- PowerShell `*>`/`>` redirection writes UTF-16 logs; redirect long-running logs from Bash (`> file 2>&1`) into the scratchpad instead.
- If downloads fail with DNS errors for every host (check e.g. github.com), the PC is offline: stop and tell the user. Do not loop retries; CI with cached `data/raw` is the fallback.
- Hosting: GitHub Pages via `.github/workflows/deploy.yml`. Generated data is built in CI and **never committed**.

## Commands
- In `web/`: `npm run dev`, `npm run build`, `npm run test`, `npm run e2e`, `npm run lint`, `npm run perf`.
- In `pipeline/`: `uv run pp.py build --area pilot [--stage NAME]`, `uv run pp.py stats --area pilot`, `uv run pp.py inspect <layer> --area pilot --sample 5`, `uv run python -m pytest` (add `-m data` for invariants on built data).

## Directory map
| Path | Contents |
|---|---|
| `.claude/` | settings, hooks, skills, agents (see "Skills and agents" below) |
| `docs/` | ARCHITECTURE, STATUS, schemas, architecture-of-prague (facade spec), visual-benchmark, efficiency-log |
| `data/curated/*.yaml` | Hand-verified facts (landmarks, curiosities, street art, companies, constructions, events, district economics, style priors). **Committed.** |
| `data/raw/`, `data/build/` | Downloads and intermediates. **Ignored by git, never read by Claude.** |
| `pipeline/prague_pipeline/` | `cli.py`, `areas.py` (bboxes, origin), `fetch/`, `stages/NN_name.py` |
| `web/src/core/` | config, `coords.ts` (origin, kept in sync with `areas.py`), clock, rng, event bus, device tier |
| `web/src/data/` | tile index, loaders, binary decoders |
| `web/src/render/` | Three.js scene; `buildings/{massing,facade,kits,roofs}`, roads, water, vegetation, sky, weather, vehicles, peds, fx, picking, lod |
| `web/src/sim/` | worker-only simulation (network, macro, micro, lod-window, transit, peds, logistics, enforcement, emergency, fire, flood, air, noise, citizens, happiness, events, construction, boats, aviation) |
| `web/src/ui/`, `web/src/i18n/`, `web/src/audio/` | Preact HUD and panels, en/cs strings, positional audio |

## Hard rules (quality and token budget)
1. **Never open raw or generated data** (`data/raw`, `data/build`, `web/public/data`, large GeoJSON or binary files). Use `uv run pp.py stats`, `uv run pp.py inspect`, `docs/schemas.md` or the small fixture in `pipeline/tests/fixtures/`.
2. Read only the files a task needs. Keep source files under about 400 lines; split modules rather than growing them.
3. **Facts go in `data/curated/*.yaml` with `sources` and `verified`.** Use the `curate-facts` skill. Never invent facts. Mark estimates with `estimate: true`, and the UI must show them as estimates.
4. **Building appearance follows `docs/architecture-of-prague.md`** (the `facade-kit` skill). No generic copy-paste buildings: parameters come from real data, and style comes from era and district.
5. **Nothing from third parties:**
   - No copied text (Atlas Obscura, Wikipedia prose, guides).
   - No logos.
   - No reproduced artworks (street art appears only as a stylized placeholder).
   - No real DPP announcement recordings.
   - Any image needs an attributed Wikimedia Commons licence.
6. Simulation code (`web/src/sim/`) never imports Three.js or the DOM. It talks to the main thread only through `web/src/sim/protocol.ts`.
7. End every session with the `session-close` skill (`docs/STATUS.md` + `docs/efficiency-log.md`).

## Conventions
- **Coordinates:** the pipeline works in EPSG:5514 (S-JTSK / Krovak East-North), the native system for IPR and ČÚZK data. The runtime frame is a **local Transverse Mercator centred on Old Town Square** (WGS84 50.08750 N, 14.42120 E; the proj string is `LOCAL_PROJ` in `coords.ts` / `areas.py`). Its grid north is *true* north, so sun and compass directions are correct; Krovak grid north is rotated several degrees. Three.js is y-up: `x = east`, `z = -north`.
- **Units:** metres, seconds and m/s internally. km/h and local time only in the UI. Game time: 1 day = 24 real minutes at 1×.
- **Performance:**
  - No allocations or closures in hot loops; use typed arrays and pools.
  - Use instancing or batching for anything repeated.
  - Budgets (ARCHITECTURE §8): 60 fps on Medium in the pilot, under 500 draw calls, simulation tick under 8 ms at 10 Hz.
- **Determinism:** use the seeded RNG from `core/rng.ts`. Never use `Math.random()` in `sim/`.
- **i18n:** every UI string goes through i18n keys (`en.json`, `cs.json`). Czech proper names stay in Czech in both languages.
- **Accessibility:** everything reachable by keyboard; aria labels; colour-blind-safe lens palettes; a reduced-motion option.
- **Python:** `ruff` formatting; type hints. Each stage reads `data/build/<area>/<prev>` and writes `data/build/<area>/<stage>`; it is idempotent and logs counts.
- **Commits:** small and scoped, message prefix by area (`web:`, `pipeline:`, `data:`, `docs:`, `claude:`).

## Testing notes
- e2e on CI runs on SwiftShader (software WebGL, several times slower than the dev PC). Never assert on transient UI (notices, toasts). Give flights and tile loads at least 60 s.
- Screenshot helpers live in `web/tests/e2e/tools/` (`look.mjs` scene points + contact sheet, `sheet.mjs`, `screenshot.mjs`, `shot-search.mjs`) and `web/tests/visual/hotspots.mjs` (reported spots, landmarks, portals). Use them; do not write temporary scripts in the repo.

## Skills and agents (use them; they exist to save tokens)
- **Skills:**
  - `prague-data`: pipeline work
  - `curate-facts`: any fact or YAML
  - `facade-kit`: building looks
  - `sim-system`: new simulation systems or events
  - `perf-check`: performance and visual benchmark
  - `session-close`: end of session
- **Agents:**
  - `fact-researcher`: web research, returns YAML
  - `gis-pipeline`: `pipeline/` implementation
  - `test-runner`: runs tests, returns failures only
  - `perf-reviewer`: read-only diff review
  - `visual-reviewer`: scores benchmark screenshots
- Delegate web research and test or benchmark runs: at most 4 `fact-researcher`s in parallel, and each parallel brief lists what the sibling batches cover. Keep architecture, simulation algorithms, shaders and facade system design in the main session.

## Milestones (ARCHITECTURE §11)
M0 setup → M1 pilot pipeline → M2 renderer → **M2b Prague look** → M3 content → M4 simulation core → M5 logistics → M6 events → M7 environment → M8 citizens and constructions → M9 scale-up and release.
