// Drivers do not go round in circles, and plain streets are no yards (user 2026-12-22).
import { describe, expect, it } from 'vitest';
import { buildLinks } from '../../../src/sim/traffic/links';
import { Loops } from '../../../src/sim/traffic/loops';
import { markEnds } from '../../../src/sim/traffic/spawn';
import { Vehicles } from '../../../src/sim/traffic/vehicles';
import { EDGE_ONEWAY } from '../../../src/sim/data/network';
import { grid } from './grid';

describe('turn memory', () => {
  const net = grid();
  const L = buildLinks(net);
  /** The link from node a to node b. */
  const link = (a: number, b: number): number => {
    for (let k = L.outStart[a]!; k < L.outStart[a + 1]!; k++)
      if (L.to[L.outList[k]!] === b) return L.outList[k]!;
    throw new Error('no link');
  };

  it('avoids the turn that closes a circle and streets just driven, not other ways on', () => {
    const V = new Vehicles(4, L.laneBase[L.n]!);
    const i = V.add();
    const M = new Loops(net, L.length);
    // round a block: nodes 6 → 7 → 12 → 11, then back to 6 or straight on to 10
    const way = [link(6, 7), link(7, 12), link(12, 11)];
    V.link[i] = way[0]!;
    for (let k = 1; k < way.length; k++) {
      M.passed(V, i, way[k - 1]!, way[k]!);
      V.link[i] = way[k]!;
    }
    const m = M.at(V, i, way[2]!);
    const back = m.share(link(11, 6));
    const on = m.share(link(11, 10));
    expect(on).toBe(1);
    expect(back).toBeLessThan(0.2);
    expect(m.share(way[0]!)).toBeLessThan(0.01);
  });

  it('counts only real dead ends as places cars come from', () => {
    const g = grid();
    g.edgeCls.fill(9);
    g.nodeFlags.fill(0);
    // every street one way: nodes with one link in and one out are the street going on
    g.edgeFlags.fill(EDGE_ONEWAY);
    const K = buildLinks(g);
    const source = new Uint8Array(K.n);
    markEnds(g, K, null, source, new Uint8Array(K.n));
    for (let l = 0; l < K.n; l++) {
      if (!source[l]) continue;
      const a = K.from[l]!;
      let others = 0;
      for (let k = K.inStart[a]!; k < K.inStart[a + 1]!; k++) if (K.inList[k] !== (l ^ 1)) others++;
      expect(others).toBe(0);
    }
  });
});
