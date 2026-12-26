import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { CLOSE_CAR, REASON } from '../../../src/sim/closures';
import { KIND } from '../../../src/sim/kinds';
import { EDGE_ONEWAY } from '../../../src/sim/data/network';
import { CLOSED_STOP_M } from '../../../src/sim/traffic/closed';

function setup(seed: number, oneWay = -1) {
  const net = grid(8, 250);
  if (oneWay >= 0) net.edgeFlags[oneWay] = net.edgeFlags[oneWay]! | EDGE_ONEWAY;
  const w = createWorld(seed, { vehicles: 500, peds: 0 }, {}, 3000);
  const sys = new TrafficSystem();
  void sys.init(w, 0);
  sys.setNetwork(net, 500);
  w.window.set({
    poly: [850, 850, 1400, 850, 1400, 1150, 850, 1150],
    camX: 1100,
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
  return { net, w, sys, step };
}

describe('closures', () => {
  it.each([3, 7])(
    'a closed street: nothing turns in, and the cars on it turn round and leave (seed %i)',
    (seed) => {
      const { w, sys, step } = setup(seed);
      for (let k = 0; k < 400; k++) step();
      const R = sys.response!;
      R.accidents.rate.fill(0);
      R.violations.speedingP = R.violations.redRunP = 0;
      // a band across the street between (1000, 1000) and (1250, 1000), both directions
      w.closures.add(REASON.police, CLOSE_CAR, [1150, 990, 1150, 1010], 5, 0);
      step();
      const C = sys.closed!;
      const L = sys.links!;
      const closed: number[] = [];
      for (let l = 0; l < L.n; l++) if (C.b0[l] !== Infinity) closed.push(l);
      expect(closed.length).toBe(2);
      const V = sys.veh!;
      // the cars short of the stretch now that can still stop before it (they must turn round)
      const before = new Map<number, number>();
      let able = 0; // (short enough to turn round there)
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i] || !closed.includes(V.link[i]!)) continue;
        // (closed.ts stops cars CLOSED_STOP_M short of it; one nearer, or that cannot stop there any
        // more braking hard, is already as good as in it and drives out)
        if (V.s[i]! + (V.v[i]! * V.v[i]!) / (2 * 6) < C.b0[V.link[i]!]! - CLOSED_STOP_M + 0.5)
          before.set(w.agents.id[V.slot[i]!]!, V.link[i]!);
        if (before.has(w.agents.id[V.slot[i]!]!) && C.mayTurn(V.link[i]!, V.len[i]!)) able++;
      }
      let entered = 0;
      let crossed = 0;
      const seenOn = new Map<number, number>();
      for (let k = 0; k < 240; k++) {
        step();
        for (let i = 0; i < V.n; i++) {
          if (!V.alive[i]) continue;
          const l = V.link[i]!;
          const id = w.agents.id[V.slot[i]!]!;
          if (!closed.includes(l)) continue;
          // came in from another link after the first few seconds
          if (k > 10 && !before.has(id) && !seenOn.has(id) && V.s[i]! < 30) {
            entered++;
            entered++;
          }
          seenOn.set(id, l);
          // nobody drives through the closed stretch from short of it (a car that turned round is on
          // the reverse link, past the stretch there)
          if (before.get(id) === l && V.s[i]! > C.b0[l]! && V.s[i]! - V.len[i]! < C.b1[l]!) crossed++;
          expect(Number.isNaN(V.s[i]!)).toBe(false);
        }
      }
      expect(crossed).toBe(0);
      expect(entered).toBeLessThanOrEqual(1);
      // after 2 minutes none of those that can turn round here is still waiting short of the closed
      // stretch (a longer vehicle waits for the street to open: patient.ts)
      let still = 0;
      for (let i = 0; i < V.n; i++)
        if (
          V.alive[i] &&
          C.mayTurn(V.link[i]!, V.len[i]!) &&
          before.get(w.agents.id[V.slot[i]!]!) === V.link[i]
        )
          still++;
      expect(still).toBe(0);
      if (able > 0) expect(sys.stats().uturns).toBeGreaterThan(0);
      // lifted: the street is open again
      w.closures.remove(w.closures.list[0]!.id);
      step();
      for (const l of closed) expect(C.b0[l]).toBe(Infinity);
    },
  );

  it.each([3, 7, 9])(
    'a replacement bus drives round the closed street from stop to stop (seed %i)',
    (seed) => {
      const { w, sys, step } = setup(seed);
      for (let k = 0; k < 200; k++) step();
      // the street from (1000, 1000) to (1250, 1000) closed to everything; stops at its two ends
      w.closures.add(REASON.waterMain, CLOSE_CAR, [1100, 1000, 1150, 1000], 8, 0);
      w.closures.askBus(1010, 1000, 1240, 1000);
      let busOnClosed = 0;
      const C = sys.closed!;
      for (let k = 0; k < 900 && !sys.stats().busesArrived; k++) {
        step();
        const V = sys.veh!;
        for (let i = 0; i < V.n; i++) {
          if (!V.alive[i] || V.kind[i] !== KIND.bus) continue;
          const l = V.link[i]!;
          if (C.b0[l] !== Infinity && V.s[i]! > C.b0[l]! && V.s[i]! < C.b1[l]!) busOnClosed++;
        }
      }
      const st = sys.stats();
      expect(st.busesSpawned).toBe(1);
      expect(st.busesArrived).toBe(1);
      expect(busOnClosed).toBe(0);
    },
  );

  it.each([3, 4, 7, 11])(
    'a closed one-way street: the cars short of the closure are waved back out (seed %i)',
    (seed) => {
      // the one-way street from (1250, 1000) north to (1250, 1250)
      const g = grid(8, 250);
      let e = -1;
      for (let k = 0; k < g.edgeFrom.length; k++) {
        const a = g.edgeFrom[k]!;
        const b = g.edgeTo[k]!;
        if (g.nodeX[a] === 1250 && g.nodeZ[a] === 1000 && g.nodeX[b] === 1250 && g.nodeZ[b] === 1250) e = k;
      }
      const { w, sys, step } = setup(seed, e);
      for (let k = 0; k < 400; k++) step();
      const R = sys.response!;
      R.accidents.rate.fill(0);
      R.violations.speedingP = R.violations.redRunP = 0;
      const l = 2 * e;
      expect(sys.links!.valid[l + 1]).toBe(0);
      // two cars on it, well short of where it will be closed
      for (let k = 0; k < 20 && (sys.stats().spawnedByEditor ?? 0) < 2; k++) {
        sys.onCommand(w, {
          t: 'spawn',
          kind: KIND.car,
          x: 1251,
          z: 1040 + 50 * (sys.stats().spawnedByEditor ?? 0),
        });
        step();
      }
      w.closures.add(REASON.waterMain, CLOSE_CAR, [1240, 1220, 1260, 1220], 5, 0);
      step();
      const V = sys.veh!;
      const C = sys.closed!;
      const ids = new Set<number>();
      for (let i = 0; i < V.n; i++)
        if (V.alive[i] && V.link[i] === l && V.s[i]! < C.b0[l]! - 20) ids.add(w.agents.id[V.slot[i]!]!);
      let crossed = 0;
      // 80 s: over 12 seeds up to three cars still waited their turn after 40 s, none after 80 s
      for (let k = 0; k < 800; k++) {
        step();
        for (let i = 0; i < V.n; i++)
          if (V.alive[i] && V.link[i] === l && V.s[i]! > C.b0[l]! + 1 && ids.has(w.agents.id[V.slot[i]!]!))
            crossed++;
      }
      let still = 0;
      for (let i = 0; i < V.n; i++) if (V.alive[i] && V.link[i] === l && V.s[i]! < C.b0[l]!) still++;
      expect(crossed).toBe(0);
      expect(still).toBe(0);
      expect(ids.size).toBeGreaterThan(0);
      // (waved out, or gone unseen: patient.ts)
      expect(sys.stats().wavedBack! + sys.stats().leftUnseen!).toBeGreaterThan(0);
    },
  );
});
