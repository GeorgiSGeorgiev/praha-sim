import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { SPEEDER_V0F } from '../../../src/sim/traffic/violations';
import { RULE_SPEEDER } from '../../../src/sim/traffic/vehicles';

describe('violations', () => {
  it('speeders drive over the limit and the cameras fine them; red-light runners go through fresh reds', () => {
    const w = createWorld(5, { vehicles: 400, peds: 0 }, {}, 2000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(grid(), 400);
    w.window.set({
      poly: [400, 400, 600, 400, 600, 600, 400, 600],
      camX: 500,
      camZ: 500,
      camY: 400,
      draw: 600,
    });
    w.time = Date.UTC(2026, 11, 2, 8, 0);
    w.speed = 1;
    const step = () => {
      w.tick++;
      w.dt = 0.1;
      sys.tick(w, 0.1);
      w.agents.endTick(FLAG_SOURCE);
    };
    step();
    const R = sys.response!;
    R.accidents.rate.fill(0);
    // every driver speeds and runs fresh reds; a speed camera on the primary road (z = 500), a
    // red-light camera at its signalled centre junction
    R.violations.setData({ speeding: 1, red_light_run: 1 }, [
      { id: 'a', type: 'speed_camera', x: 375, z: 500, name: 'a' },
      { id: 'b', type: 'red_light_camera', x: 500, z: 500, name: 'b' },
    ]);
    const V = sys.veh!;
    for (let k = 0; k < 3000; k++) {
      step();
      for (let i = 0; i < V.n; i++)
        if (V.alive[i] && V.rule[i]! & RULE_SPEEDER) expect(V.v0f[i]).toBeGreaterThanOrEqual(SPEEDER_V0F);
    }
    const s = R.violations.stats();
    expect(s.cameras).toBe(2);
    expect(s.speeders).toBeGreaterThan(20);
    expect(s.cameraPasses).toBeGreaterThan(5);
    expect(s.speedFines).toBeGreaterThan(0);
    expect(s.redRuns).toBeGreaterThan(0);
    expect(s.redLightFines).toBeGreaterThan(0);
  });
});
