// The police stop a car and cannot get through to it: they stand in the queue behind it, and it waited for them
// for ever (user 2026-12-25, bug 3; found in half an hour of rush hour at Florenc).
import { expect, it } from 'vitest';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { SCENE_STOP } from '../../../src/sim/traffic/scene-types';
import { createWorld } from '../../../src/sim/world';
import { grid } from './grid';

it('a stopped car drives on after some minutes when the police stay stuck on their way', () => {
  const w = createWorld(1, { vehicles: 500, peds: 0 }, {}, 3000);
  const sys = new TrafficSystem();
  void sys.init(w, 0);
  sys.setNetwork(grid(8, 250), 500);
  w.window.set({
    poly: [850, 850, 1150, 850, 1150, 1150, 850, 1150],
    camX: 1000,
    camZ: 1000,
    camY: 300,
    draw: 600,
  });
  w.time = Date.UTC(2026, 11, 2, 9, 0);
  w.speed = 1;
  w.dt = 0.5;
  const step = (): void => {
    w.tick++;
    sys.tick(w, 0.5);
    w.agents.endTick(FLAG_SOURCE);
  };
  for (let k = 0; k < 60; k++) step();
  const R = sys.response!;
  R.accidents.rate.fill(0);
  R.violations.speedingP = R.violations.redRunP = 0;
  R.scenes.police = [{ x: 1000, z: 1600 }];
  const V = sys.veh!;
  let i = -1;
  for (let k = 0; k < 400 && i < 0; k++) {
    step();
    for (let j = 0; j < V.n; j++) {
      const o = V.slot[j]! * 4;
      if (!V.alive[j] || V.v[j]! < 3 || V.s[j]! > 100) continue;
      if (Math.hypot(w.agents.pos[o]! - 1000, w.agents.pos[o + 2]! - 1000) < 120) i = j;
    }
  }
  expect(i).toBeGreaterThanOrEqual(0);
  const t0 = sys['stepper']!.t;
  const sc = R.scenes.open(w, V, sys['window']!, SCENE_STOP, [i], t0);
  const slot = V.slot[i]!;
  // (the police stand still as soon as they are on the street, as in a queue)
  let stood = 0;
  const tick = R.scenes.tick.bind(R.scenes);
  R.scenes.tick = (...a) => {
    for (const u of sc.units)
      if (u.vi >= 0 && V.alive[u.vi]) {
        V.v[u.vi] = 0;
        V.stopT[u.vi] = stood += w.dt;
      }
    tick(...a);
  };
  let ended = -1;
  for (let k = 0; k < 2400 && ended < 0; k++) {
    step();
    if (!R.scenes.list.includes(sc)) ended = sys['stepper']!.t - t0;
  }
  expect(stood).toBeGreaterThan(60);
  expect(sc.units[0]!.arrived).toBeNaN();
  expect(ended).toBeGreaterThan(200);
  expect(ended).toBeLessThan(700);
  expect(V.slot[i]).toBe(slot);
  expect(V.hold[i]).toBe(Infinity);
});
