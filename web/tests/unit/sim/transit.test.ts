import { describe, expect, it } from 'vitest';
import { MODE, type TransitData } from '../../../src/sim/data/transit';
import { distAt, shapePoint, spreadEqualTimes } from '../../../src/sim/transit/timetable';
import { TransitSystem } from '../../../src/sim/transit';
import { createWorld } from '../../../src/sim/world';
import {
  consistOf,
  TRAM_15T,
  TRAM_52T,
  TRAM_T3,
  TRAM_T3_PAIR,
  tramConsist,
} from '../../../src/sim/transit/consists';
import { kindLook } from '../../../src/sim/kinds';
import { FLAG_LEAVING, FLAG_SOURCE, FLAG_UNDERGROUND } from '../../../src/sim/protocol';

/**
 * A synthetic line: stops at x = 0, 400, 800, 1200 on an L-shaped shape (east, then south), one
 * pattern, two profiles (one with equal-minute times), trips on weekdays and on Sunday.
 */
function line(mode: number = MODE.tram): TransitData {
  const sx = new Float32Array([0, 600, 1200, 1200]);
  const sz = new Float32Array([0, 0, 0, 600]);
  const sd = new Float32Array([0, 600, 1200, 1800]);
  const patDist = new Float32Array([0, 400, 800, 1200, 1800]);
  return {
    days: [20261202, 20261205, 20261206],
    routeMode: new Uint8Array([mode]),
    routeColor: new Uint32Array([0xff0000]),
    stopX: new Float32Array([0, 400, 800, 1200, 1200]),
    stopZ: new Float32Array([0, 0, 0, 0, 600]),
    stopFlags: new Uint8Array(5),
    shapeStart: new Uint32Array([0, 4]),
    sx,
    sz,
    sy: new Float32Array([NaN, NaN, NaN, NaN]),
    svf: new Uint8Array(4),
    sd,
    patShape: new Uint16Array([0]),
    patStart: new Uint32Array([0, 5]),
    patStop: new Uint16Array([0, 1, 2, 3, 4]),
    patDist,
    profPattern: new Uint16Array([0, 0]),
    profStart: new Uint32Array([0, 5, 10]),
    // profile 0: 60 s per stop, 20 s dwell; profile 1: stops 1 and 2 in the same minute as stop 0
    arr: new Uint16Array([0, 60, 140, 220, 300, 0, 0, 0, 120, 180]),
    dep: new Uint16Array([0, 80, 160, 240, 300, 0, 0, 0, 120, 180]),
    tripRoute: new Uint16Array([0, 0, 0]),
    tripProfile: new Uint32Array([0, 1, 0]),
    tripStart: new Uint32Array([36000, 36600, 37200]), // 10:00, 10:10, 10:20
    tripDays: new Uint8Array([1, 1, 4]),
    maxDuration: 300,
  };
}

const pt = new Float64Array(5);

