import { describe, expect, it } from 'vitest';
import { AgentPool, LEVEL_UNDER } from '../../../src/sim/agents';
import { KIND } from '../../../src/sim/kinds';
import { Obstacles } from '../../../src/sim/obstacles';
import { FLAG_PARKED, FLAG_UNDERGROUND } from '../../../src/sim/protocol';
import { buildLinks, type Links } from '../../../src/sim/traffic/links';
import { Junctions, TURN_LEFT, TURN_RIGHT, TURN_STRAIGHT } from '../../../src/sim/traffic/junctions';
import { Moves } from '../../../src/sim/traffic/moves';
import { TurnPath } from '../../../src/sim/traffic/path';
import { grid } from './grid';

// grid(4, 250): node r*5+c at (c*250, r*250); x east, z south. The centre node 12 is at (500, 500).
const W = 11;
const C = 12;
const E = 13;
const N = 7;
const S = 17;

function link(L: Links, from: number, to: number): number {
  for (let l = 0; l < L.n; l++) if (L.from[l] === from && L.to[l] === to) return l;
  throw new Error(`no link ${from} → ${to}`);
}

describe('junctions', () => {
  const net = grid();
  const L = buildLinks(net);
  const J = new Junctions(net, L);
  const wIn = link(L, W, C);
  const eIn = link(L, E, C);
  const nIn = link(L, N, C);
  const toE = link(L, C, E);
  const toW = link(L, C, W);
  const toS = link(L, C, S);
  const toN = link(L, C, N);

  it('classifies turns (heading east, south is a right turn)', () => {
    expect(J.isJunction[C]).toBe(1);
    expect(J.turn(wIn, toE)).toBe(TURN_STRAIGHT);
    expect(J.turn(wIn, toS)).toBe(TURN_RIGHT);
    expect(J.turn(wIn, toN)).toBe(TURN_LEFT);
  });

  it('knows where two ways through it meet, and where they do not', () => {
    const M = new Moves(net, L, J, new TurnPath(net, L, J));
    const meet = (a: number, b: number, c: number, d: number, long = 0) =>
      M.meet(M.get(a, 0, [b], 1), M.get(c, 0, [d], 1), long, 0);
    expect(meet(wIn, toE, eIn, toW)).toBeNull();
    expect(meet(wIn, toE, nIn, toS)?.merge).toBe(false);
    expect(meet(wIn, toS, eIn, toN)).toBeNull(); // both right turns
    expect(meet(wIn, toN, eIn, toW)).not.toBeNull(); // a left across the oncoming traffic
    expect(meet(wIn, toS, nIn, toS)?.merge).toBe(true); // into one lane
    // a lorry takes more room for longer
    const [car, lorry] = [meet(wIn, toE, nIn, toS)!, meet(wIn, toE, nIn, toS, 1)!];
    expect(lorry.a1 - lorry.a0).toBeGreaterThan(car.a1 - car.a0);
  });
});

describe('turn path', () => {
  it('is continuous from one link into the next through the curve', () => {
    const net = grid();
    const L = buildLinks(net);
    const path = new TurnPath(net, L, new Junctions(net, L));
    const a = link(L, W, C);
    const b = link(L, C, S);
    const out = new Float64Array(5);
    const pts: [number, number, number][] = [];
    for (let s = L.length[a]! - 12; s <= L.length[a]!; s += 1) {
      path.point(a, s, path.laneLat(a, 0), 0, 0, 0, -1, b, out);
      pts.push([out[0]!, out[2]!, out[3]!]);
    }
    for (let s = 0; s <= 12; s += 1) {
      path.point(b, s, path.laneLat(b, 0), 0, path.laneLat(a, 0), 0, a, -1, out);
      pts.push([out[0]!, out[2]!, out[3]!]);
    }
    for (let k = 1; k < pts.length; k++) {
      const [x0, z0, h0] = pts[k - 1]!;
      const [x1, z1, h1] = pts[k]!;
      expect(Math.hypot(x1 - x0, z1 - z0)).toBeLessThan(1.6);
      let dh = Math.abs(h1 - h0);
      if (dh > Math.PI) dh = 2 * Math.PI - dh;
      expect(dh).toBeLessThan(0.4); // no snap of the heading at the node
    }
  });
});

