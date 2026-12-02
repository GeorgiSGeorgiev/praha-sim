// Shared synthetic road network for the traffic and parking tests.
import { NODE_BOUNDARY, NODE_SIGNAL, type NetworkData } from '../../../src/sim/data/network';

export /** A grid of two-way streets: (n+1)² nodes `step` m apart, centre node signalled, edge nodes boundary. */
function grid(n = 4, step = 250): NetworkData {
  const nodes: [number, number, number][] = [];
  for (let r = 0; r <= n; r++)
    for (let c = 0; c <= n; c++) {
      const edge = r === 0 || c === 0 || r === n || c === n;
      const centre = r === n / 2 && c === n / 2;
      nodes.push([c * step, r * step, (edge ? NODE_BOUNDARY : 0) | (centre ? NODE_SIGNAL : 0)]);
    }
  const edges: [number, number, number][] = [];
  for (let r = 0; r <= n; r++)
    for (let c = 0; c <= n; c++) {
      const i = r * (n + 1) + c;
      if (c < n) edges.push([i, i + 1, r === n / 2 ? 3 : 7]); // a primary road through the middle
      if (r < n) edges.push([i, i + n + 1, 7]);
    }
  const E = edges.length;
  const vertStart = new Uint32Array(E + 1);
  const vx: number[] = [];
  const vz: number[] = [];
  edges.forEach(([a, b], e) => {
    vertStart[e] = vx.length;
    // three vertices per edge (a midpoint), like a real polyline
    for (const f of [0, 0.5, 1]) {
      vx.push(nodes[a]![0] + (nodes[b]![0] - nodes[a]![0]) * f);
      vz.push(nodes[a]![1] + (nodes[b]![1] - nodes[a]![1]) * f);
    }
  });
  vertStart[E] = vx.length;
  return {
    nodeX: Float32Array.from(nodes.map((p) => p[0])),
    nodeZ: Float32Array.from(nodes.map((p) => p[1])),
    nodeFlags: Uint8Array.from(nodes.map((p) => p[2])),
    nodeId: Uint32Array.from(nodes.map((_, i) => i + 1)),
    edgeFrom: Uint32Array.from(edges.map((e) => e[0])),
    edgeTo: Uint32Array.from(edges.map((e) => e[1])),
    edgeId: Uint32Array.from(edges.map((_, i) => i)),
    edgeCls: Uint8Array.from(edges.map((e) => e[2])),
    lanesFwd: Uint8Array.from(edges.map((e) => (e[2] === 3 ? 2 : 1))),
    lanesBwd: Uint8Array.from(edges.map((e) => (e[2] === 3 ? 2 : 1))),
    speed: Float32Array.from(edges.map((e) => (e[2] === 3 ? 50 : 30) / 3.6)),
    edgeFlags: new Uint8Array(E),
    length: Float32Array.from(edges.map(() => step)),
    vertStart,
    vx: Float32Array.from(vx),
    vz: Float32Array.from(vz),
    vy: new Float32Array(vx.length).fill(NaN),
    vflags: new Uint8Array(vx.length),
  };
}
