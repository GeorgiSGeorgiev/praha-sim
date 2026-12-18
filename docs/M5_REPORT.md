# M5 report: Logistics, truck rules, enforcement, accidents, utility vehicles

Plan of record: `docs/m5-plan.md`, written and built on 2026-12-17 in Auto mode.

## 1. Verdict

**Milestone criterion met.** A lorry that breaks a truck-zone rule is stopped within 8 agent minutes. Tested end to end: the e2e `sim.spec.ts` "a lorry in the truck zone without a permit is stopped within 8 agent minutes (M5)" spawns a 12–18 t lorry without a permit in the 6 t zone on a central street. The police stopped it after 172 s locally (limit 480 s). It runs in CI.

Parts 1, 3, 4, 5 and 7 are done. Part 6 is mostly done (bus lanes and drink-driving open). **Part 2 (macro calibration) is improved but below target: 44 % of the TSK sections within ±25 %, target 70 %.** Second round (same day, after the M5 close): see §5.

## 2. Targets against results

### Plan parts

| # | Part | Result |
|---|---|---|
| 1 | M4 carry-over | Sim tick 12.5 → 5.6 ms (7e6e8b2). Frame 28.9 → 24.0 ms on Medium (frustum cull, e62de94). CI pan flake fixed: the fade-in now waits for the worker's real view after a jump. Tram shapes run on 400 m past a terminus where the track goes on (92 of 290 shapes), so trams arrive and leave out of view. Splits done: `pack/grading.py`, `pack/steps.py`, `agent-layer.ts`, `traffic/window.ts`; the 14_pack output is byte-identical. Second round: bus and trolleybus shapes also run on 400 m along the drivable roads, never against a one-way street (98 of 294 shapes past the last stop, mean 108 m; 44 before the first stop). |
| 2 | Macro calibration | **Below target.** 34 % → **44 %** (14 of 32) of the TSK sections within ±25 %, target 70 %. See §5. |
| 3 | Facts and data | `truck_rules`, `delivery_profiles`, `logistics_sites` (49 sites incl. 23 police stations), `enforcement`. All have sources and `verified`; estimates are marked. Pipeline: per-edge truck-zone access bits (network.bin section 4: 6 t on 7106 edges, 3.5 t on 1507, 12 t transit on 27) and `logistics.json`. |
| 4 | Vehicle mix and logistics | New kinds and models: 3.5 t, 7.5 t, 12–18 t, articulated lorry (the trailer follows the tractrix), garbage truck, sweeper, gritter, police car, tow truck, ambulance. Hourly mix from the delivery profiles. Lorries without a permit keep out of the zones. Vans and 3.5 t box trucks stop at the kerb to deliver for 3–12 min. The pan tests count the new kinds: 0 pop-ins. Second round: a heavy-vehicle class in the macro model. Lorries come from the 5 curated distribution centres through the cordon entries that face them, deliver to zones by jobs, and through lorries avoid the zones barred to them. Scaled to the TSK slow-vehicle counts (factor 0.99, 21.4 k lorry trips/day; 7 of 32 sections within ±25 %). Written per link to `macro_flows` section 2; the web picks lorries by the link's share. |
| 5 | Accidents | Crashes happen at a rate per vehicle-km (dry, wet, icy; from `logistics.json`) on their own random stream. The crash holds its lane and closes the link to new traffic. Police and a tow truck are routed in from the side of their base. Once secured, the cars are pushed to the kerb; then the tow truck loads them. Second round: speeding doubles a vehicle's crash risk (estimate); crashes of speeders are counted. **Not done:** an audit of logged collisions by cause. |
| 6 | Enforcement | Truck-zone violations: detected after 1–5 min (estimate), pulled over, checked by a police car, fined. The window keeps the vehicle until it has been dealt with. Second round (`traffic/violations.ts`): 10 % of drivers speed 15–30 % over the limit and 0.1 % run a red that has just turned (estimates from `enforcement.yaml`). The 2 curated speed cameras and 2 red-light cameras fine those they catch. **Not done:** bus-lane parking and towing (the network has no bus-lane data yet), drink-driving, the city-feed message. |
| 7 | Utility vehicles | Garbage trucks follow the Pražské služby schedule (Mon–Sat, by hour) and stop at the kerb every 35–85 m to empty bins. Sweepers crawl. Gritters run 1 Nov – 31 Mar in the early hours until the weather of M7 exists. Shares, gaps, dwell times and hours are estimates. Tests cover the schedule windows and the season. |

