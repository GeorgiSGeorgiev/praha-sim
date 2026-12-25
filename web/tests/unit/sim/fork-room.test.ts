// Where a two-way street forks round an island its two one-way halves do not lie over each other (user 2026-12-25,
// bug 3: a lorry and a car met there head-on, a tram behind each, and stood for good; traffic/track-room.ts).
import { describe, expect, it } from 'vitest';
import { EDGE_ONEWAY, type NetworkData } from '../../../src/sim/data/network';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { buildLinks, LANE_W } from '../../../src/sim/traffic/links';
import { TurnPath } from '../../../src/sim/traffic/path';
import { roomBetweenHalves } from '../../../src/sim/traffic/track-room';

type P = [number, number];

/** A street of `lanes` each way that forks at x = 100 into halves `bow` m to either side, each cut at x = 100 + cut. */
function forked(lanes: number, bow: number, cut: number): NetworkData {
  const nodes: P[] = [
    [0, 0],
    [100, 0],
    [200, 0],
    [300, 0],
    [100 + cut, bow],
    [100 + cut, -bow],
  ];
  const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const edges: { a: number; b: number; by: P; one: boolean }[] = [
    { a: 0, b: 1, by: [50, 0], one: false },
    { a: 1, b: 4, by: mid(nodes[1]!, nodes[4]!), one: true },
    { a: 4, b: 2, by: [170, bow], one: true },
    { a: 2, b: 5, by: [170, -bow], one: true },
    { a: 5, b: 1, by: mid(nodes[5]!, nodes[1]!), one: true },
    { a: 2, b: 3, by: [250, 0], one: false },
  ];
  const lines = edges.map((e) => [nodes[e.a]!, e.by, nodes[e.b]!]);
  const F = (f: (e: (typeof edges)[0], i: number) => number): number[] => edges.map(f);
  return {
    nodeX: Float32Array.from(nodes.map((p) => p[0])),
    nodeZ: Float32Array.from(nodes.map((p) => p[1])),
    nodeFlags: new Uint8Array(nodes.length),
    nodeId: Uint32Array.from(nodes.map((_, i) => i + 1)),
    edgeFrom: Uint32Array.from(F((e) => e.a)),
    edgeTo: Uint32Array.from(F((e) => e.b)),
    edgeId: Uint32Array.from(F((_, i) => i)),
    edgeCls: new Uint8Array(edges.length).fill(5),
    lanesFwd: new Uint8Array(edges.length).fill(lanes),
    lanesBwd: Uint8Array.from(F((e) => (e.one ? 0 : lanes))),
    speed: new Float32Array(edges.length).fill(14),
    edgeFlags: Uint8Array.from(F((e) => (e.one ? EDGE_ONEWAY : 0))),
    length: Float32Array.from(
      lines.map(
        ([a, m, b]) => Math.hypot(m![0] - a![0], m![1] - a![1]) + Math.hypot(b![0] - m![0], b![1] - m![1]),
      ),
    ),
    vertStart: Uint32Array.from([...lines.keys(), lines.length].map((k) => k * 3)),
    vx: Float32Array.from(lines.flat().map((p) => p[0])),
    vz: Float32Array.from(lines.flat().map((p) => p[1])),
    vy: new Float32Array(lines.length * 3).fill(NaN),
    vflags: new Uint8Array(lines.length * 3),
  };
}

describe('the halves of a forked street', () => {
  it.each([
    [1, 3, 40],
    [1, 3, 5],
    [1, 6, 7],
    [2, 6, 40],
    [2, 6, 8],
  ])('keep apart (%i lanes each way, %i m to each side, cut after %i m)', (lanes, bow, cut) => {
    const net = forked(lanes, bow, cut);
    const L = buildLinks(net);
    const T = new TurnPath(net, L, new Junctions(net, L));
    const out = new Float64Array(5);
    /** The lane nearest the island of a half, on both its links: x → z. */
    const line = (a: number, b: number): P[] => {
      const pts: P[] = [];
      for (const l of [2 * a, 2 * b])
        for (let s = 0; s <= L.length[l]!; s += 0.5) {
          T.point(l, s, T.laneLat(l, 0, s), 0, 0, 0, -1, -1, out);
          pts.push([out[0]!, out[2]!]);
        }
      return pts;
    };
    const nearest = (): number => {
      const back = line(3, 4);
      return Math.min(
        ...line(1, 2).map(([x, z]) => Math.min(...back.map(([u, v]) => Math.hypot(u - x, v - z)))),
      );
    };
    expect(nearest()).toBeLessThan(1);
    expect(roomBetweenHalves(net, L, T)).toBe(4);
    // (as far as the lanes of the two-way street are from each other, but for a hand)
    expect(nearest()).toBeGreaterThan(LANE_W - 0.8);
  });
});
