import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { ZONE_OUTSIDE } from '../../../src/sim/lod-window';

describe('the number of cars in the window', () => {
  it.each([1, 5])(
    'stays near what the streets should hold, and in view none is taken away (seed %i)',
    (seed) => {
      const net = grid(8, 250);
      const w = createWorld(seed, { vehicles: 500, peds: 0 }, {}, 3000);
      const sys = new TrafficSystem();
      void sys.init(w, 0);
      sys.setNetwork(net, 500);
      const poly = [850, 850, 1400, 850, 1400, 1150, 850, 1150];
      w.window.set({ poly, camX: 1100, camZ: 1000, camY: 300, draw: 600 });
      w.time = Date.UTC(2026, 11, 2, 9, 0);
      w.speed = 1;
      const L = sys.links!;
      let want = 0;
      for (let l = 0; l < L.n; l++) {
        if (!L.valid[l]) continue;
        const a = L.from[l]!;
        const b = L.to[l]!;
        const inside =
          (w.window.zone(net.nodeX[a]!, net.nodeZ[a]!) !== ZONE_OUTSIDE ? 0.5 : 0) +
          (w.window.zone(net.nodeX[b]!, net.nodeZ[b]!) !== ZONE_OUTSIDE ? 0.5 : 0);
        want += inside * sys.demand!.density(l, 10) * L.length[l]! * L.lanes[l]!;
      }
      let most = 0;
      let least = Infinity;
      const V = sys.veh!;
      for (let k = 0; k < 1500; k++) {
        w.tick++;
        w.dt = 0.5;
        sys.tick(w, 0.5);
        w.agents.endTick(FLAG_SOURCE);
        if (k < 300) continue;
        most = Math.max(most, V.live);
        least = Math.min(least, V.live);
      }
      expect(want).toBeGreaterThan(20);
      expect(most).toBeLessThan(want * 1.6 + 30);
      expect(least).toBeGreaterThan(want * 0.7);
      expect(sys.stats().goneInView).toBe(0);
    },
  );
});
