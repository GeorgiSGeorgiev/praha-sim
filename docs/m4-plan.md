# M4 plan: Simulation core

Milestone M4 (ARCHITECTURE §11). It covers:
- transit from PID GTFS;
- macro flows;
- micro traffic with the smooth LOD window (§7.3b);
- pedestrian archetypes (§7.6);
- parking.

**Done when:** the Playwright pan test counts zero pop-ins, and the timetable accuracy test passes.

Written 2026-12-02. The user runs this milestone in Auto mode and does not approve the plan by hand. This file is the plan of record; STATUS tracks progress.

## Design decisions

### 1. Two clocks
The game clock runs 60× real time at 1× (1 day = 24 min). Vehicles and people moving 60× too fast would look absurd, and the Intelligent Driver Model is unstable at 6 s steps. So:
- **Agent time:** cars, pedestrians and parking advance in physical time. One sim tick is 0.1 s × the speed step (0 / 1 / 4 / 16), at 10 Hz. Their *demand* (how many there are, where they go) follows the clock hour.
- **Transit is locked to the clock:** each vehicle's position is a pure function of clock time and the timetable. That is what "timetable-accurate" means, and what the accuracy test checks. At 1× trams therefore move as a timelapse.
- **Real time:** a new speed step plays the clock at 1:1. In it, everything is physically consistent: trams move at their real speed and keep their real timetable. The time control shows it as "Real time".
- **No conflicts:** cars do not yet yield to trams, because the two run on different clocks. Trams and buses keep to their own line positions. This simplification is written down in M4. M5/M6 revisit it for the emergency corridor.

### 2. One worker owns the sim state
- `web/src/sim/` runs in its own worker. It talks only through `sim/protocol.ts`, with versioned messages.
- Main → worker:
  - `init` (data URLs, tier budgets, seed);
  - `clock` (time, speed);
  - `window` (camera footprint, draw distance, camera position);
  - `jump` (pre-seed a target);
  - `cmd` (later events).
- Worker → main at 10 Hz: one transferable snapshot per agent class. It holds:
  - `id u32`, `x, y, z f32`, `heading f32` (or `hx, hz`), `kind u8` and `flags u8` per slot;
  - a tick stamp.

  The main thread interpolates between the last two snapshots per slot when the id matches.
- **Stable IDs:** an agent keeps its id from spawn to despawn. The renderer never sees a respawn under a new id.

### 3. LOD window (§7.3b), measured, not assumed
- **Visible zone:** the camera's ground footprint clipped to the agent draw distance (tier: Low 600 m, Medium 1000 m, High 1600 m). Agents dissolve out over the last 25 %, and near the camera they cross-fade from models to sprites with the same id (`render/fade.ts` dither, per instance).
- **Buffer:** the visible polygon grown by 50 % (at least 150 m). Agents there are simulated but not drawn.
- **Outside:** macro flows only.
- **Spawning** happens only in the buffer outside the view, or at natural sources (car parks, garages, side streets of class ≥ 7 entering from a building block, tunnel portals, network boundary nodes, transit termini and depots, building entrances for pedestrians).
- **Despawning** happens only outside both zones, or at natural sinks.
- **Pre-fill:** edges entering the buffer are filled to the macro density of the current hour (flow ÷ speed) with equilibrium spacing.
- **Jump:** search and teleport send `jump` before the camera moves. The worker seeds the target window and warms it for 20 ticks. The camera flies at a height where agents are beyond the draw distance, so nothing pops on the way.
- **Over budget:** the window is thinned only in the buffer (the lowest-priority edges first), never in view.
- **Pop-in definition (test):** an id drawn this frame, inside the frustum and nearer than the fade band, that was not in the previous snapshot and is not within 15 m of a source.

### 4. Data products (pipeline)
| File | Stage | Contents |
|---|---|---|
| `network.bin.gz` | `14_pack` from `06_roads` | Drivable graph. Nodes: x, z, signal. Edges: from, to, class, lanes, speed, length, flags. Polylines densified to 10 m, with y (cm) from the same terrain grid the tiles draw, and deck heights on bridges. Also parking capacity per edge and car-park sources. |
| `transit.bin.gz` | new `10_transit` | PID GTFS cut to the pilot plus 1 km. Three service days (a representative weekday, Saturday and Sunday from the feed calendar). Routes (mode, short name, colour), stops (x, z, name), shapes (10 m, y), trips (route, shape, service), stop_times (arrival and departure in seconds, shape distance). |
| `macro_flows.bin.gz` | new `11_demand_assignment` | 24 × edges: flow (u16 veh/h) and speed (u8 km/h). Built from population (09), jobs estimated from building floor area by use (marked as an estimate), external cordon demand, BPR assignment, and calibration to TSK count profiles (curated, sourced). |
| `peds.bin.gz` | `14_pack` | Pedestrian graph (footways, pedestrian streets, sidewalk offsets of roads) and activity spots by kind (cafés, shops, faculties, landmark viewpoints, benches, parks), with archetype weights. |

