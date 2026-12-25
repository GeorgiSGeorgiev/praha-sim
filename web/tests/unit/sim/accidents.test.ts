import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_LEAVING, FLAG_SOURCE, FLAG_WRECK } from '../../../src/sim/protocol';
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
  // seeds 4, 13 and 14 failed before 2026-12-18 (cars stood behind the crash in its lane, a
  // starved left-turner held the queue the police were in); a 16-seed sweep passes
  it.each([3, 4, 14])(
    'a crash on the busiest link blocks its lane, traffic goes round, the police and tow truck come and clear it (seed %i)',
    (seed) => {
      const net = grid(8, 250);
      const w = createWorld(seed, { vehicles: 500, peds: 0 }, {}, 3000);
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
      // crash on the busiest link in view, so the closure has a baseline whatever the seed
      const Ls = sys.links!;
      let busy = -1;
      for (let l = 0; l < Ls.n; l++) {
        const mx = (net.nodeX[Ls.from[l]!]! + net.nodeX[Ls.to[l]!]!) / 2;
        const mz = (net.nodeZ[Ls.from[l]!]! + net.nodeZ[Ls.to[l]!]!) / 2;
        if (mx < 870 || mx > 1130 || mz < 870 || mz > 1130) continue;
        if (busy < 0 || into[l]! > into[busy]!) busy = l;
      }
      // (at a car moving along it: the link's middle is also the opposite direction's)
      const V0 = sys.veh!;
      let at = -1;
      for (let k = 0; k < 60 && at < 0; k++) {
        step();
        for (let i = 0; i < V0.n && at < 0; i++) {
          const s = V0.s[i]!;
          if (V0.alive[i] && V0.link[i] === busy && V0.v[i]! > 3 && s > 15 && s < Ls.length[busy]! - 15)
            at = i;
        }
      }
      const o = V0.slot[at]! * 4;
      sys.onCommand(w, { t: 'accident', x: w.agents.pos[o]!, z: w.agents.pos[o + 2]! });
      // (a real pair is looked for up to 60 s, and takes up to 12 s to meet: accidents.ts, impact.ts)
      for (let k = 0; k < 720 && !R.scenes.list.length; k++) step();
      expect(R.scenes.list.length).toBe(1);
      const sc = R.scenes.list[0]!;
      const win = (sys as unknown as { window: TrafficWindow }).window;
      const V = sys.veh!;
      const dead = (win as unknown as { dead: Uint8Array }).dead;
      expect(dead[sc.l]! & 2).toBe(2);
      // two vehicles, and they touch
      expect(sc.vis.length).toBe(2);
      const [pa, pb] = sc.slots.map((s) => w.agents.pos.slice(s * 4, s * 4 + 4));
      const apart = Math.hypot(pa![0]! - pb![0]!, pa![2]! - pb![2]!);
      expect(apart).toBeLessThan((V.len[sc.vis[0]!]! + V.len[sc.vis[1]!]!) / 2 + 0.6);
      expect(sc.slots.every((s) => (w.agents.flags[s]! & FLAG_WRECK) === FLAG_WRECK)).toBe(true);
      const crashed = sc.slots.map((s) => w.agents.id[s]!);
      // vehicles on the crash link now, and those that drive into it later (only with no other way on)
      const before = new Set<number>();
      for (let i = 0; i < V.n; i++)
        if (V.alive[i] && V.link[i] === sc.l) before.add(w.agents.id[V.slot[i]!]!);
      const entered = new Set<number>();
      let policeSeen = false;
      let firstGone = false;
      let securedAt = NaN;
      for (let k = 0; k < 1700 && R.scenes.list.length; k++) {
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
        for (const i of sc.vis) expect(V.v[i]!).toBe(0);
        // one car goes, then the other, each on its own truck; the lane is shut until then
        if (sc.vis.length === 1) firstGone = true;
        if (R.scenes.list.length) expect(dead[sc.l]! & 2).toBe(2);
        if (!R.scenes.list.length) {
          securedAt = sys['stepper']!.t;
          expect(dead[sc.l]! & 2).toBe(0);
        }
      }
      expect(policeSeen).toBe(true); // a police car drove there
      expect(R.scenes.unitsArrived).toBe(3);
      expect(firstGone).toBe(true);
      expect(R.scenes.loads.loaded).toBe(2);
      expect(Number.isNaN(securedAt)).toBe(false);
      expect(R.scenes.list.length).toBe(0); // the tow truck loaded the cars
      // while closed, few turned in (those already committed to the turn) against 300 s before
      expect(into[sc.l]!).toBeGreaterThan(4);
      expect(entered.size).toBeLessThanOrEqual(into[sc.l]! / 4);
      // gone with the trucks, or fading out with them (these drive out in the traffic, queues and lights too)
      const there = (id: number): boolean => w.agents.id.slice(0, w.agents.count).includes(id);
      for (let k = 0; k < 1000 && crashed.some(there); k++) step();
      for (const id of crashed) {
        const s = [...w.agents.id.slice(0, w.agents.count)].indexOf(id);
        expect(s < 0 || (w.agents.flags[s]! & FLAG_LEAVING) !== 0).toBe(true);
      }
      expect(R.scenes.lastResponse).toBeLessThan(600);
    },
  );
});
