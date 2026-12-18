// Cars whose only way on is closed from its start (M6b Part 2, user 2026-12-18: "why are cars driving
// into the floodwater?"): they stop short of the junction and turn round instead of driving in.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { CLOSE_CAR, REASON } from '../../../src/sim/closures';
import { NEXT_BACK_M } from '../../../src/sim/traffic/closed';

describe('a junction whose ways on are all closed', () => {
  it.each([3, 8])('is not driven into; the cars turn round before it (seed %i)', (seed) => {
    const net = grid(8, 250);
    const w = createWorld(seed, { vehicles: 500, peds: 0 }, {}, 3000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(net, 500);
    w.window.set({
      poly: [700, 850, 1200, 850, 1200, 1150, 700, 1150],
      camX: 950,
      camZ: 1000,
      camY: 300,
      draw: 600,
    });
    w.time = Date.UTC(2026, 11, 2, 9, 0);
    w.speed = 1;
    const step = () => {
      w.tick++;
      w.dt = 0.5;
      sys.tick(w, 0.5);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let k = 0; k < 400; k++) step();
    const R = sys.response!;
    R.accidents.rate.fill(0);
    R.violations.speedingP = R.violations.redRunP = 0;
    // the starts of the streets leaving node (1000, 1000) east, north and south
    w.closures.add(REASON.flood, CLOSE_CAR, [1005, 990, 1005, 1010], 3, 0);
    w.closures.add(REASON.flood, CLOSE_CAR, [990, 995, 1010, 995], 3, 0);
    w.closures.add(REASON.flood, CLOSE_CAR, [990, 1005, 1010, 1005], 3, 0);
    step();
    const C = sys.closed!;
    const L = sys.links!;
    const startClosed: number[] = [];
    for (let l = 0; l < L.n; l++) if (L.valid[l] && C.closedAtStart(l)) startClosed.push(l);
    expect(startClosed.length).toBeGreaterThanOrEqual(3);
    const V = sys.veh!;
    const onAt = new Set<number>();
    // on them now, or already past the point to stop for them (inside NEXT_BACK_M of the node)
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const l = V.link[i]!;
      const late = L.to[l] === L.from[startClosed[0]!] && L.length[l]! - V.s[i]! < NEXT_BACK_M + 1;
      if (startClosed.includes(l) || late) onAt.add(w.agents.id[V.slot[i]!]!);
    }
    let entered = 0;
    const u0 = C.uturns + C.wavedBack;
    for (let k = 0; k < 300; k++) {
      step();
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i] || !startClosed.includes(V.link[i]!)) continue;
        const id = w.agents.id[V.slot[i]!]!;
        // (a car that turned round short of the junction ends on one of them beyond its closed start)
        if (!onAt.has(id) && V.s[i]! < 5 && V.kind[i]! < 70) {
          entered++;
          onAt.add(id);
        }
      }
    }
    expect(entered).toBe(0);
    expect(C.uturns + C.wavedBack - u0).toBeGreaterThan(0);
  });
});
