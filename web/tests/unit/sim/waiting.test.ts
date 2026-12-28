// People waiting to cross stand in a group on the pavement, not in a line on the kerb (user 2026-12-22).
import { describe, expect, it } from 'vitest';
import type { PedData } from '../../../src/sim/data/peds';
import { ARCH } from '../../../src/sim/peds/archetypes';
import { Waiting } from '../../../src/sim/peds/waiting';
import { Walkers } from '../../../src/sim/peds/walkers';
import { inCarriageway } from '../../../src/sim/traffic/carriageway';
import { buildLinks, linkPoint } from '../../../src/sim/traffic/links';
import { Signals } from '../../../src/sim/traffic/signals';
import { grid } from './grid';

describe('waiting places', () => {
  const net = grid(4, 250);
  const L = buildLinks(net);
  const E = net.edgeFrom.length;
  const d = {
    net,
    side: new Float32Array(E).fill(6),
    width: new Float32Array(E).fill(3.5),
  } as unknown as PedData;

  it('begin clear of the crossing street', () => {
    const sig = new Signals(net, L);
    const W = new Waiting(d, L, 10);
    const l = 2 * net.edgeCls.indexOf(7);
    const back = W.base(l, 1, sig);
    expect(back).toBeGreaterThan(1.5); // its walkway ends in the middle of the street across
    const pt = new Float64Array(5);
    linkPoint(net, L, l, L.length[l]! - back, 6, 0, pt);
    expect(inCarriageway(net, L, pt[0]!, pt[2]!, 0)).toBe(false);
  });

  it('are one each, in several rows, and free again afterwards', () => {
    const W = new Waiting(d, L, 40);
    const P = new Walkers(40);
    const at: [number, number][] = [];
    for (let k = 0; k < 12; k++) {
      const i = P.add();
      P.off[i] = (k % 5) / 5 - 0.5;
      W.take(P, i, 4, null);
      at.push([W.depth(i), W.across(i)]);
    }
    for (let a = 0; a < at.length; a++)
      for (let b = a + 1; b < at.length; b++)
        expect(Math.hypot(at[a]![0] - at[b]![0], at[a]![1] - at[b]![1])).toBeGreaterThan(0.35);
    expect(Math.max(...at.map((p) => p[0]))).toBeGreaterThan(1.5);
    W.free(0);
    expect(W.has(0, 4)).toBe(false);
    W.take(P, 0, 4, null);
    expect(W.depth(0)).toBeCloseTo(at[0]![0], 5);
  });

  it('a crowd of sixty: everybody on a place of their own, more rows behind', () => {
    const sig = new Signals(net, L);
    const W = new Waiting(d, L, 60);
    const P = new Walkers(60);
    const l = 2 * net.edgeCls.indexOf(7);
    const at: [number, number][] = [];
    for (let k = 0; k < 60; k++) {
      const i = P.add();
      P.off[i] = (k % 7) / 7 - 0.5;
      P.sign[i] = 1;
      W.take(P, i, l, sig);
      expect(W.has(i, l)).toBe(true);
      at.push([W.depth(i), W.across(i)]);
    }
    for (let a = 0; a < at.length; a++)
      for (let b = a + 1; b < at.length; b++)
        expect(Math.hypot(at[a]![0] - at[b]![0], at[a]![1] - at[b]![1])).toBeGreaterThan(0.35);
    expect(W.crowd(l)).toBeGreaterThanOrEqual(Math.max(...at.map((p) => p[0])));
    for (let i = 0; i < 60; i++) W.free(i);
    expect(W.crowd(l)).toBe(0);
  });

  it('a metre of pavement: one wide row, nobody in anybody, a bicycle with room behind it', () => {
    const short = grid(4, 1.2);
    const Ls = buildLinks(short);
    const n = short.edgeFrom.length;
    const W = new Waiting({ net: short, side: new Float32Array(n), width: new Float32Array(n).fill(2) } as unknown as PedData, Ls, 40); // prettier-ignore
    const P = new Walkers(40);
    const at: [number, number][] = [];
    for (let k = 0; k < 9; k++) {
      const i = P.add();
      P.off[i] = (k % 5) / 5 - 0.5;
      P.arch[i] = k === 2 ? ARCH.cyclist : ARCH.shopper;
      W.take(P, i, 4, null);
      expect(W.has(i, 4)).toBe(true);
      at.push([Math.min(W.depth(i), Ls.length[4]!), W.across(i)]);
    }
    for (let a = 0; a < at.length; a++)
      for (let b = a + 1; b < at.length; b++)
        expect(Math.hypot(at[a]![0] - at[b]![0], at[a]![1] - at[b]![1])).toBeGreaterThan(0.5);
  });
});
