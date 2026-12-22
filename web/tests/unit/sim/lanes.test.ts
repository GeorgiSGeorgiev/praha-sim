// User report 2026-12-17: cars on a bridge stopped for trains under it; cars from a side road took the
// fast lane of a four-lane road; cars from a one-way street drove on the oncoming side after it.
import { describe, expect, it } from 'vitest';
import { AgentPool } from '../../../src/sim/agents';
import { KIND } from '../../../src/sim/kinds';
import { Obstacles } from '../../../src/sim/obstacles';
import { FLAG_DRAPE } from '../../../src/sim/protocol';
import { buildLinks, type Links } from '../../../src/sim/traffic/links';
import { Junctions, TURN_LEFT, TURN_RIGHT } from '../../../src/sim/traffic/junctions';
import { mainRoad, targetLane } from '../../../src/sim/traffic/merge';
import { grid } from './grid';

function link(L: Links, from: number, to: number): number {
  for (let l = 0; l < L.n; l++) if (L.from[l] === from && L.to[l] === to) return l;
  throw new Error(`no link ${from} → ${to}`);
}

describe('lanes', () => {
  it('a road of several lanes is joined in its kerb lane when turning right, the inner one when turning left', () => {
    // grid(4, 250): the middle row (nodes 10–14) is a road of two lanes each way; side streets one
    const net = grid();
    const L = buildLinks(net);
    const J = new Junctions(net, L);
    const toE = link(L, 12, 13);
    const fromN = link(L, 7, 12);
    const fromS = link(L, 17, 12);
    const kerb = L.lanes[toE]! - 1;
    expect(kerb).toBe(1);
    for (const a of [fromN, fromS]) {
      const t = J.turn(a, toE);
      expect([TURN_LEFT, TURN_RIGHT]).toContain(t);
      expect(targetLane(net, L, J, a, toE, 0)).toBe(t === TURN_RIGHT ? kerb : 0);
    }
    // straight on along the main road: the same lane
    const fromW = link(L, 11, 12);
    expect(targetLane(net, L, J, fromW, toE, 0)).toBe(0);
    expect(targetLane(net, L, J, fromW, toE, 1)).toBe(1);
    // straight from two lanes into one: both into it; from one into two: the kerb lane
    const sideOut = link(L, 12, 17);
    expect(targetLane(net, L, J, link(L, 7, 12), sideOut, 0)).toBe(0);
    const net2 = grid(); // row 0 is a street of one lane each way
    const L2 = buildLinks(net2);
    const J2 = new Junctions(net2, L2);
    const a = link(L2, 0, 1);
    const b = link(L2, 1, 2);
    L2.lanes[b] = 2; // the street widens to two lanes after node 1
    expect(targetLane(net2, L2, J2, a, b, 0)).toBe(1);
  });

  it('the main road bending at a junction keeps its lanes side by side (2026-12-22)', () => {
    // node 12: the main road comes up from the south (two lanes) and bends right to the east; the ways
    // on west and north are smaller streets. Its two lanes used to squeeze into the kerb lane of the bend
    const net = grid();
    const L = buildLinks(net);
    const J = new Junctions(net, L);
    const fromS = link(L, 17, 12);
    const toE = link(L, 12, 13);
    L.lanes[fromS] = 2;
    L.cls[fromS] = L.cls[toE]!;
    const main = L.cls[toE]!;
    L.cls[link(L, 12, 11)] = main + 2;
    L.cls[link(L, 12, 7)] = main + 2;
    expect(J.turn(fromS, toE)).toBe(TURN_RIGHT);
    expect(mainRoad(L, fromS, toE)).toBe(true);
    expect(targetLane(net, L, J, fromS, toE, 0)).toBe(0);
    expect(targetLane(net, L, J, fromS, toE, 1)).toBe(1);
    // a way on of the same class (a real junction of two main roads): a turn as before
    L.cls[link(L, 12, 11)] = main;
    expect(mainRoad(L, fromS, toE)).toBe(false);
    expect(targetLane(net, L, J, fromS, toE, 0)).toBe(1);
  });

  it('agents on a high deck and agents on the ground under it never meet, unless on one line', () => {
    const pool = new AgentPool(16);
    const obs = new Obstacles(16, pool);
    const car = pool.spawn(0, KIND.car);
    pool.set(car, 100, 12, 100, 0); // heading +x on a deck 12 m up
    pool.high[car] = 1;
    const train = pool.spawn(0, 40, FLAG_DRAPE);
    pool.set(train, 115, 0, 100, Math.PI / 2); // crossing under it, 15 m ahead
    const person = pool.spawn(0, 20, FLAG_DRAPE);
    pool.set(person, 108, 0, 100.5, Math.PI / 2);
    obs.rebuild();
    expect(obs.ahead(100, 100, 0, 40, 0.9, 7, -2, car, -1, -1)).toBe(Infinity);
    expect(obs.crossingTransit(100, 100, 0, 40, 1, car)).toBe(Infinity);
    // the street under the bridge: its crossing does not wait for the car above
    expect(obs.vehicleNear(100, 100, 6, 0, false, true)).toBe(false);
    expect(obs.vehicleNear(100, 100, 6, 0, false, false)).toBe(true);
    // the train below does not wait for the car above either
    expect(obs.ahead(115, 90, Math.PI / 2, 30, 1.6, 1, -2, train, -1, -1)).toBe(Infinity);
    // a car on the ground on the deck's line (a queue running up onto it) still meets it
    const behind = pool.spawn(0, KIND.car, FLAG_DRAPE);
    pool.set(behind, 80, 0, 100, 0);
    obs.rebuild();
    expect(obs.ahead(82, 100, 0, 30, 0.9, 1, -2, behind, -1, -1)).toBeLessThan(30);
    expect(obs.found).toBe(car);
    // on a low deck (an abutment, no VF_HIGH) everything meets as before
    pool.high[car] = 0;
    obs.rebuild();
    expect(obs.ahead(100, 100, 0, 40, 0.9, 4, -2, car, -1, -1)).toBeLessThan(10);
    expect(obs.found).toBe(person);
  });
});
