import { describe, expect, it } from 'vitest';
import { MODE, type TransitData } from '../../../src/sim/data/transit';
import { TransitSystem } from '../../../src/sim/transit';
import { createWorld } from '../../../src/sim/world';
import { CLOSE_TRAM, REASON } from '../../../src/sim/closures';
import { FLAG_SOURCE } from '../../../src/sim/protocol';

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
    w.speed = 1;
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