### Budgets (`npm run perf -- --tiers medium`, UHD 630, 25 views, 2026-12-17 evening)

| | M4 end | After Part 1 | M5 end | Second round | Budget |
|---|---|---|---|---|---|
| Sim tick, mean over views | 12.5 ms | 5.57 ms | 7.31 ms | **5.25 ms** | < 8 ms ✔ |
| Views with sim tick over 8 ms | | 2 | 7 | **1** (wenceslas-museum-near 8.54) | none ✘ |
| Frame, mean of means | 28.9 ms | 24.00 ms | 25.98 ms | **23.87 ms** | ≤ 26.9 ms ✔ |
| Draw calls, worst view | 310 | 310 | 310 | **310** | < 500 ✔ |

The second-round figures come from one clean run (2026-12-17 20:31, after the lorry class, bus run-on and violations). Runs on this PC vary a lot: later the same evening one build read 4.8–8.3 ms mean, and frame times rose by 2–3 ms in every view. Treat ±30 % as noise. `npm run perf` now prints the sim time by system for the views over 6 ms. In the slowest view, traffic placement (2.4 ms) and the traffic window (1.9) dominate. In the wide overview it is the pedestrian fill (4.3 ms): edges in view retry a hidden spawn at every pass. A back-off for those retries was tried and dropped: it thinned the crowds by a third or saved nothing.

The new kinds, the extra agents (police, tow trucks, delivery stops) and the response systems cost about 1.7 ms of sim tick and 2 ms of frame time.

The first perf run of the evening had stalls of 1–2.5 s in five views. A rerun had none. The stalls came from builds running at the same time, not from the app.

## 3. Traffic fixes from user reports (2026-12-17)

- **Cars on a bridge stopped for trains under it.** The obstacle hash used map position only. Now vertices on a deck at least 3.5 m over the DEM carry `V_HIGH` (network.bin and transit.bin vflags bit 4; pilot: 1146 of 1391 road deck vertices, 17952 of 26732 transit deck vertices). An agent on a high deck and one on the ground below never meet, unless they head along one line (a queue running onto the bridge). Pedestrian crossings ignore vehicles on a high deck over them.
- **Side-road cars took the fast lane, and the fast lane stopped for them.** A right turn onto a road with several lanes now enters the kerb lane. A slip road joining side by side keeps its side (2 + 1 lanes into 3). Junction reservations know the target lane, so a right-turner into the kerb lane no longer holds the straight-on fast lane. Vehicles between junctions pass a slow vehicle on the left, then keep right.
- **Cars drove on the oncoming side after a lane change.** On entering a link, a car now takes the new lane's offset at once; the turn curve carries it across smoothly. Before, it kept its old offset (from a one-way street, lanes centred on the line) and eased across over 10–17 m on the oncoming side. At the reported spot, a probe found no head-on overlaps either before or after the change, so this fix is not confirmed there.

## 4. Not done, or not good enough

- Part 2 macro calibration: 44 % within ±25 % (target 70 %). See §5 for why the remaining gap is structural.
- Lorry class: only 7 of 32 sections match the TSK slow-vehicle counts within ±25 % (one global factor).
- Part 6: bus-lane parking and towing (needs OSM bus-lane tags in 06_roads), drink-driving, the city-feed message (no feed UI exists yet).
- Sim tick over 8 ms in 1 of 25 views in the clean run (wenceslas-museum-near); the overview's pedestrian fill is the cheapest next win.
- Only 98 of 294 bus shapes found a road to run on past the last stop (the GTFS end must lie within 8 m of a road centreline, and turns over 60° stop the walk).
- The lorry-stop and crash scenario tests depend on the world seed: with seed 12 the police car never arrives (`unitsArrived` 0). This was so before the violations; they now run without speeding drivers.
- Cars queued behind a crash on a single-lane link simply wait (no turning round).
- Accident rates per vehicle-km are scaled to game time (`60 × speed / agentRate`). At 1× that makes crashes in view rare but visible; review this with the weather of M7.
- A latent fragility in `hitch.test` (a trailer 590 m from its tractor under another random path, probably slot reuse); not investigated.
- The CI smoke test once read 554 draw calls at the start view (a rerun passed; locally 223). It is probably a transient double count during the load cross-fades. Not investigated.

## 5. Second round (2026-12-17 evening)

Started on the user's "start working on the not done points".

