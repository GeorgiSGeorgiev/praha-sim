// Signal heads stand beside the road (M6b Part 2, user 2026-12-18: "traffic lights directly on the road
// and cars drive through them"): each car head at its approach's stop line on the right kerb, and no
// head on any carriageway.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { LightsSystem } from '../../../src/sim/lights';
import type { PedSystem } from '../../../src/sim/peds';
import type { TransitSystem } from '../../../src/sim/transit';
import { TrafficSystem } from '../../../src/sim/traffic';
import { inCarriageway } from '../../../src/sim/traffic/carriageway';
import { createWorld } from '../../../src/sim/world';

describe('signal heads', () => {
  it('stand off every carriageway, near their stop line', () => {
    const net = grid(4, 250);
    const w = createWorld(1, { vehicles: 50, peds: 0 }, {}, 400);
    const traffic = new TrafficSystem();
    void traffic.init(w, 0);
    traffic.setNetwork(net, 50);
    w.window.set({ poly: [0, 0, 1000, 0, 1000, 1000, 0, 1000], camX: 500, camZ: 500, camY: 300, draw: 900 });
    const peds = { xsig: null, data: null } as unknown as PedSystem;
    const transit = { data: null, rail: null } as unknown as TransitSystem;
    const lights = new LightsSystem(traffic, peds, transit);
    lights.init(w, 0);
    for (let k = 0; k < 20; k++) {
      w.tick++;
      w.dt = 0.1;
      traffic.tick(w, 0.1);
      lights.tick(w);
    }
    const q = { heads: lights.query(w), skipped: lights.skipped };
    const L = traffic.links!;
    // the signalled centre node (500, 500) has four approaches
    expect(q.heads.length).toBe(4);
    expect(q.skipped).toBe(0);
    for (const [, x, z] of q.heads) {
      expect(inCarriageway(net, L, x!, z!, 0.25)).toBe(false);
      // beside the road near the junction, not in the crossing street's middle
      const d = Math.hypot(x! - 500, z! - 500);
      expect(d).toBeGreaterThan(5);
      expect(d).toBeLessThan(25);
    }
  });
});
