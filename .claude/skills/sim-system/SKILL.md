---
name: sim-system
description: Add or change a simulation system or event in web/src/sim/ (traffic, transit, pedestrians and archetypes, logistics, enforcement, emergency dispatch, fire, flood, weather effects, air and noise, citizens and happiness, construction effects, boats, aviation). Use whenever writing worker-side simulation code or a new event type.
---

# Simulation systems (Web Worker)

## Architecture contract
- Everything in `web/src/sim/` runs in the simulation worker: **no Three.js, no DOM, no `Math.random()`**.
- The fixed tick is about 10 Hz (`dtSim = 0.1 s` game time × speed multiplier). The main thread interpolates.
- Two clocks: agents (cars, people, fire) advance `w.dt` agent seconds (real time at 1×, ×4 and ×16 at 4×/16×); the game clock `w.time` runs 60 game s per real s at 1×, so 960 at 16×. Anything timed in game time (repairs, recoveries) passes in seconds at 16×: in tests, give it days or scale it.
- Communication goes only through `web/src/sim/protocol.ts`, as typed, versioned messages:
  - Main → worker: commands, for example `{ t: 'event.start', kind: 'fire', buildingId }`.
  - Worker → main: snapshots (transferable `Float32Array` or `Uint32Array` with positions, headings, type ids and agent ids), plus sparse events (`{ t: 'feed', … }`, `{ t: 'event.update', … }`).
- **Agents keep stable IDs** across LOD changes. Never respawn a visible agent under a new ID.

## System template (`web/src/sim/<system>/index.ts`)
```ts
export interface SimSystem {
  readonly name: string;
  init(world: SimWorld): void;          // allocate pools/typed arrays once
  tick(world: SimWorld, dt: number): void; // no allocations, no closures in loops
  onCommand?(world: SimWorld, cmd: SimCommand): void;
  stats?(): Record<string, number>;      // for perf HUD + tests
}
```
- Register the system in `web/src/sim/registry.ts` (fixed order: clock → demand → transit → traffic → peds → services → events → environment → stats).
- Random numbers: `world.rng.fork('<system>')`, so each system has its own deterministic stream.
- Budget: the whole tick must stay under 8 ms on Medium. Check with `stats()` and `perf-check`.

## Rules that are easy to break
- **LOD window (ARCHITECTURE §7.3b):**
  - Spawn only in the buffer ring outside the view, or at natural sources. Despawn only outside both the view and the buffer.
  - Pre-fill new areas from macro density.
  - Thin agents only in the buffer.
  - The pan test must report zero pop-ins.
- **Real rules are data, not code:** truck zones, delivery windows, event dates and stations live in curated YAML or pipeline output. Code reads them.
- **Archetypes** (pedestrians) are state machines plus activity spots. Portray people respectfully; keep mood effects small and short-lived.
- **Emergency vehicles:** priority routing, the emergency corridor (*záchranářská ulička*) on multi-lane roads, signal priority. Congestion must still slow them down.

## Tests (Vitest, `web/tests/unit/sim/`)
- Determinism: same seed and same commands → identical snapshot hash after N ticks.
- Invariants: no NaN, no negative speeds, no overlapping vehicles in a lane, agent count ≤ budget.
- Behaviour: one scenario test per event, for example "fire at X → the nearest station's engine arrives within T game minutes on the fixture network".
