// How people get about (user 2026-12-24: pacing to and fro, through vehicles, waiting at zebras for ever).
import { describe, expect, it } from 'vitest';
import { pedsFromNetwork, WALK } from '../../../src/sim/data/peds';
import { KIND } from '../../../src/sim/kinds';
import { FLAG_PARKED } from '../../../src/sim/protocol';
import { keepOut } from '../../../src/sim/peds/bodies';
import { corner } from '../../../src/sim/peds/corners';
import { holdBefore } from '../../../src/sim/peds/crossing-wait';
import { PedRoutes } from '../../../src/sim/peds/routes';
import { Walkers } from '../../../src/sim/peds/walkers';
import { buildLinks, linkPoint } from '../../../src/sim/traffic/links';
import { createWorld } from '../../../src/sim/world';
import { grid } from './grid';

const world = () => createWorld(1, { vehicles: 10, peds: 10 }, {}, 50);

describe('people on their way', () => {
  const d = pedsFromNetwork(grid(8, 60));
  const L = buildLinks(d.net);
  const dens = new Float32Array(d.net.edgeFrom.length).fill(1);

  it('reach their goal without passing any corner twice, round a street that is closed too', () => {
    dens.fill(1);
    for (const e of [40, 41, 55, 56, 70]) dens[e] = 0;
    const R = new PedRoutes(d, L, dens, 1);
    const P = new Walkers(1);
    const i = P.add();
    for (let k = 0; k < 60; k++) {
      let l = (k * 37) % L.n;
      if (!dens[l >> 1]) continue;
      P.goalEdge[i] = (k * 53 + 11) % dens.length;
      if (!dens[P.goalEdge[i]!]) continue;
      R.forget(i);
      const seen = new Set<number | undefined>();
      let steps = 0;
      while (l >> 1 !== P.goalEdge[i] && steps++ < 60) {
        const n = R.next(P, i, l, k, k * 100 + steps);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(L.from[n]).toBe(L.to[l]);
        expect(dens[n >> 1]).toBeGreaterThan(0);
        expect(seen.has(L.to[l]), `corner twice, trip ${k}`).toBe(false);
        seen.add(L.to[l]);
        l = n;
      }
      expect(l >> 1).toBe(P.goalEdge[i]);
    }
  });

  it('leave a street and take up the next at one place, on the inside of a corner', () => {
    const P = new Walkers(1);
    const i = P.add();
    const [a, b] = [new Float64Array(5), new Float64Array(5)];
    let cut = 0;
    for (let l = 0; l < L.n; l++)
      for (let k = L.outStart[L.to[l]!]!; k < L.outStart[L.to[l]! + 1]!; k++)
        for (const sign of [1, -1]) {
          const n = L.outList[k]!;
          if (n === (l ^ 1)) continue;
          P.sign[i] = sign;
          corner(d, L, P, i, l, n, sign);
          if (!P.cutA[i] || !P.cutB[i]) continue;
          cut++;
          linkPoint(d.net, L, l, L.length[l]! - P.cutA[i]!, d.side[l >> 1]! * sign, 0, a);
          linkPoint(d.net, L, n, P.cutB[i]!, d.side[n >> 1]! * sign, 0, b);
          expect(Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!)).toBeLessThan(0.05);
        }
    expect(cut).toBeGreaterThan(50);
  });
});

describe('vehicles and people', () => {
  function meet(parked: boolean, z0: number) {
    const w = world();
    const car = w.agents.spawn(0, KIND.car, parked ? FLAG_PARKED : 0);
    w.agents.set(car, 100, 0, 100, 0);
    const P = new Walkers(2);
    const i = P.add();
    P.slot[i] = w.agents.spawn(1, KIND.ped, 0);
    P.v[i] = 1.3;
    P.dispX[i] = 100.4;
    P.dispZ[i] = 100 + z0;
    w.agents.set(P.slot[i]!, 100.4, 0, 100 + z0, 0);
    w.obstacles.rebuild();
    return { w, P, i, car };
  }

  it('people walk round a car that stands in their way, parked or not, and never through it', () => {
    for (const parked of [true, false]) {
      const { w, P, i, car } = meet(parked, -4);
      const [tx, tz] = [100.4, 104];
      let t = 0;
      while (Math.hypot(P.dispX[i]! - tx, P.dispZ[i]! - tz) > 0.2 && t++ < 200) {
        const [x0, z0] = [P.dispX[i]!, P.dispZ[i]!];
        const dist = Math.hypot(tx - x0, tz - z0);
        P.dispX[i] = x0 + ((tx - x0) / dist) * 0.13;
        P.dispZ[i] = z0 + ((tz - z0) / dist) * 0.13;
        keepOut(w, P, i, x0, z0, tx, tz, 0.1);
        expect(w.obstacles.touches(car, P.dispX[i]!, P.dispZ[i]!, 0, 0.05, 0.05)).toBe(false);
      }
      expect(t).toBeLessThan(120);
    }
  });

  it('one a car has come upon is beside it at once', () => {
    const { w, P, i, car } = meet(false, -0.4);
    w.agents.vel[car] = 5;
    for (let t = 0; t < 6; t++) keepOut(w, P, i, P.dispX[i]!, P.dispZ[i]!, P.dispX[i]!, P.dispZ[i]!, 0.1);
    expect(w.obstacles.touches(car, P.dispX[i]!, P.dispZ[i]!, 0, 0.05, 0.05)).toBe(false);
  });
});

describe('waiting to cross', () => {
  const d = pedsFromNetwork(grid(4, 20));
  const L = buildLinks(d.net);
  const n = L.outList[L.outStart[6]!]!;
  let l = L.inList[L.inStart[L.from[n]!]!]!;
  if (l >> 1 === n >> 1) l = L.inList[L.inStart[L.from[n]!]! + 1]!;
  d.net.edgeCls[n >> 1] = WALK.crossing;
  const e = n >> 1;
  const mid = [0, 1].map((k) => [d.net.vx, d.net.vz][k]![d.net.vertStart[e]! + 1]!) as [number, number];
  const dir = Math.atan2(d.net.vz[d.net.vertStart[e]!]! - mid[1], d.net.vx[d.net.vertStart[e]!]! - mid[0]);
  /** A tram whose middle is `at` m before the crossing (< 0: past it), at speed v. */
  function holds(at: number, v: number, kind: number = KIND.tramT3): boolean {
    const w = world();
    const h = dir + Math.PI / 2;
    const s = w.agents.spawn(0, kind, 0);
    w.agents.set(s, mid[0] - Math.cos(h) * at, 0, mid[1] - Math.sin(h) * at, h);
    w.agents.vel[s] = v;
    const P = new Walkers(2);
    const i = P.add();
    P.slot[i] = w.agents.spawn(1, KIND.ped, 0);
    P.waitT[i] = 30;
    w.obstacles.rebuild();
    return holdBefore(w, P, d, L, null, i, l, n);
  }

  it('people let a tram that comes go first, not one that stands or has gone by', () => {
    expect(holds(26, 9)).toBe(true);
    expect(holds(26, 0)).toBe(false);
    expect(holds(-14, 9)).toBe(false);
    expect(holds(0, 0)).toBe(true); // it stands on the crossing
  });

  it('nobody steps before a car that cannot stop, and nobody waits for one that has stopped', () => {
    expect(holds(9, 10, KIND.car)).toBe(true);
    expect(holds(9, 0, KIND.car)).toBe(false);
  });
});