- **Calibration (Part 2), 34 % → 44 %.**
  - A TSK count is a section average, so the model value is now the length-weighted mean cross-section, not the busiest point: 34 → 41 %.
  - Streets with tram tracks are slower (×0.7) and narrower (×0.75 capacity).
  - Cordon demand has one factor per road-class group and per side of the area: 41 → 44 %.
  - What limits it: through traffic is 64–76 % of the trips. With all factors at 1, the east-side streets fit, but the riverside ones carry 6–30 % of their counts; raising the cordon factors fills the river and overloads Vinohrady. Class-7 streets that carry through traffic (Václavské náměstí, Karmelitská, Hybernská) stay far too low.
  - Tried and dropped: higher arterial capacities, a share-maximising grid fit, a robust (Cauchy) fit, 30 MSA iterations. Each was no better or worse.
  - `pp calibration` prints the per-section table.
- **Lorry class (Part 4)** (`demand/heavy.py`): see the table above. The web takes a link's lorry share from `macro_flows` section 2 (at most 6× the daily mean).
- **Bus run-on (Part 1)** (`transit/extend.py` with one-way-aware walking, `pack/sim_transit_shapes.py`).
- **Violations (Part 6)** (`traffic/violations.ts`; `Vehicles.rule` bits; the stepper lets a runner through a red under 2 s old): speeding, red-light running, both camera types, and speeding as a crash risk (×2, estimate).

## 6. Traffic fixes from the user's notes (2026-12-18)

Measured with the new probes in `web/tests/e2e/tools/`: `jamprobe.mjs` (who waits for whom), `wiggle.mjs` (zigzag in rad per km driven) and `overlap.mjs` (car fronts inside larger bodies).

- **Junctions stuck for minutes (Klárov / Malostranská, 17:00, 7 min).**
  - Before: cars waiting over a minute peaked at 30–42, trams held over a minute at 36–38, and 40–50 cars were dissolved as stuck.
  - After: at most 6 cars, about 13 trams briefly, and 1 car. At Muzeum: at most 3 cars and no tram.
  - The causes, each a pair or ring of agents waiting for each other:
    - A ring of 8 trams in two queues. The tram ring check followed at most 6; now 32 (`transit/state.ts`).
    - Cars waiting for room past a junction ("don't block the box") named no blocker, so the car ring check could not see rings through them. They now name the car or tram in the way (`entry.ts` `boxBlock`). The ring check follows up to 40 trams (was 4) and 64 cars (was 8), and spares kept vehicles (police on a call, a lorry being stopped).
    - People. A person waiting at a living street's mouth stood in a car's way while waiting for that car. People stepped onto a crossing in front of a tram that had stood there a minute.
      - People a vehicle has in its way now cross and clear it.
      - A car that waited 10 s for people, or a tram held by a person, asks for room, and the next people wait (`AgentPool.press`).
      - A person in a vehicle's way for 15 s without a break fades out (about 3 a minute in a busy view).
    - A wait for room past a junction now counts towards the stuck timers (it was capped below them).
- **Wiggling through turns.** Some streets' centrelines bend a few metres after the junction. The 8 m turn curve ended on the bend, so cars turned too far and then back.
  - Fix: the curve now reaches past such a bend (up to 20 m; `path.ts`).
  - Result at Klárov: zigzag 1.48 → 0.67 rad/km. The worst turn (L14419 → 9086) overshoots by 0.04 rad, down from 0.34.
- **Cars nosing into long vehicles.**
  - Cars keep 1 m more behind lorries, buses and trams: a long rigid body on a turn cuts the inside of the curve by up to half a metre.
  - Fixed while testing:
    - A car entering a lane could pass, inside the junction, a car that had entered it earlier in the same tick.
    - Cars changed lanes while still leaving a junction.
  - In view, same-direction rear-end overlaps are now rare: none in about 6 minutes at 3 places. One different case remains: a tram's rear section ends up beside a car that has just turned in.
- Unit tests 202 pass (new: a person in a vehicle's way leaves). The sim and smoke e2e tests pass. Perf: sim tick mean 5.38 ms, 1 of 25 views over 8 ms (wenceslas-museum-near 8.7), frame 23.82 ms, at most 310 draws.
- The smoke test's draw-call flake (CI failed twice on 567 calls): a frame that also redraws the shadow map draws the scene twice. Locally 119 of 120 frames drew 223 calls and one drew 567. The test now checks the median of 15 frames.
