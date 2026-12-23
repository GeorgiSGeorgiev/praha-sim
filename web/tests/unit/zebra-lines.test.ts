import { describe, expect, it } from 'vitest';
import { zebraLines } from '../../src/render/roads/zebra-lines';

/** Edges as point lists with their node ids and walkway type. */
function net(edges: [number, number, number, [number, number][]][]) {
  const vertStart = [0];
  const vx: number[] = [];
  const vz: number[] = [];
  for (const [, , , p] of edges) {
    for (const [x, z] of p) {
      vx.push(x);
      vz.push(z);
    }
    vertStart.push(vx.length);
  }
  return {
    edgeFrom: edges.map((e) => e[0]),
    edgeTo: edges.map((e) => e[1]),
    edgeCls: edges.map((e) => e[2]),
    vertStart,
    vx,
    vz,
    vy: vx.map(() => NaN),
  };
}

describe('zebra lines', () => {
  it('a crossing in pieces is one zebra with even bars', () => {
    const z = zebraLines(
      net([
        [0, 1, 7, [[0, 0], [1.8, 0.1], [3.6, 0]]],
        [2, 1, 7, [[9, 0], [3.6, 0]]],
        [2, 3, 2, [[9, 0], [30, 0]]],
      ]),
    ); // prettier-ignore
    expect(z).toHaveLength(1);
    expect(z[0]!.length).toBeCloseTo(9, 1);
    expect(z[0]!.pieces).toHaveLength(1);
    const p = z[0]!.pieces[0]!;
    expect(p.bars).toBe(9);
    // the same margin at both kerbs
    expect(p.bar0).toBeCloseTo(9 - (p.bar0 + p.bars - 0.5), 1);
  });
  it('a bend keeps the bars going, a corner starts another zebra, a stub on the road belongs to it', () => {
    const z = zebraLines(
      net([
        [0, 1, 7, [[0, 0], [5, 0]]],
        [1, 2, 7, [[5, 0], [9, 2]]],
        [2, 3, 7, [[9, 2], [7, 9]]],
        [4, 0, 2, [[-1, 0], [0, 0]]],
      ]),
    ); // prettier-ignore
    expect(z).toHaveLength(2);
    const long = z[0]!;
    expect(long.edges).toEqual([0, 1, 3]);
    expect(long.pieces).toHaveLength(2);
    expect(long.pieces[0]!.bars).toBe(long.pieces[1]!.bars);
  });
});
