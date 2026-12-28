// Benches are used, one person a place, and nobody walks through one (user 2026-12-28).
import { describe, expect, it } from 'vitest';
import { SPOT, type PedData } from '../../../src/sim/data/peds';
import { ARCH, POSE } from '../../../src/sim/peds/archetypes';
import { seatGroups } from '../../../src/sim/peds/seat-places';
import { Seats } from '../../../src/sim/peds/seats';
import { Solids } from '../../../src/sim/peds/solids';
import { Walkers } from '../../../src/sim/peds/walkers';
import { buildLinks } from '../../../src/sim/traffic/links';
import { Rng } from '../../../src/core/rng';

/** One straight walkway along x, with a bench 3 m south of it that looks north (to the way) or south. */
function setup(a: number, picnic = false) {
  const net = {
    nodeX: Float32Array.of(0, 60),
    nodeZ: Float32Array.of(0, 0),
    nodeFlags: new Uint8Array(2),
    nodeId: Uint32Array.of(0, 1),
    edgeId: Uint32Array.of(0),
    edgeFrom: Uint32Array.of(0),
    edgeTo: Uint32Array.of(1),
    edgeCls: Uint8Array.of(2),
    edgeFlags: new Uint8Array(1),
    speed: Float32Array.of(1.4),
    lanesFwd: Uint8Array.of(1),
    lanesBwd: Uint8Array.of(1),
    length: Float32Array.of(60),
    vertStart: Uint32Array.of(0, 2),
    vx: Float32Array.of(0, 60),
    vz: Float32Array.of(0, 0),
    vy: Float32Array.of(NaN, NaN),
    vflags: new Uint8Array(2),
  };
  const d = {
    net,
    side: new Float32Array(1),
    width: Float32Array.of(2),
    walkFlags: new Uint8Array(1),
    spotX: Float32Array.of(30),
    spotZ: Float32Array.of(3),
    spotKind: Uint8Array.of(SPOT.bench),
    spotWeight: Uint8Array.of(10),
    spotEdge: Uint32Array.of(0),
    spotS: Float32Array.of(30),
  } as unknown as PedData;
  const P = new Walkers(8);
  const seats = new Seats(
    seatGroups(
      picnic ? { benches: [], picnics: [[30, 3, a, 3]] } : { benches: [[30, 3, 0, a, 0, 1.8, 0]] },
      null,
    ),
    d,
    buildLinks(net as never),
    8,
  );
  seats.setTime(6, 14);
  const solids = new Solids({ version: 1, lines: [[30, 1, 292, 30, 0, 16, 0, 0]] });
  const pos = new Float32Array(32);
  const w = {
    rng: new Rng(3),
    weather: { seating: 1 },
    window: { hidden: () => false },
    agents: { flags: new Uint8Array(8), set: (s: number, ...v: number[]) => pos.set(v, 4 * s) },
  };
  const come = (x: number): number => {
    const i = P.add();
    P.slot[i] = i;
    P.arch[i] = ARCH.tourist;
    P.v[i] = 1.3;
    P.pace[i] = 1;
    P.dispX[i] = x;
    P.dispZ[i] = 0;
    P.placed[i] = 1;
    return i;
  };
  return { P, seats, solids, w, come };
}

describe.each([
  ['to the way', -Math.PI / 2],
  ['away from it', Math.PI / 2],
])('a bench that looks %s', (_, a) => {
  it('three sit side by side, a fourth goes on; they walk round it and get up again', () => {
    const { P, seats, solids, w, come } = setup(a);
    expect(seats.n).toBe(2 + 1);
    const who = [come(29), come(31), come(30)];
    for (const i of who) expect(seats.take(w as never, P, i, 0, 60)).toBe(true);
    expect(seats.take(w as never, P, come(30), 0, 60)).toBe(false);
    let deepest = 0;
    let step = 0;
    for (let t = 0; t < 500; t++)
      for (const i of who) {
        const [x, z] = [P.dispX[i]!, P.dispZ[i]!];
        const sits = P.pose[i] === POSE.sit;
        seats.place(w as never, P, i, 0.1, false, solids);
        step = Math.max(step, Math.hypot(P.dispX[i]! - x, P.dispZ[i]! - z));
        if (!sits && seats.stage[i] === 1)
          deepest = Math.max(deepest, solids.depth(P.dispX[i]!, P.dispZ[i]!));
      }
    expect(seats.sitting).toBe(3);
    expect(deepest).toBeLessThan(0.02);
    expect(step).toBeLessThan(0.3); // nobody jumps
    const xs = who.map((i) => P.dispX[i]!).sort((p, q) => p - q);
    expect(Math.min(xs[1]! - xs[0]!, xs[2]! - xs[1]!)).toBeGreaterThan(0.5);
    for (const i of who) {
      expect(Math.cos(P.dispH[i]! - a)).toBeGreaterThan(0.99);
      expect(P.timer[i]).toBe(60);
      seats.rise(P, i);
    }
    for (let t = 0; t < 30; t++) for (const i of who) seats.place(w as never, P, i, 0.1, false, solids);
    expect(seats.sitting).toBe(0);
    expect(seats.free(0)).toBe(true);
    expect(P.timer[who[0]!]).toBeLessThan(0.01);
  });
});

it('nobody sits down in the rain, few in winter or at night', () => {
  const { P, seats, w, come } = setup(-Math.PI / 2);
  const i = come(30);
  const share = (seating: number, month: number, hour: number): number => {
    w.weather.seating = seating;
    seats.setTime(month, hour);
    let n = 0;
    for (let k = 0; k < 400; k++)
      if (seats.take(w as never, P, i, 0, 60)) {
        n++;
        seats.leave(i);
      }
    return n / 400;
  };
  expect(share(1, 6, 14)).toBe(1);
  expect(share(0.1, 6, 14)).toBeLessThan(0.2);
  expect(share(1, 1, 14)).toBeLessThan(0.3);
  expect(share(1, 6, 3)).toBeLessThan(0.2);
});

it('nobody picnics alone: a passer-by joins one that is on, and all go together', () => {
  const { P, seats, w, come } = setup(0, true);
  expect(seats.take(w as never, P, come(30), 0, 60)).toBe(false);
  w.window.hidden = () => true;
  const [a, b, c] = [come(30), come(30), come(30)] as const;
  expect(seats.settleAt(w as never, P, a, 0)).toBe(true);
  expect(seats.settleAt(w as never, P, b, 0)).toBe(true);
  expect(P.timer[b]).toBe(P.timer[a]);
  expect(Math.hypot(P.dispX[a]! - P.dispX[b]!, P.dispZ[a]! - P.dispZ[b]!)).toBeGreaterThan(0.8);
  // both look at the blanket between them
  expect(P.dispX[a]! + 0.95 * Math.cos(P.dispH[a]!)).toBeCloseTo(30, 2);
  expect(P.dispZ[b]! + 0.95 * Math.sin(P.dispH[b]!)).toBeCloseTo(3, 2);
  expect(seats.take(w as never, P, c, 0, 5)).toBe(true);
});
