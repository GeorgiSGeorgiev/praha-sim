import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { KIND } from '../../../src/sim/kinds';
import { SWEEP_V0F } from '../../../src/sim/traffic/utility';

describe('service vehicles', () => {
  it('garbage trucks stop at the kerb to empty bins and go on; sweepers crawl', () => {
    const w = createWorld(4, { vehicles: 300, peds: 0 }, {}, 2000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(grid(), 300);
    w.window.set({ poly: [0, 0, 1000, 0, 1000, 1000, 0, 1000], camX: 500, camZ: 500, camY: 600, draw: 900 });
    w.time = Date.UTC(2026, 11, 2, 8, 0);
    w.speed = 1;
    const step = () => {
      w.tick++;
      w.dt = 0.5;
      sys.tick(w, 0.5);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let k = 0; k < 20; k++) step();
    sys.response!.accidents.rate.fill(0);
    // side streets (x = 250, 750) run north–south; one lane each way
    for (const [x, z] of <[number, number][]>[
      [250, 120],
      [750, 120],
      [250, 620],
    ])
      sys.onCommand(w, { t: 'spawn', kind: KIND.garbage, x, z });
    sys.onCommand(w, { t: 'spawn', kind: KIND.sweeper, x: 750, z: 620 });
    const V = sys.veh!;
    let stood = 0;
    let sweeper = false;
    for (let k = 0; k < 1200; k++) {
      step();
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i]) continue;
        if (V.kind[i] === KIND.garbage && V.hold[i] !== Infinity && V.v[i]! < 0.3) stood++;
        if (V.kind[i] === KIND.sweeper) {
          sweeper = true;
          expect(V.v0f[i]).toBeCloseTo(SWEEP_V0F);
        }
      }
    }
    const U = sys.response!.utility;
    expect(U.binStops).toBeGreaterThan(2);
    expect(stood).toBeGreaterThan(40); // ticks standing at bins (half a second each)
    expect(sweeper).toBe(true);
  });
});
