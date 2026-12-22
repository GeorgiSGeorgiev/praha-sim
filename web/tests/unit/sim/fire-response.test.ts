// A fire answered by traffic (M6 Part 4): the call opens a scene, units come from the posts with the
// lowest travel time with blue lights, the police close the street once help is there, the engines put
// the fire out, the units leave and the street opens again.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { withSquares, type FireData } from '../../../src/sim/data/fire';
import { SERVICE } from '../../../src/sim/emergency/dispatch';
import { FireSystem } from '../../../src/sim/events/fire';
import { KIND } from '../../../src/sim/kinds';
import { REASON } from '../../../src/sim/closures';
import { FLAG_SOURCE, JET_ROW, LADDER_LOWER_S } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';

/** Two houses sharing a wall by the primary road (z = 1000), between x 1000 and 1250. */
function houses(): FireData {
  return withSquares({
    id: Uint32Array.from([500, 501]),
    x: Float32Array.from([1110, 1125]),
    z: Float32Array.from([1018, 1018]),
    height: Float32Array.from([20, 20]),
    area: Float32Array.from([220, 220]),
    flags: Uint8Array.from([1, 1]),
    nbStart: Uint32Array.from([0, 1, 2]),
    nb: Uint32Array.from([1, 0]),
    shared: Float32Array.from([12, 12]),
  });
}

describe('a fire answered by the emergency services', () => {
  it.each([4, 6])('units come by travel time, close the street, put it out and leave (seed %i)', (seed) => {
    const net = grid(8, 250);
    const w = createWorld(seed, { vehicles: 250, peds: 0 }, {}, 1200);
    const traffic = new TrafficSystem();
    void traffic.init(w, 0);
    traffic.setNetwork(net, 250);
    w.window.set({
      poly: [600, 700, 1600, 700, 1600, 1300, 600, 1300],
      camX: 1100,
      camZ: 1000,
      camY: 300,
      draw: 900,
    });
    w.time = Date.UTC(2026, 11, 2, 9, 0);
    w.speed = 1;
    const fire = new FireSystem();
    fire.setData(houses());
    const step = (dt: number) => {
      w.tick++;
      w.dt = dt;
      w.time += dt * 1000;
      traffic.tick(w, dt);
      fire.tick(w, dt);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let k = 0; k < 200; k++) step(0.5);
    const R = traffic.response!;
    R.accidents.rate.fill(0);
    const D = R.scenes.dispatch;
    // the near station is 750 m down the road; the far one 1.5 km away round the corner
    D.setPosts(
      SERVICE.fire,
      [
        { x: 1500, z: 2000, name: 'far' },
        { x: 375, z: 1000, name: 'near' },
      ],
      2,
    );
    D.setPosts(SERVICE.ladder, [{ x: 375, z: 1000, name: 'near' }], 1);
    D.setPosts(SERVICE.ambulance, [{ x: 1750, z: 500, name: 'amb' }], 2);
    R.scenes.police = [{ x: 1250, z: 1500 }];
    fire.onCommand(w, { t: 'fire', id: 500, repairS: 600 });
    const call = w.calls.list[0]!;
    let blueSeen = 0;
    let closedSeen = false;
    const jetKinds = new Set<number>();
    let t = 0;
    const V = traffic.veh!;
    for (; t < 4000 && !call.ended; t += 0.5) {
      step(0.5);
      if (w.tick % 20 === 0) for (let j = 0; j < V.n; j++) if (V.alive[j] && V.blue[j]) blueSeen++;
      if (w.closures.list.some((c) => c.reason === REASON.fire)) closedSeen = true;
      // the working engines and the raised ladder spray (render/fx/spray-layer.ts)
      for (const e of w.events.rows())
        for (let q = 0; q < (e.jets?.length ?? 0); q += JET_ROW)
          if (e.jets![q + 3]) jetKinds.add(e.jets![q + 1]!);
    }
    expect([...jetKinds]).toEqual(expect.arrayContaining([KIND.fireEngine, KIND.ladder]));
    expect(call.answered).toBe(true);
    expect(call.posts.slice(0, 3)).toEqual(['near', 'near', 'near']);
    expect(call.travel[0]).toBeCloseTo(call.bestTravel[0]!, 6);
    expect(call.travel[0]).toBeLessThan(150);
    expect(call.kinds).toContain(KIND.ambulance);
    expect(blueSeen).toBeGreaterThan(0);
    expect(closedSeen).toBe(true);
    expect(call.arrived.every((a) => Number.isFinite(a))).toBe(true);
    expect(call.ended).toBe(true);
    expect(fire.stats().out).toBeGreaterThanOrEqual(1);
    // the scene closes once the ladder is down: the street opens and the call leaves the list
    expect(w.calls.list.length).toBe(1);
    for (let k = 0; k < (LADDER_LOWER_S + 10) * 2; k++) step(0.5);
    expect(w.closures.list.some((c) => c.reason === REASON.fire)).toBe(false);
    expect(w.calls.list.length).toBe(0);
  });
});
