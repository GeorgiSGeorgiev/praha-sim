import { REAL_TIME } from '../../../src/core/clock';
import { describe, expect, it } from 'vitest';
import { MODE, type TransitData } from '../../../src/sim/data/transit';
import { distAt, shapePoint, spreadEqualTimes } from '../../../src/sim/transit/timetable';
import { TransitSystem } from '../../../src/sim/transit';
import { createWorld } from '../../../src/sim/world';
import {
  consistOf,
  TRAM_15T,
  TRAM_52T,
  TRAM_14T,
  TRAM_T6_PAIR,
  TRAM_T3,
  TRAM_T3_PAIR,
  tramConsist,
} from '../../../src/sim/transit/consists';
import { KIND, kindLook } from '../../../src/sim/kinds';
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
    w.speed = REAL_TIME; // (the timetable clock is the game clock)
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

  it('tells which trams leave their stop in a moment, and none on the way or at the end', () => {
    const { w, sys } = world();
    const at = (s: number): number[] => {
      w.time = Date.parse('2026-12-02T10:00:00+01:00') + s * 1000;
      for (let i = 0; i < 3; i++) sys.tick(w);
      return sys.leaving(w);
    };
    // trip 0 stands at its second stop from 60 to 80 s
    expect(at(65)).toEqual([]);
    const [id, left] = at(75);
    expect(id).toBeGreaterThan(0);
    expect(left).toBeGreaterThan(3);
    expect(left).toBeLessThan(6);
    expect(at(110)).toEqual([]);
    expect(at(303)).toEqual([]);
  });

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
    for (const want of [TRAM_15T, TRAM_52T, TRAM_T3_PAIR, TRAM_14T, TRAM_T6_PAIR]) {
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

  it('runs the Prague tram types by fleet share, the T3 alone or as a coupled pair', () => {
    const count = new Map<unknown, number>();
    for (let t = 0; t < 4000; t++) {
      const c = tramConsist(t);
      count.set(c, (count.get(c) ?? 0) + 1);
    }
    const share = (c: unknown) => (count.get(c) ?? 0) / 4000;
    expect(share(TRAM_T3) + share(TRAM_T3_PAIR)).toBeCloseTo(379 / 717, 1);
    expect(share(TRAM_15T)).toBeCloseTo(249 / 717, 1);
    expect(share(TRAM_52T)).toBeGreaterThan(0.02);
    expect(share(TRAM_14T)).toBeCloseTo(55 / 717, 1);
    expect(share(TRAM_T6_PAIR)).toBeGreaterThan(0.002);
    expect(share(TRAM_T6_PAIR)).toBeLessThan(0.015);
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
  it('stops behind a car on its track and waits, never moving backwards, then drives on', () => {
    const { w, sys } = world();
    // a car standing on the track 200 m from the first stop (heading east, like the tram)
    const car = w.agents.spawn(1, KIND.car, 0);
    w.agents.set(car, 200, 0, 0, 0);
    const carRear = 200 - kindLook(KIND.car).length / 2;
    // the tram's head section is the first slot after the car's
    const front = () => w.agents.pos[(car + 1) * 4]! + kindLook(w.agents.kind[car + 1]!).length / 2;
    w.time = at(10, 0);
    let last = -Infinity;
    let maxFront = -Infinity;
    for (let i = 0; i < 15; i++) {
      w.time += 6000; // a 10 Hz tick at clock speed (90 game s: within the 120 s wait)
      w.obstacles.rebuild();
      sys.tick(w);
      const f = front();
      expect(f).toBeGreaterThanOrEqual(last - 1e-6);
      last = f;
      maxFront = Math.max(maxFront, f);
    }
    // it waited short of the car with the clear gap (3 m) and did not pass it
    expect(maxFront).toBeLessThanOrEqual(carRear - 3 + 0.01);
    expect(maxFront).toBeGreaterThan(carRear - 10);
    expect(sys.stats().held).toBe(1);
    // the car leaves: the tram moves on without a jump back
    w.agents.despawn(car, false);
    w.obstacles.rebuild();
    w.time += 6000;
    sys.tick(w);
    expect(front()).toBeGreaterThan(last);
  });

  it('never deadlocks a follower whose track claim ran past the tram ahead (Národní, 2026-12-21)', () => {
    // the leader is trip 1 (09:59), the follower trip 0 (10:00): the follower has the lower key, so the
    // ring rule (lowest key goes) picked it, and it could not pass the leader's body
    const d = line();
    d.tripProfile[1] = 0;
    d.tripStart[1] = 35940;
    const w = createWorld(1, { vehicles: 10, peds: 10 }, {}, 200);
    const sys = new TransitSystem();
    void sys.init(w, 0);
    sys.setData(d);
    w.speed = REAL_TIME; // (the timetable clock is the game clock)
    w.window.set({
      poly: [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000],
      camX: 0,
      camZ: 0,
      camY: 300,
      draw: 9000,
    });
    const car = w.agents.spawn(1, KIND.car, 0);
    w.agents.set(car, 600, 0, 0, 0);
    // the leader's claims are lost for a while (the claims table was full in a busy view): the
    // follower's claim then covered the track ahead of the leader
    const claims = (sys as unknown as { claims: { claim: (...a: number[]) => number; found: number } })
      .claims;
    const real = claims.claim.bind(claims);
    let drop = true;
    claims.claim = (dd: number, shape: number, key: number, from: number, reach: number, now: number) => {
      if (drop && key === 2) {
        claims.found = -1;
        return Infinity;
      }
      return real(dd, shape, key, from, reach, now);
    };
    w.time = at(10, 0);
    for (let i = 0; i < 20; i++) {
      w.time += 6000;
      w.obstacles.rebuild();
      sys.tick(w);
    }
    const leaderX = () => {
      const rows = (sys.query(w) as { trips: number[][] }).trips;
      const r = rows.find((q) => q[0] === 1)!;
      return r[2]! - r[5]!; // drawn front: timetable distance minus lag
    };
    drop = false;
    w.agents.despawn(car, false);
    const x0 = leaderX();
    for (let i = 0; i < 5; i++) {
      w.time += 6000;
      w.obstacles.rebuild();
      sys.tick(w);
    }
    expect(leaderX()).toBeGreaterThan(x0 + 20);
  });

  it('stops for a car crossing its track', () => {
    const { w, sys } = world();
    const car = w.agents.spawn(1, KIND.car, 0);
    w.agents.set(car, 150, 0, 0, Math.PI / 2); // across the track
    w.time = at(10, 0);
    let maxFront = -Infinity;
    for (let i = 0; i < 15; i++) {
      w.time += 6000;
      w.obstacles.rebuild();
      sys.tick(w);
      const head = car + 1;
      maxFront = Math.max(maxFront, w.agents.pos[head * 4]! + kindLook(w.agents.kind[head]!).length / 2);
    }
    expect(maxFront).toBeLessThan(150 - kindLook(KIND.car).width / 2);
    expect(maxFront).toBeGreaterThan(130);
  });
  it('never drives through a car that stands against it, however long; one it only grazes it passes', () => {
    // (after 20 s it did: at (800, 36), M9)
    const past = (side: number): boolean => {
      const { w, sys } = world();
      const car = w.agents.spawn(1, KIND.car, 0);
      w.agents.set(car, 150, 0, side, Math.PI);
      w.time = at(10, 0);
      w.dt = 0.1;
      for (let i = 0; i < 700; i++) {
        w.tick++;
        w.time += 200;
        w.obstacles.rebuild();
        sys.tick(w);
        if (w.agents.pos[(car + 1) * 4]! > 150) return true;
      }
      return false;
    };
    const reach = (kindLook(KIND.car).width + kindLook(KIND.tramT3).width) / 2;
    expect(past(0)).toBe(false);
    expect(past(reach - 0.5)).toBe(false);
    expect(past(reach - 0.12)).toBe(true);
    expect(past(reach + 1)).toBe(true);
  });

  it('runs on to its last stop when held up past the end of its timetable, then leaves', () => {
    const { w, sys } = world();
    // a car on the last leg (south from x = 1200), heading the same way
    const car = w.agents.spawn(1, KIND.car, 0);
    w.agents.set(car, 1200, 0, 300, Math.PI / 2);
    const head = car + 1;
    w.time = at(10, 3);
    for (let i = 0; i < 25; i++) {
      w.time += 6000;
      w.obstacles.rebuild();
      sys.tick(w);
    }
    // 10:05:30: the timetable has ended (last arrival 10:05:00 + 30 s), the tram waits behind the car
    expect(w.agents.pos[head * 4 + 2]!).toBeLessThan(300);
    w.agents.despawn(car, false);
    w.time += 6000;
    w.obstacles.rebuild();
    sys.tick(w);
    expect(sys.stats().trips).toBe(1);
    expect(w.agents.flags[head]! & FLAG_LEAVING).toBe(0);
    let z = w.agents.pos[head * 4 + 2]!;
    for (let i = 0; i < 30 && sys.stats().trips; i++) {
      w.time += 6000;
      w.obstacles.rebuild();
      sys.tick(w);
      if (sys.stats().trips) {
        expect(w.agents.pos[head * 4 + 2]!).toBeGreaterThanOrEqual(z - 1e-6);
        z = w.agents.pos[head * 4 + 2]!;
      }
    }
    // it reached the last stop (the shape ends at z = 600) and then left
    expect(z + kindLook(w.agents.kind[head]!).length / 2).toBeGreaterThan(590);
    expect(sys.stats().trips).toBe(0);
    expect(w.agents.flags[head]! & FLAG_LEAVING).toBeTruthy();
  });
});
