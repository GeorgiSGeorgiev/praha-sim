// People at a crossing (user 2026-12-22): they wait and cross within the drawn zebra, also where the
// walkway is far wider, never stop on the join of its two halves, and cross on green past a tram that
// stands at its own light.
import { describe, expect, it } from 'vitest';
import { holdBefore, zebraLat } from '../../../src/sim/peds/crossing-wait';
import { pedsFromNetwork, WALK } from '../../../src/sim/data/peds';
import type { CrossingSignals } from '../../../src/sim/peds/crossing-signals';
import { Walkers } from '../../../src/sim/peds/walkers';
import { buildLinks } from '../../../src/sim/traffic/links';
import { KIND } from '../../../src/sim/kinds';
import { createWorld } from '../../../src/sim/world';
import { grid } from './grid';

describe('crossings', () => {
  it('keep people within the drawn zebra', () => {
    expect(Math.abs(zebraLat(0.5, 10))).toBeLessThan(2);
    expect(Math.abs(zebraLat(-0.5, 2.5))).toBeLessThan(1.25);
  });

  function setup(green: boolean) {
    const d = pedsFromNetwork(grid(4, 250));
    const L = buildLinks(d.net);
    // l → n → m through a node: n and m are the two halves of one crossing
    const n = L.outList[L.outStart[5]!]!;
    const l = (() => {
      for (let k = L.inStart[L.from[n]!]!; k < L.inStart[L.from[n]! + 1]!; k++)
        if (L.inList[k]! >> 1 !== n >> 1) return L.inList[k]!;
      return -1;
    })();
    d.net.edgeCls[n >> 1] = WALK.crossing;
    const ctrl = new Int32Array(L.n >> 1).fill(0);
    const xsig = { ctrl, item: ctrl, walk: () => green, dark: () => false } as unknown as CrossingSignals;
    const w = createWorld(1, { vehicles: 0, peds: 10 }, {}, 100);
    const P = new Walkers(10);
    const i = P.add();
    P.slot[i] = w.agents.spawn(0, KIND.ped, 0);
    P.link[i] = l;
    return { d, L, n, l, w, P, i, xsig };
  }

  it('hold people at red, let them go at green, and never on the join of two halves', () => {
    const red = setup(false);
    expect(holdBefore(red.w, red.P, red.d, red.L, red.xsig, red.i, red.l, red.n)).toBe(true);
    const go = setup(true);
    expect(holdBefore(go.w, go.P, go.d, go.L, go.xsig, go.i, go.l, go.n)).toBe(false);
    red.d.net.edgeCls[red.l >> 1] = WALK.crossing; // already on the first half
    expect(holdBefore(red.w, red.P, red.d, red.L, red.xsig, red.i, red.l, red.n)).toBe(false);
  });

  it('walk on out of the way of a tram that waits for them, even at red', () => {
    const { d, L, n, l, w, P, i, xsig } = setup(false);
    const slot = P.slot[i]!;
    // a tram 20 m off, held by this person (transit/hold.ts)
    const e = n >> 1;
    const v0 = d.net.vertStart[e]!;
    const tram = w.agents.spawn(0, KIND.tram, 0);
    w.agents.set(tram, d.net.vx[v0]! + 60, 0, d.net.vz[v0]! + 60, 0);
    w.obstacles.rebuild();
    w.tick = 100;
    P.waitT[i] = 5;
    expect(holdBefore(w, P, d, L, xsig, i, l, n)).toBe(true);
    w.agents.nudge[slot] = 100;
    w.agents.nudgeBy[slot] = tram;
    w.agents.press[tram] = 100;
    expect(holdBefore(w, P, d, L, xsig, i, l, n)).toBe(false);
    P.waitT[i] = 1; // only after a moment
    expect(holdBefore(w, P, d, L, xsig, i, l, n)).toBe(true);
  });

  it('go at green past a tram 15 m away, not through one on the crossing', () => {
    const { d, L, n, l, w, P, i, xsig } = setup(true);
    const e = n >> 1;
    const v0 = d.net.vertStart[e]!;
    const v1 = d.net.vertStart[e + 1]! - 1;
    const x = (d.net.vx[v0]! + d.net.vx[v1]!) / 2;
    const z = (d.net.vz[v0]! + d.net.vz[v1]!) / 2;
    const tram = w.agents.spawn(0, KIND.tram, 0);
    w.agents.set(tram, x + 15, 0, z, 0);
    w.obstacles.rebuild();
    expect(holdBefore(w, P, d, L, xsig, i, l, n)).toBe(false);
    w.agents.set(tram, x + 3, 0, z, 0);
    w.obstacles.rebuild();
    expect(holdBefore(w, P, d, L, xsig, i, l, n)).toBe(true);
  });
});
