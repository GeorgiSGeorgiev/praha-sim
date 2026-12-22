// People waiting to cross stand in a group on the pavement, not in a line on the kerb (user 2026-12-22).
import { describe, expect, it } from 'vitest';
import type { PedData } from '../../../src/sim/data/peds';
import { Waiting } from '../../../src/sim/peds/waiting';
import { Walkers } from '../../../src/sim/peds/walkers';
import { inCarriageway } from '../../../src/sim/traffic/carriageway';
import { buildLinks, linkPoint } from '../../../src/sim/traffic/links';
import { Signals } from '../../../src/sim/traffic/signals';
import { grid } from './grid';

describe('waiting places', () => {
  const net = grid(4, 250);
  const L = buildLinks(net);
  const d = { net, side: new Float32Array(net.edgeFrom.length).fill(6) } as unknown as PedData;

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
      W.take(P, i, 4);
      at.push([W.depth(i), W.across(i)]);
    }
    for (let a = 0; a < at.length; a++)
      for (let b = a + 1; b < at.length; b++)
        expect(Math.hypot(at[a]![0] - at[b]![0], at[a]![1] - at[b]![1])).toBeGreaterThan(0.35);
    expect(Math.max(...at.map((p) => p[0]))).toBeGreaterThan(1.5);
    W.free(0);
    expect(W.has(0, 4)).toBe(false);
    W.take(P, 0, 4);
    expect(W.depth(0)).toBeCloseTo(at[0]![0], 5);
  });
});
