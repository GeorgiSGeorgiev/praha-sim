import { REAL_TIME } from '../../../src/core/clock';
import { describe, expect, it } from 'vitest';
import { MODE, type TransitData } from '../../../src/sim/data/transit';
import { TransitSystem } from '../../../src/sim/transit';
import { createWorld } from '../../../src/sim/world';
import { CLOSE_TRAM, REASON } from '../../../src/sim/closures';
import { EVENT, FLAG_SOURCE } from '../../../src/sim/protocol';
import { KIND } from '../../../src/sim/kinds';

/** One tram line east along z = 0: stops at x = 0, 400, 800, 1200, 1600; 100 s between stops. */
function line(): TransitData {
  return {
    days: [20261202, 20261205, 20261206],
    routeMode: new Uint8Array([MODE.tram]),
    routeColor: new Uint32Array([0xff0000]),
    stopX: new Float32Array([0, 400, 800, 1200, 1600]),
    stopZ: new Float32Array(5),
    stopFlags: new Uint8Array(5),
    shapeStart: new Uint32Array([0, 3]),
    sx: new Float32Array([0, 800, 1600]),
    sz: new Float32Array(3),
    sy: new Float32Array([NaN, NaN, NaN]),
    svf: new Uint8Array(3),
    sd: new Float32Array([0, 800, 1600]),
    patShape: new Uint16Array([0]),
    patStart: new Uint32Array([0, 5]),
    patStop: new Uint16Array([0, 1, 2, 3, 4]),
    patDist: new Float32Array([0, 400, 800, 1200, 1600]),
    profPattern: new Uint16Array([0]),
    profStart: new Uint32Array([0, 5]),
    arr: new Uint16Array([0, 80, 180, 280, 380]),
    dep: new Uint16Array([0, 100, 200, 300, 380]),
    tripRoute: new Uint16Array([0, 0]),
    tripProfile: new Uint32Array([0, 0]),
    tripStart: new Uint32Array([36000, 36300]), // 10:00, 10:05
    tripDays: new Uint8Array([1, 1]),
    maxDuration: 380,
  };
}

describe('trams at a closure (M6 part 2)', () => {
  const at = (h: number, m: number, s = 0) => Date.UTC(2026, 11, 2, h - 1, m, s);

  it('holds at the last stop before the closed stretch, never enters it, then ends and asks for a bus', () => {
    const w = createWorld(1, { vehicles: 10, peds: 10 }, {}, 200);
    const sys = new TransitSystem();
    void sys.init(w, 0);
    sys.setData(line());
    w.speed = REAL_TIME; // (the timetable clock is the game clock)
    w.window.set({
      poly: [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000],
      camX: 0,
      camZ: 0,
      camY: 300,
      draw: 9000,
    });
    const id = w.closures.add(REASON.waterMain, CLOSE_TRAM, [1000, -20, 1000, 20], 6, 0);
    let maxX = -Infinity;
    let heldAt = NaN;
    w.time = at(9, 59, 50);
    for (let k = 0; k < 900; k++) {
      w.time += 1000;
      w.tick++;
      sys.tick(w);
      for (let s = 0; s < w.agents.count; s++)
        if (w.agents.id[s]) maxX = Math.max(maxX, w.agents.pos[s * 4]!);
      if (k === 400) heldAt = maxX;
      w.agents.endTick(FLAG_SOURCE);
    }
    const st = sys.stats();
    expect(st.closedShapes).toBe(1);
    // the front stays at the stop at x = 800 (sections are drawn by their centres, behind the front)
    expect(maxX).toBeLessThan(801);
    expect(heldAt).toBeGreaterThan(760);
    expect(st.replaced).toBe(2);
    expect(st.busesAsked).toBeGreaterThan(0);
    expect(w.closures.busAsks.slice(0, 4)).toEqual([800, 0, 1200, 0]);
    w.closures.remove(id);
    w.tick++;
    sys.tick(w);
    expect(sys.stats().closedShapes).toBe(0);
  });
});

