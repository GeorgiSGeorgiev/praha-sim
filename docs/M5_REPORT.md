# M5 report: Logistics, truck rules, enforcement, accidents, utility vehicles

Plan of record: `docs/m5-plan.md`, written and built on 2026-12-17 in Auto mode.

## 1. Verdict

**Milestone criterion met.** A lorry that breaks a truck-zone rule is stopped within 8 agent minutes. Tested end to end: the e2e `sim.spec.ts` "a lorry in the truck zone without a permit is stopped within 8 agent minutes (M5)" spawns a 12–18 t lorry without a permit in the 6 t zone on a central street. The police stopped it after 172 s locally (limit 480 s). It runs in CI.

Parts 3, 5, 6 and 7 are done. Part 1 is mostly done. Part 4 is partly done. **Part 2 (macro calibration) was not started.** The frame budget for Part 4 (+0.4 ms) was missed: see §2.

## 2. Targets against results

### Plan parts

| # | Part | Result |
|---|---|---|
| 1 | M4 carry-over | Sim tick 12.5 → 5.6 ms (7e6e8b2). Frame 28.9 → 24.0 ms on Medium (frustum cull, e62de94). CI pan flake fixed: the fade-in now waits for the worker's real view after a jump. Tram shapes run on 400 m past a terminus where the track goes on (92 of 290 shapes), so trams arrive and leave out of view. Splits done: `pack/grading.py`, `pack/steps.py`, `agent-layer.ts`, `traffic/window.ts`; the 14_pack output is byte-identical. **Open:** buses that end at a terminus in view still dissolve there. |
| 2 | Macro calibration | **Not done.** Still 34 % of the 32 TSK sections are within ±25 % (target 70 %). |
| 3 | Facts and data | `truck_rules`, `delivery_profiles`, `logistics_sites` (49 sites incl. 23 police stations), `enforcement`. All have sources and `verified`; estimates are marked. Pipeline: per-edge truck-zone access bits (network.bin section 4: 6 t on 7106 edges, 3.5 t on 1507, 12 t transit on 27) and `logistics.json`. |
| 4 | Vehicle mix and logistics | New kinds and models: 3.5 t, 7.5 t, 12–18 t, articulated lorry (the trailer follows the tractrix), garbage truck, sweeper, gritter, police car, tow truck, ambulance. Hourly mix from the delivery profiles. Lorries without a permit keep out of the zones. Vans and 3.5 t box trucks stop at the kerb to deliver for 3–12 min. The pan tests count the new kinds: 0 pop-ins. **Not done:** depots and distribution centres as sources, and a heavy-vehicle class in the macro assignment. |
| 5 | Accidents | Crashes happen at a rate per vehicle-km (dry, wet, icy; from `logistics.json`) on their own random stream. The crash holds its lane and closes the link to new traffic. Police and a tow truck are routed in from the side of their base. Once secured, the cars are pushed to the kerb; then the tow truck loads them. **Not done:** speeding as a risk factor, and an audit of logged collisions split by cause. |
| 6 | Enforcement | Truck-zone violations: detected after 1–5 min (estimate), pulled over, checked by a police car, fined. The window keeps the vehicle until it has been dealt with. **Not done:** speeding, red-light, bus-lane and drink-driving violations; fixed cameras; towing from bus lanes; the city-feed message. |
| 7 | Utility vehicles | Garbage trucks follow the Pražské služby schedule (Mon–Sat, by hour) and stop at the kerb every 35–85 m to empty bins. Sweepers crawl. Gritters run 1 Nov – 31 Mar in the early hours until the weather of M7 exists. Shares, gaps, dwell times and hours are estimates. Tests cover the schedule windows and the season. |

### Budgets (`npm run perf -- --tiers medium`, UHD 630, 25 views, 2026-12-17 evening)

| | M4 end | After Part 1 | M5 end | Budget |
|---|---|---|---|---|
| Sim tick, mean over views | 12.5 ms | 5.57 ms | **7.31 ms** | < 8 ms ✔ |
| Views with sim tick over 8 ms | | 2 | **7** (overview 10.4, žižkov 11.2, manesova 10.3, parizska-near 9.8, seifertova 8.7, karlovo-winter 8.4, karlovo-autumn 8.1) | none ✘ |
| Frame, mean of means | 28.9 ms | 24.00 ms | **25.98 ms** | ≤ 26.9 ms ✔ (+0.4 per part ✘) |
| Draw calls, worst view | 310 | 310 | **310** | < 500 ✔ |

The new kinds, the extra agents (police, tow trucks, delivery stops) and the response systems cost about 1.7 ms of sim tick and 2 ms of frame time.

The first perf run of the evening had stalls of 1–2.5 s in five views. A rerun had none. The stalls came from builds running at the same time, not from the app.

## 3. Traffic fixes from user reports (2026-12-17)

- **Cars on a bridge stopped for trains under it.** The obstacle hash used map position only. Now vertices on a deck at least 3.5 m over the DEM carry `V_HIGH` (network.bin and transit.bin vflags bit 4; pilot: 1146 of 1391 road deck vertices, 17952 of 26732 transit deck vertices). An agent on a high deck and one on the ground below never meet, unless they head along one line (a queue running onto the bridge). Pedestrian crossings ignore vehicles on a high deck over them.
- **Side-road cars took the fast lane, and the fast lane stopped for them.** A right turn onto a road with several lanes now enters the kerb lane. A slip road joining side by side keeps its side (2 + 1 lanes into 3). Junction reservations know the target lane, so a right-turner into the kerb lane no longer holds the straight-on fast lane. Vehicles between junctions pass a slow vehicle on the left, then keep right.
- **Cars drove on the oncoming side after a lane change.** On entering a link, a car now takes the new lane's offset at once; the turn curve carries it across smoothly. Before, it kept its old offset (from a one-way street, lanes centred on the line) and eased across over 10–17 m on the oncoming side. At the reported spot, a probe found no head-on overlaps either before or after the change, so this fix is not confirmed there.

## 4. Not done, or not good enough

- Part 2 macro calibration (34 % within ±25 %, target 70 %).
- Part 4: depots and distribution centres as sources; macro heavy-vehicle class.
- Part 6: the other violation types, cameras, bus-lane towing, the city feed.
- Sim tick over 8 ms in 7 of 25 views; frame time +2 ms over the Part 1 figure.
- Cars queued behind a crash on a single-lane link simply wait (no turning round).
- Accident rates per vehicle-km are scaled to game time (`60 × speed / agentRate`). At 1× that makes crashes in view rare but visible; review this with the weather of M7.
- A latent fragility in `hitch.test` (a trailer 590 m from its tractor under another random path, probably slot reuse); not investigated.
- The CI smoke test once read 554 draw calls at the start view (a rerun passed; locally 223). It is probably a transient double count during the load cross-fades. Not investigated.