describe('obstacles', () => {
  it('finds what is ahead in the lane, by kind, heading and level', () => {
    const pool = new AgentPool(16);
    const obs = new Obstacles(16, pool);
    const me = pool.spawn(0, KIND.car);
    pool.set(me, 100, 0, 100, 0);
    const tram = pool.spawn(0, KIND.tram);
    pool.set(tram, 130, 0, 100.5, 0);
    const oncoming = pool.spawn(0, KIND.car);
    pool.set(oncoming, 115, 0, 100, Math.PI);
    const under = pool.spawn(0, KIND.car, FLAG_UNDERGROUND);
    pool.set(under, 108, 0, 100, 0);
    pool.level[under] = LEVEL_UNDER; // in a tunnel: meets nothing on the street above
    const person = pool.spawn(0, 20);
    pool.set(person, 105, 0, 140, 0);
    obs.rebuild();
    // transit only: the tram, its near end about 30 − 15/2 m ahead
    const gap = obs.ahead(100, 100, 0, 40, 0.9, 2, 0.5, me, -1, -1);
    expect(obs.found).toBe(tram);
    expect(gap).toBeGreaterThan(15);
    expect(gap).toBeLessThan(30);
    // vehicles heading the same way: the oncoming car and the tunnel car are ignored
    expect(obs.ahead(100, 100, 0, 40, 0.9, 1, 0.5, me, -1, -1)).toBe(Infinity);
    // without the heading filter the oncoming car counts
    obs.ahead(100, 100, 0, 40, 0.9, 1, -2, me, -1, -1);
    expect(obs.found).toBe(oncoming);
    expect(obs.vehicleNear(105, 138, 9)).toBe(false);
    expect(obs.vehicleNear(112, 100, 9)).toBe(true);
    // a parked car at the kerb holds up nobody (people at a crossing, a bus in the kerb lane)
    const parked = pool.spawn(0, KIND.car, FLAG_PARKED);
    pool.set(parked, 60, 0, 60, 0);
    obs.rebuild();
    expect(obs.vehicleNear(60, 60, 9)).toBe(false);
  });

  it('sees a tram crossing the lane ahead, even when only its end reaches into the lane', () => {
    const pool = new AgentPool(16);
    const obs = new Obstacles(16, pool);
    const me = pool.spawn(0, KIND.car);
    pool.set(me, 100, 0, 100, 0);
    // a 10.3 m tram section heading south, 15 m ahead, its centre 4 m left of the lane: its end is in it
    const tram = pool.spawn(0, KIND.tram);
    pool.set(tram, 115, 0, 96, Math.PI / 2);
    // a tram on the parallel track heading the other way is not in the way
    const oncoming = pool.spawn(0, KIND.tram);
    pool.set(oncoming, 112, 0, 103.5, Math.PI);
    obs.rebuild();
    const gap = obs.crossingTransit(100, 100, 0, 25, 1.0, me);
    expect(gap).toBeGreaterThan(12);
    expect(gap).toBeLessThan(15);
    // the plain look-ahead (same heading only) misses the crossing tram: before 2026-12-03 cars drove into it
    expect(obs.ahead(100, 100, 0, 25, 0.9, 2, 0.5, me, -1, -1)).toBe(Infinity);
    // gone past: nothing crossing
    pool.set(tram, 115, 0, 80, Math.PI / 2);
    obs.rebuild();
    expect(obs.crossingTransit(100, 100, 0, 25, 1.0, me)).toBe(Infinity);
  });
});
