import { describe, expect, it } from 'vitest';
import { EDGE_ONEWAY, NODE_BOUNDARY, NODE_SIGNAL, type NetworkData } from '../../../src/sim/data/network';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { buildLinks, linkPoint } from '../../../src/sim/traffic/links';
import { idmAccel, integrate, equilibriumSpeed } from '../../../src/sim/traffic/idm';
import { Signals, GREEN, RED } from '../../../src/sim/traffic/signals';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { ZONE_VISIBLE } from '../../../src/sim/lod-window';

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

describe('signals by junction', () => {
  /** A crossing at (0, 0): four arms, each with a signal node 12 m out (the stop line) and an end 100 m out. */
  function cross(): NetworkData {
    const dirs = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ] as const;
    const nodes: [number, number, number][] = [[0, 0, 0]];
    const edges: [number, number][] = [];
    dirs.forEach(([dx, dz]) => {
      const s = nodes.length;
      nodes.push([dx * 12, dz * 12, NODE_SIGNAL], [dx * 100, dz * 100, NODE_BOUNDARY]);
      edges.push([0, s], [s, s + 1]);
    });
    const E = edges.length;
    const vx: number[] = [];
    const vz: number[] = [];
    const vertStart = new Uint32Array(E + 1);
    edges.forEach(([a, b], e) => {
      vertStart[e] = vx.length;
      vx.push(nodes[a]![0], nodes[b]![0]);
      vz.push(nodes[a]![1], nodes[b]![1]);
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
      edgeCls: new Uint8Array(E).fill(5),
      lanesFwd: new Uint8Array(E).fill(1),
      lanesBwd: new Uint8Array(E).fill(1),
      speed: new Float32Array(E).fill(50 / 3.6),
      edgeFlags: new Uint8Array(E),
      length: Float32Array.from(
        edges.map(([a, b]) => Math.hypot(nodes[b]![0] - nodes[a]![0], nodes[b]![1] - nodes[a]![1])),
      ),
      vertStart,
      vx: Float32Array.from(vx),
      vz: Float32Array.from(vz),
      vy: new Float32Array(vx.length).fill(NaN),
      vflags: new Uint8Array(vx.length),
    };
  }

  it('runs the stop-line lights of one junction as one controller: crossing approaches never green together', () => {
    const net = cross();
    const L = buildLinks(net);
    const sig = new Signals(net, L, new Junctions(net, L));
    // the approach links end at the signal nodes 1, 3, 5, 7 (coming in from the far ends)
    const into = (node: number) => {
      for (let k = L.inStart[node]!; k < L.inStart[node + 1]!; k++) {
        const l = L.inList[k]!;
        if (L.from[l] === node + 1) return l;
      }
      return -1;
    };
    const ins = [1, 3, 5, 7].map(into);
    expect(ins.every((l) => l >= 0)).toBe(true);
    expect(new Set([1, 3, 5, 7].map((n) => sig.ctrl[n])).size).toBe(1);
    // traffic leaving the junction passes the same light nodes, but they do not stop it
    for (const n of [1, 3, 5, 7])
      for (let k = L.inStart[n]!; k < L.inStart[n + 1]!; k++)
        if (L.from[L.inList[k]!] === 0) expect(sig.group[L.inList[k]!]).toBe(255);
    expect(sig.group[ins[0]!]).toBe(sig.group[ins[2]!]); // east and west arms: one axis
    expect(sig.group[ins[1]!]).not.toBe(sig.group[ins[0]!]);
    for (let t = 0; t < 80; t += 0.5) {
      const ew = sig.state(L, ins[0]!, t) === GREEN;
      const ns = sig.state(L, ins[1]!, t) === GREEN;
      expect(ew && ns).toBe(false);
    }
  });
});
