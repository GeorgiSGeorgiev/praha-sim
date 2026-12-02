import { describe, expect, it } from 'vitest';
import { EDGE_ONEWAY, NODE_BOUNDARY, NODE_SIGNAL, type NetworkData } from '../../../src/sim/data/network';
import { TrafficSystem } from '../../../src/sim/traffic';
import { buildLinks, linkPoint } from '../../../src/sim/traffic/links';
import { idmAccel, integrate, equilibriumSpeed } from '../../../src/sim/traffic/idm';
import { Signals, GREEN, RED } from '../../../src/sim/traffic/signals';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { ZONE_VISIBLE } from '../../../src/sim/lod-window';

/** A grid of two-way streets: (n+1)² nodes `step` m apart, centre node signalled, edge nodes boundary. */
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

describe('IDM', () => {
  it('stays stable: never negative speeds, stops behind a standing leader', () => {
    let v = 14;
    let gap = 80;
    for (let t = 0; t < 400; t++) {
      const a = idmAccel(v, 14, gap, 0);
      const [dv, ds] = integrate(v, a, 0.25);
      v += dv;
      gap -= ds;
      expect(v).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(gap).toBeGreaterThan(0.5); // stopped short of the leader
    expect(v).toBeLessThan(0.05);
    expect(equilibriumSpeed(15, 4.4, 14)).toBeGreaterThan(0);
    expect(equilibriumSpeed(6, 4.4, 14)).toBe(0);
  });
});

describe('links and signals', () => {
  it('builds two links per two-way edge, lane offsets on the right', () => {
    const net = grid();
    net.edgeFlags[0] = EDGE_ONEWAY;
    const L = buildLinks(net);
    expect(L.valid[0]).toBe(1);
    expect(L.valid[1]).toBe(0); // one-way: no reverse link
    const out = new Float64Array(5);
    // edge 0 runs east (+x) from (0,0): the right side is +z (south)
    linkPoint(net, L, 0, 100, 2, 0, out);
    expect(out[0]).toBeCloseTo(100);
    expect(out[2]).toBeCloseTo(2);
    // link 5 = edge 2 (x 250 → 500) reversed, running west: its right side is −z
    linkPoint(net, L, 5, 100, 2, 0, out);
    expect(out[0]).toBeCloseTo(400);
    expect(out[2]).toBeCloseTo(-2);
  });

  it('alternates green between the two approach axes', () => {
    const net = grid();
    const L = buildLinks(net);
    const sig = new Signals(net, L);
    const centre = 12; // (2, 2) in a 5 × 5 grid
    const ins = Array.from(L.inList.subarray(L.inStart[centre]!, L.inStart[centre + 1]!));
    expect(ins.length).toBe(4);
    const groups = new Set(ins.map((l) => sig.group[l]));
    expect(groups.size).toBe(2);
    const [a, b] = [ins.find((l) => sig.group[l] === 0)!, ins.find((l) => sig.group[l] === 1)!];
    let both = 0;
    for (let t = 0; t < 80; t += 0.5)
      if (sig.state(L, a, t) === GREEN && sig.state(L, b, t) === GREEN) both++;
    expect(both).toBe(0);
    expect([0, 1, 2].includes(sig.state(L, a, 50))).toBe(true);
    void RED;
  });
});

describe('traffic system', () => {
  function run(ticks: number, view = [400, 400, 600, 400, 600, 600, 400, 600]) {
    const w = createWorld(3, { vehicles: 400, peds: 0 }, {}, 2000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(grid(), 400);
    w.window.set({ poly: view, camX: 500, camZ: 500, camY: 400, draw: 600 });
    w.time = Date.UTC(2026, 11, 2, 7, 0); // 08:00 Prague
    w.speed = 1;
    const spawnedInView: number[] = [];
    const seen = new Set<number>();
    for (let k = 0; k < ticks; k++) {
      w.tick++;
      w.dt = 0.1;
      sys.tick(w, 0.1);
      for (let s = 0; s < w.agents.count; s++) {
        const id = w.agents.id[s]!;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const o = s * 4;
        if (w.agents.flags[s]! & FLAG_SOURCE) continue;
        if (w.window.zone(w.agents.pos[o]!, w.agents.pos[o + 2]!) === ZONE_VISIBLE) spawnedInView.push(id);
      }
      w.agents.endTick(FLAG_SOURCE);
      // invariants every tick: no NaN, no negative speed, no overlap within a lane
      const V = sys.veh!;
      const L = sys.links!;
      V.sort(L);
      for (let r = 0; r + 1 < V.live; r++) {
        const i = V.order[r]!;
        const j = V.order[r + 1]!;
        expect(Number.isFinite(V.s[i]!) && V.v[i]! >= 0).toBe(true);
        if (V.link[i] === V.link[j] && V.lane[i] === V.lane[j])
          expect(V.s[j]! - V.len[j]! - V.s[i]!).toBeGreaterThan(-0.5);
      }
    }
    return { w, sys, spawnedInView };
  }

  it('fills the buffer, never spawns in view except at sources, and keeps invariants', () => {
    const { sys, spawnedInView } = run(600);
    expect(sys.veh!.live).toBeGreaterThan(10);
    expect(spawnedInView).toEqual([]);
  });

  it('is deterministic', () => {
    const a = run(200).sys.veh!;
    const b = run(200).sys.veh!;
    expect(Array.from(a.s.subarray(0, a.n))).toEqual(Array.from(b.s.subarray(0, b.n)));
  });
});