describe('a street given to a march (M9 part 13)', () => {
  // it stopped dead in the middle of a junction, and nobody got out of the closed street
  for (const [name, reason, goesOn] of [
    ['a march: a tram past its last stop drives through', REASON.demonstration, true],
    ['a burst main: it stands', REASON.waterMain, false],
  ] as const)
    it(name, () => {
      const w = createWorld(1, { vehicles: 10, peds: 10 }, {}, 200);
      const sys = new TransitSystem();
      void sys.init(w, 0);
      sys.setData(line());
      w.speed = REAL_TIME;
      w.window.set({
        poly: [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000],
        camX: 0,
        camZ: 0,
        camY: 300,
        draw: 9000,
      });
      w.time = Date.UTC(2026, 11, 2, 8, 59, 50);
      let shut = false;
      let maxX = -Infinity;
      for (let k = 0; k < 400; k++) {
        w.time += 1000;
        w.tick++;
        sys.tick(w);
        maxX = -Infinity;
        for (let s = 0; s < w.agents.count; s++)
          if (w.agents.id[s]) maxX = Math.max(maxX, w.agents.pos[s * 4]!);
        w.agents.endTick(FLAG_SOURCE);
        if (!shut && maxX > 850) {
          shut = true;
          w.closures.add(reason, CLOSE_TRAM, [1000, -20, 1000, 20], 6, 0);
        }
        if (shut && maxX > 1100) break;
      }
      expect(shut).toBe(true);
      expect(maxX > 1100).toBe(goesOn);
    });
});

describe('a tram breaks down (M6 part 6)', () => {
  const at = (h: number, m: number, s = 0) => Date.UTC(2026, 11, 2, h - 1, m, s);

  it('stops where it is, the tram behind holds, the line is diverted, then it is towed off', () => {
    const w = createWorld(1, { vehicles: 10, peds: 10 }, {}, 200);
    const sys = new TransitSystem();
    void sys.init(w, 0);
    sys.setData(line());
    w.speed = REAL_TIME; // (the timetable clock is the game clock)
    w.window.set({
      poly: [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000],
      camX: 0,
      camZ: 0,
      camY: 300,
      draw: 9000,
    });
    // the first tram leaves at 10:00; it breaks down at about 10:01:40 near x = 500
    w.time = at(9, 59, 50);
    const front = () => {
      let maxX = -Infinity;
      for (let s = 0; s < w.agents.count; s++)
        if (w.agents.id[s]) maxX = Math.max(maxX, w.agents.pos[s * 4]!);
      return maxX;
    };
    const step = () => {
      w.time += 1000;
      w.tick++;
      sys.tick(w);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let k = 0; k < 115; k++) step();
    const x0 = front();
    expect(x0).toBeGreaterThan(350);
    sys.onCommand(w, { t: 'tramBreakdown', x: x0, z: 0, divertS: 120, clearS: 400 });
    expect(sys.breakdown.active).toBe(true);
    expect(w.events.list().some((e) => e.kind === EVENT.tramBreakdown)).toBe(true);
    for (let k = 0; k < 150; k++) step();
    // it has not moved; after divertS the track is closed at it
    expect(front()).toBeLessThan(x0 + 2);
    expect(w.closures.list.some((c) => c.reason === REASON.breakdown)).toBe(true);
    // the tram behind (10:05) has caught up with it and holds behind it
    for (let k = 0; k < 240; k++) step();
    expect(front()).toBeLessThan(x0 + 2);
    let n = 0;
    for (let s = 0; s < w.agents.count; s++) if (w.agents.id[s]) n++;
    expect(n).toBe(2);
    // then the recovery tram comes, couples up and pulls it away; the track opens as they go
    let came = false;
    let far = 0;
    for (let k = 0; k < 400 && sys.breakdown.active; k++) {
      step();
      for (let s = 0; s < w.agents.count; s++)
        if (w.agents.id[s] && w.agents.kind[s] === KIND.tramTow) came = true;
      if (sys.breakdown.recovery.phase === 3) {
        far = Math.max(far, sys.breakdown.s);
        expect(w.closures.list.some((c) => c.reason === REASON.breakdown)).toBe(false);
      }
    }
    expect(came).toBe(true);
    expect(far).toBeGreaterThan(x0 + 100);
    expect(sys.stats().brokenTowed).toBe(1);
    // the breakdown is over, the closure lifted, the row gone
    expect(sys.breakdown.active).toBe(false);
    expect(sys.stats().brokenCleared).toBe(1);
    expect(w.closures.list.some((c) => c.reason === REASON.breakdown)).toBe(false);
    expect(w.events.list().some((e) => e.kind === EVENT.tramBreakdown)).toBe(false);
  });
});