All sources are free and open:
- PID GTFS: CC BY 4.0, "PID / ROPID".
- OSM: ODbL.
- TSK counts: published yearbook figures, curated with sources.

Golemio live data stays in M9.

## Parts
Each part ends pushed, with green CI, its tests and a perf entry. Perf is measured on Medium on the UHD 630, with before/after per viewpoint. Today's baseline is a 25.66 ms mean and at most 294 draws.

| # | Part | Tests | Budget |
|---|---|---|---|
| 1 | **Sim foundation.** Worker, `protocol.ts` v1, system registry, the two clocks and the Real-time step, snapshot transport and interpolation, `AgentLayer` (instanced boxes per kind, per-instance fade attribute, sprite far LOD), sim stats on `__praha`. **Carry-over:** de-duplicate the V1/U1 service places that repeat OSM places in search. | Unit: determinism (same seed → same snapshot hash), protocol round trip, interpolation, search dedup. E2E smoke: worker starts, no console errors. | Empty sim tick < 0.2 ms; +0 draws when no agents are present. |
| 2 | **Network and transit data.** `10_transit` stage (fetch into the cached `data/raw`, filter, service days), `network.bin.gz`, `transit.bin.gz`, decoders, schemas. | Pytest: stops snap ≤ 30 m to their mode's lines, every trip's times increase, shapes cover their stops, determinism. Unit: decoders against fixtures. | Both files ≤ 3 MB gz, loaded after the first frame (outside the 20 MB initial load); stage ≤ 2 min in CI. |
| 3 | **Transit sim and vehicles.** Timetable-locked positions with dwell at stops. Modes: tram, bus, trolleybus, S-train, funicular, ferry; metro underground (drawn only in an x-ray toggle). Real depots inside the pilot (curated, sourced) as natural sources. **Carry-over:** grade the rail-yard tracks to the slab bridge they lead onto. | Unit: **timetable accuracy** (each sampled vehicle at the stop between arrival and departure within 3 m; between stops on its shape with monotone distance). E2E (`sim.spec`): at a fixed `t=`, the worker's vehicle positions match the timetable decoded in the test. Hotspot sheet of the yard. | Transit tick ≤ 1 ms; +4 draws at most. |
| 4 | **Macro flows.** `11_demand_assignment`, curated TSK profiles (fact-researcher), `macro_flows.bin.gz`, a traffic lens colouring roads by volume/capacity. | Pytest: flow conservation at nodes, determinism, calibration (share of profiles within ±25 % reported; target ≥ 70 %). | Stage ≤ 3 min; file ≤ 1 MB. |
| 5 | **Micro traffic and the LOD window.** Lanes, Intelligent Driver Model, simple lane changes, fixed-time signals at OSM signal nodes, turn choice from macro turn shares, the window rules above, jump pre-seeding, buffer-only thinning. | Unit: IDM stability (no negative speed, no overlap in a lane, no NaN), signals, window spawn rules. E2E `sim.spec`: **pan pop-in test = 0** (a continuous pan and a zoom across Magistrála and Národní, then a jump). | Tick ≤ 4 ms at 5,000 vehicles; vehicles ≤ 3 draws; Medium frame +≤ 1.5 ms. |
| 6 | **Parking.** On-street capacity per edge (OSM `parking:*` tags, else an estimate by class), car parks and garages (OSM `amenity=parking`), occupancy by hour (estimate), parked cars drawn as static instances, trips that start and end at parking (sources and sinks). | Unit: occupancy profile, a parked → moving car keeps its id. The pop-in test still reports 0. | +0.5 ms tick; parked cars ≤ 2 draws. |
| 7 | **Pedestrians.** Pedestrian graph, activity spots, archetypes (tourist, student, office worker, police patrol, jogger, dog walker, parent with pram, elderly person; the rest later) as state machines, near the camera only, spawned at building entrances or in the buffer; procedural walk/stand/sit/photo poses in the vertex shader. | Unit: state machine transitions, time-of-day mix. The pop-in test includes pedestrians. | 3,000 pedestrians ≤ 2 ms tick; ≤ 2 draws; Medium frame +≤ 1 ms. |
| 8 | **Close-out.** Perf before/after per viewpoint, CI time, deploy check, STATUS, efficiency log. | Full CI with the `sim` e2e entry; perf-check. | CI ≤ ~10 min. |

## CI
- New e2e matrix entry `sim` (`tests/e2e/sim.spec.ts`): one shared page for the timetable test and the pan test.
- The pan test waits on sim state (`__praha.sim.ready`, window filled), never on fixed times.
- The GTFS zip goes into `data/raw/pid_gtfs/` and is cached with the rest. `sources.py` pins a snapshot date in its comment, so the cache key changes only when we bump it.

## Risks
- The **PID GTFS feed** covers all of Central Bohemia (stop_times is large). We filter by stop location while streaming, so memory stays small. The feed rolls daily: the cached copy is used until the pin changes.
- **Calibration** with only ~15–20 public count profiles is coarse. We report misses honestly.
- **SwiftShader** in CI is slow. The pan test measures pop-ins by id and does not depend on the frame rate. The pan speed is set in metres per sim tick, not per frame.
