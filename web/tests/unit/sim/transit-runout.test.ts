// Past its last stop a bus or tram drives on along the rest of its line at a street's pace (user 2026-12-25, bug 3:
// two parts of the code took turns, one stopping what the other set off; it crept at 6 cm/s, a queue behind it).
import { expect, it } from 'vitest';
import { MODE, type TransitData } from '../../../src/sim/data/transit';
import { TransitSystem } from '../../../src/sim/transit';
import { createWorld } from '../../../src/sim/world';

/** One bus line of 1000 m along x whose last stop is at 400 m. */
const LINE: TransitData = {
  days: [20261202, 20261205, 20261206],
  routeMode: new Uint8Array([MODE.bus]),
  routeColor: new Uint32Array([0xff0000]),
  stopX: new Float32Array([0, 400]),
  stopZ: new Float32Array(2),
  stopFlags: new Uint8Array(2),
  shapeStart: new Uint32Array([0, 2]),
  sx: new Float32Array([0, 1000]),
  sz: new Float32Array(2),
  sy: new Float32Array([NaN, NaN]),
  svf: new Uint8Array(2),
  sd: new Float32Array([0, 1000]),
  patShape: new Uint16Array([0]),
  patStart: new Uint32Array([0, 2]),
  patStop: new Uint16Array([0, 1]),
  patDist: new Float32Array([0, 400]),
  profPattern: new Uint16Array([0]),
  profStart: new Uint32Array([0, 2]),
  arr: new Uint16Array([0, 60]),
  dep: new Uint16Array([0, 60]),
  tripRoute: new Uint16Array([0]),
  tripProfile: new Uint32Array([0]),
  tripStart: new Uint32Array([36000]), // 10:00
  tripDays: new Uint8Array([1]),
  maxDuration: 60,
};

it('drives out along the rest of its line after its last stop, not at a crawl', () => {
  const w = createWorld(1, { vehicles: 20, peds: 0 }, {}, 60);
  const sys = new TransitSystem();
  void sys.init(w, 0);
  sys.setData(LINE);
  w.window.set({
    poly: [-100, -300, 1100, -300, 1100, 300, -100, 300],
    camX: 500,
    camZ: 0,
    camY: 200,
    draw: 900,
  });
  w.speed = 1 / 60;
  w.dt = 0.1;
  w.time = Date.UTC(2026, 11, 2, 9, 0, 20); // 10:00:20
  const x: number[] = [];
  for (let k = 0; k < 1800; k++) {
    w.time += 100;
    w.tick++;
    w.obstacles.rebuild();
    sys.tick(w);
    const s = w.agents.id.findIndex((id) => id > 0);
    if (s >= 0) x.push(w.agents.pos[s * 4]!);
  }
  const stopped = x.findIndex((v) => v > 393 - 12);
  expect(stopped).toBeGreaterThan(0);
  // within 100 s of its last stop (30 s of them at it) it is well on its way
  expect(x[Math.min(stopped + 1000, x.length - 1)]!).toBeGreaterThan(600);
});