describe('timetable accuracy', () => {
  it('holds each vehicle at its stop between arrival and departure (within 3 m)', () => {
    const d = line();
    for (let k = 0; k < 5; k++) {
      const a = d.arr[k]!;
      const b = d.dep[k]!;
      for (let t = a; t <= b; t += 5) {
        shapePoint(d, 0, distAt(d, 0, t), pt);
        expect(Math.hypot(pt[0]! - d.stopX[k]!, pt[2]! - d.stopZ[k]!)).toBeLessThan(3);
      }
    }
  });

  it('moves monotonically along the shape between stops, never past the next one early', () => {
    const d = line();
    let prev = -1;
    for (let t = -60; t <= 330; t += 1) {
      const s = distAt(d, 0, t);
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
      // between dep[k] and arr[k+1] the vehicle is between stop k and stop k+1
      for (let k = 0; k < 4; k++) {
        if (t > d.dep[k]! && t < d.arr[k + 1]!) {
          expect(s).toBeGreaterThan(d.patDist[k]!);
          expect(s).toBeLessThan(d.patDist[k + 1]!);
        }
      }
    }
    expect(distAt(d, 0, -61)).toBeNaN(); // not out yet
    expect(distAt(d, 0, 331)).toBeNaN(); // gone after lingering 30 s
  });

  it('follows the shape round the corner with the right heading', () => {
    const d = line();
    shapePoint(d, 0, 1500, pt);
    expect(pt[0]).toBeCloseTo(1200);
    expect(pt[2]).toBeCloseTo(300);
    expect(pt[3]).toBeCloseTo(Math.PI / 2); // +z
  });

  it('spreads stops published in the same minute by distance, keeping real dwells', () => {
    const d = line();
    expect(spreadEqualTimes(d)).toBeGreaterThan(0);
    // profile 1: stops 1, 2 between 0 s (stop 0) and 120 s (stop 3) by distance: 40 s and 80 s
    expect(Array.from(d.arr.subarray(5, 10))).toEqual([0, 40, 80, 120, 180]);
    expect(Array.from(d.dep.subarray(0, 5))).toEqual([0, 80, 160, 240, 300]); // profile 0 untouched
    let prev = -1;
    for (let t = 0; t <= 180; t += 2) {
      const s = distAt(d, 1, t);
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
  });
});

describe('transit system', () => {
  // Wednesday 2026-12-02, Prague is UTC+1
  const at = (h: number, m: number, s = 0) => Date.UTC(2026, 11, 2, h - 1, m, s);

  function world(mode: number = MODE.tram) {
    const w = createWorld(1, { vehicles: 10, peds: 10 }, {}, 200);
    const sys = new TransitSystem();
    void sys.init(w, 0);
    sys.setData(line(mode));
    w.speed = 1;
    // the camera sees the whole line
    w.window.set({
      poly: [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000],
      camX: 0,
      camZ: 0,
      camY: 300,
      draw: 9000,
    });
    return { w, sys };
  }

  it('tracks trips everywhere but gives agents only to trips near the camera', () => {
    const { w, sys } = world();
    w.window.set({
      poly: [9000, 9000, 9100, 9000, 9100, 9100, 9000, 9100],
      camX: 9050,
      camZ: 9050,
      camY: 300,
      draw: 200,
    });
    w.time = at(10, 2);
    sys.tick(w);
    expect(sys.stats().trips).toBe(1);
    expect(w.agents.live).toBe(0);
    // the camera comes back: the trip gets its sections, dissolving in since they are in view
    w.window.set({
      poly: [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000],
      camX: 0,
      camZ: 0,
      camY: 300,
      draw: 9000,
    });
    sys.tick(w);
    expect(w.agents.live).toBe(tramConsist(0).kinds.length);
    expect(w.agents.flags[0]! & FLAG_SOURCE).toBeTruthy();
  });

  it('shows weekday trips with their tram sections that dissolve in at the first stop', () => {
    const { w, sys } = world();
    w.time = at(9, 59, 30); // 30 s before the 10:00 departure
    sys.tick(w);
    expect(sys.stats().trips).toBe(1);
    const cons = tramConsist(0);
    expect(w.agents.live).toBe(cons.kinds.length);
    expect(w.agents.flags[0]! & FLAG_SOURCE).toBeTruthy();
    // the front section's centre sits half a section behind the stop
    expect(w.agents.pos[0]).toBeCloseTo(-kindLook(cons.kinds[0]!).length / 2, 1);
  });

  it('keeps the sections coupled through the corner: each one starts a gap behind the one ahead', () => {
    for (const want of [TRAM_15T, TRAM_52T, TRAM_T3_PAIR]) {
      // the first trip index that runs this tram type, alone on weekdays at 10:00
      let t = 0;
      while (tramConsist(t) !== want) t++;
      const { w, sys } = world();
      const d = line();
      const days = new Uint8Array(t + 1).fill(4);
      days[t] = 1;
      sys.setData({
        ...d,
        tripRoute: new Uint16Array(t + 1),
        tripProfile: new Uint32Array(t + 1),
        tripStart: new Uint32Array(t + 1).fill(36000),
        tripDays: days,
      });
      const n = want.kinds.length;
      const F = new Float64Array(5);
      const R = new Float64Array(5);
      // just past the stop at the corner (x = 1200, the shape turns from east to south): over these
      // seconds the vehicle straddles the corner
      let straddled = 0;
      for (let sec = 0; sec <= 8; sec++) {
        w.time = at(10, 4, sec);
        sys.tick(w);
        expect(w.agents.live).toBe(n);
        const trip = (sys.query(w) as { trips: number[][] }).trips[0]!;
        let front = trip[2]! - trip[5]!; // timetable front minus the queueing lag
        const hs = new Set<number>();
        for (let k = 0; k < n; k++) {
          // both ends of the body on the track: the section hangs on the chord between them
          const L = kindLook(want.kinds[k]!).length;
          shapePoint(d, 0, front, F);
          shapePoint(d, 0, front - L, R);
          expect(w.agents.pos[k * 4]).toBeCloseTo((F[0]! + R[0]!) / 2, 3);
          expect(w.agents.pos[k * 4 + 2]).toBeCloseTo((F[2]! + R[2]!) / 2, 3);
          expect(w.agents.pos[k * 4 + 3]).toBeCloseTo(Math.atan2(F[2]! - R[2]!, F[0]! - R[0]!), 3);
          hs.add(Math.round(w.agents.pos[k * 4 + 3]! * 100));
          front -= L + want.gap; // the next body starts a coupler gap behind this one's rear end
        }
        if (hs.size > 1) straddled++;
      }
      expect(straddled).toBeGreaterThan(0);
    }
  });

  it('runs the three Prague tram types by fleet share, the T3 alone or as a coupled pair', () => {
    const count = new Map<unknown, number>();
    for (let t = 0; t < 4000; t++) {
      const c = tramConsist(t);
      count.set(c, (count.get(c) ?? 0) + 1);
    }
    const share = (c: unknown) => (count.get(c) ?? 0) / 4000;
    expect(share(TRAM_T3) + share(TRAM_T3_PAIR)).toBeCloseTo(379 / 662, 1);
    expect(share(TRAM_15T)).toBeCloseTo(249 / 662, 1);
    expect(share(TRAM_52T)).toBeGreaterThan(0.02);
    expect(share(TRAM_T3_PAIR)).toBeGreaterThan(0.15);
    // the same trip always gets the same tram; other modes have one vehicle each
    expect(tramConsist(17)).toBe(tramConsist(17));
    expect(consistOf(MODE.metro, 3, 1).kinds).toHaveLength(5);
  });

  it('removes a trip after its last stop with a dissolve, and skips trips of other days', () => {
    const { w, sys } = world();
    w.time = at(10, 4);
    sys.tick(w);
    expect(sys.stats().trips).toBe(1);
    w.time = at(10, 5, 31); // last arrival 10:05:00 + 30 s linger
    sys.tick(w);
    expect(sys.stats().trips).toBe(0);
    expect(w.agents.flags[0]! & FLAG_LEAVING).toBeTruthy();
    w.time = at(10, 21); // the 10:20 trip runs only on Sundays
    sys.tick(w);
    expect(sys.stats().trips).toBe(0);
  });

  it('draws a metro train as five cars', () => {
    const { w, sys } = world(MODE.metro);
    w.time = at(10, 2);
    sys.tick(w);
    expect(w.agents.live).toBe(5);
    // underground comes from the shape data (the pipeline flags metro shapes), not from the mode
    expect(w.agents.flags[0]! & FLAG_UNDERGROUND).toBe(0);
  });
});
