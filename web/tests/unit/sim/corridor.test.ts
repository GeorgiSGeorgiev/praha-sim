import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { KIND } from '../../../src/sim/kinds';
import { aside } from '../../../src/sim/traffic/corridor';

/** The test grid's primary road (two lanes each way) along z = 1000, a signal at (1000, 1000). */
function setup(seed: number) {
  const net = grid(8, 250);
  const w = createWorld(seed, { vehicles: 700, peds: 0 }, {}, 3000);
  const sys = new TrafficSystem();
  void sys.init(w, 0);
  sys.setNetwork(net, 700);
  w.window.set({
    poly: [450, 850, 1550, 850, 1550, 1150, 450, 1150],
    camX: 1000,
    camZ: 1000,
    camY: 300,
    draw: 900,
  });
  w.time = Date.UTC(2026, 11, 2, 7, 0); // 8:00 Prague, the morning peak
  w.speed = 1;
  const step = () => {
    w.tick++;
    w.dt = 0.5;
    sys.tick(w, 0.5);
    w.agents.endTick(FLAG_SOURCE);
  };
  return { w, sys, step };
}

/** The link of edge (a → b) in that direction. */
function linkOf(sys: TrafficSystem, ax: number, az: number, bx: number, bz: number): number {
  const L = sys.links!;
  const net = sys.net!;
  for (let l = 0; l < L.n; l++) {
    if (!L.valid[l]) continue;
    const f = L.from[l]!;
    const t = L.to[l]!;
    if (net.nodeX[f] === ax && net.nodeZ[f] === az && net.nodeX[t] === bx && net.nodeZ[t] === bz) return l;
  }
  return -1;
}

describe('the emergency corridor (M6 part 3)', () => {
  it.each([3, 5, 8])('a police car on a call passes the queue on the primary road (seed %i)', (seed) => {
    const { w, sys, step } = setup(seed);
    for (let k = 0; k < 600; k++) step();
    const R = sys.response!;
    R.accidents.rate.fill(0);
    R.violations.speedingP = R.violations.redRunP = 0;
    const a = linkOf(sys, 500, 1000, 750, 1000);
    const b = linkOf(sys, 1250, 1000, 1500, 1000);
    const route = R.router.path(a, b)!;
    expect(route.length).toBe(4);
    const V = sys.veh!;
    let i = -1;
    for (let k = 0; k < 40 && i < 0; k++) {
      const n = V.n;
      sys.onCommand(w, { t: 'spawn', kind: KIND.police, x: 520, z: 1001 });
      if (V.n > n || (sys.stats().spawnedByEditor ?? 0) > 0) {
        for (let j = 0; j < V.n; j++) if (V.alive[j] && V.kind[j] === KIND.police && V.link[j] === a) i = j;
      }
      if (i < 0) step();
    }
    expect(i).toBeGreaterThanOrEqual(0);
    const slot = V.slot[i]!;
    const id = w.agents.id[slot]!;
    V.blue[i] = 1;
    R.scenes.routes.set(slot, route);
    sys['window']!.routes = R.scenes.routes;
    let t0 = NaN;
    let t1 = NaN;
    let maxMarked = 0;
    let crawlers = 0;
    for (let k = 0; k < 400 && Number.isNaN(t1); k++) {
      step();
      if (!V.alive[i] || w.agents.id[slot] !== id) break;
      maxMarked = Math.max(maxMarked, sys.stats().makingWay ?? 0);
      const l = V.link[i]!;
      const s = V.s[i]!;
      // 750 → 1250 along the road
      const x =
        l === a ? 500 + s : l === route[1]! ? 750 + s : l === route[2]! ? 1000 + s : l === b ? 1250 + s : NaN;
      if (Number.isNaN(t0) && x >= 750) t0 = k * 0.5;
      if (Number.isNaN(t1) && x >= 1250) t1 = k * 0.5;
      for (let j = 0; j < V.n; j++) if (V.alive[j] && aside(V, j, w.tick) && V.v[j]! < 3) crawlers++;
    }
    const free = 500 / (50 / 3.6);
    expect(t1 - t0).toBeLessThan(2 * free);
    expect(maxMarked).toBeGreaterThan(0);
    expect(crawlers).toBeGreaterThan(0);
  });
});
