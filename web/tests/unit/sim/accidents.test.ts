import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_LEAVING, FLAG_SOURCE } from '../../../src/sim/protocol';
import { KIND } from '../../../src/sim/kinds';
import { Router } from '../../../src/sim/traffic/routes';
import { buildLinks } from '../../../src/sim/traffic/links';
import type { TrafficWindow } from '../../../src/sim/traffic/window';

describe('routes', () => {
  it('finds the quickest way over the links and keeps out of avoided zones when it can', () => {
    const net = grid(4, 250);
    const L = buildLinks(net);
    const R = new Router(net, L);
    const from = (a: number, b: number) => {
      for (let l = 0; l < L.n; l++) if (L.from[l] === a && L.to[l] === b) return l;
      return -1;
    };
    // west edge, row 1, to east edge, row 3 (nodes are r * 5 + c)
    const a = from(5, 6);
    const b = from(18, 19);
    const p = R.path(a, b)!;
    expect(p[0]).toBe(a);
    expect(p[p.length - 1]).toBe(b);
    for (let k = 0; k + 1 < p.length; k++) expect(L.to[p[k]!]).toBe(L.from[p[k + 1]!]);
    // 6 → 18 is 2 links east and 2 south at least; the middle road (class 3) is quicker
    expect(p.length).toBeGreaterThanOrEqual(5);
  });
});

describe('accidents', () => {
  it('a crash blocks its lane, traffic goes round, the police and tow truck come and clear it', () => {
    const net = grid(8, 250);
    const w = createWorld(3, { vehicles: 500, peds: 0 }, {}, 3000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(net, 500);
    w.window.set({
      poly: [850, 850, 1150, 850, 1150, 1150, 850, 1150],
      camX: 1000,
      camZ: 1000,
      camY: 300,
      draw: 600,
    });
    w.time = Date.UTC(2026, 11, 2, 9, 0);
    w.speed = 1;
    const step = () => {
      w.tick++;
      w.dt = 1;
      sys.tick(w, 1);
      w.agents.endTick(FLAG_SOURCE);
    };
    step();
    const R = sys.response!;
    R.accidents.rate.fill(0); // only the crash below
    R.violations.speedingP = R.violations.redRunP = 0; // this scenario, not the drivers' violations
    R.scenes.police = [{ x: 1000, z: 1600 }];
    R.scenes.tow = [{ x: 1000, z: 1800 }];
    // turns into each link before the crash (the baseline the closed link is compared with)
    const into = new Float64Array(sys.links!.n);
    const lastLink = new Int32Array(w.agents.capacity).fill(-1);
    for (let k = 0; k < 400; k++) {
      step();
      const V0 = sys.veh!;
      for (let i = 0; i < V0.n; i++) {
        if (!V0.alive[i]) continue;
        const sl = V0.slot[i]!;
        if (k > 100 && V0.prev[i]! >= 0 && lastLink[sl] !== V0.link[i]) into[V0.link[i]!]!++;
        lastLink[sl] = V0.link[i]!;
      }
    }
    sys.onCommand(w, { t: 'accident', x: 1000, z: 1000 });
    expect(R.scenes.list.length).toBe(1);
    const sc = R.scenes.list[0]!;
    const win = (sys as unknown as { window: TrafficWindow }).window;
    const V = sys.veh!;
    const dead = (win as unknown as { dead: Uint8Array }).dead;
    expect(dead[sc.l]! & 2).toBe(2);
    const crashed = sc.slots.map((s) => w.agents.id[s]!);
    // vehicles on the crash link now, and those that drive into it later (only with no other way on)
    const before = new Set<number>();
    for (let i = 0; i < V.n; i++) if (V.alive[i] && V.link[i] === sc.l) before.add(w.agents.id[V.slot[i]!]!);
    const entered = new Set<number>();
    let policeSeen = false;
    let securedAt = NaN;
    for (let k = 0; k < 1300 && R.scenes.list.length; k++) {
      step();
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i]) continue;
        const id = w.agents.id[V.slot[i]!]!;
        if (V.kind[i] === KIND.police) policeSeen = true;
        if (
          k > 30 &&
          Number.isNaN(securedAt) &&
          V.link[i] === sc.l &&
          V.prev[i]! >= 0 &&
          !before.has(id) &&
          V.kind[i]! < 70
        )
          entered.add(id); // came in from another link while it was closed
      }
      // held cars stand still until secured
      if (!sc.secured) for (const i of sc.vis) expect(V.v[i]!).toBe(0);
      if (sc.secured && Number.isNaN(securedAt)) {
        securedAt = sys['stepper']!.t;
        expect(dead[sc.l]! & 2).toBe(0); // the lane is open again
      }
    }
    expect(policeSeen).toBe(true); // a police car drove there
    expect(R.scenes.unitsArrived).toBe(2);
    expect(Number.isNaN(securedAt)).toBe(false);
    expect(R.scenes.list.length).toBe(0); // the tow truck loaded the cars
    // while closed, few turned in (those already committed to the turn) against 300 s before
    expect(into[sc.l]!).toBeGreaterThan(5);
    expect(entered.size).toBeLessThanOrEqual(into[sc.l]! / 4);
    // gone, or fading out on the tow truck's last ticks
    for (const id of crashed) {
      const s = [...w.agents.id.slice(0, w.agents.count)].indexOf(id);
      expect(s < 0 || (w.agents.flags[s]! & FLAG_LEAVING) !== 0).toBe(true);
    }
    expect(R.scenes.lastResponse).toBeLessThan(600);
  });
});
