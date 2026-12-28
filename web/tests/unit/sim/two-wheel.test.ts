import { describe, expect, it } from 'vitest';
import {
  bicycleLevel,
  DEFAULT_SHARES,
  LANE_BWD,
  LANE_FWD,
  parseCycling,
} from '../../../src/sim/data/cycling';
import { ACC_NO_BIKE, EDGE_TUNNEL } from '../../../src/sim/data/network';
import { pedsFromNetwork, WALK } from '../../../src/sim/data/peds';
import { isSlowKind, KIND, kindLook } from '../../../src/sim/kinds';
import { ZONE_VISIBLE } from '../../../src/sim/lod-window';
import { PedSystem } from '../../../src/sim/peds';
import { ARCH, POSE } from '../../../src/sim/peds/archetypes';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { buildLinks } from '../../../src/sim/traffic/links';
import { TOP_SPEED, TwoWheel, TwoWheelMix } from '../../../src/sim/traffic/two-wheel';
import { createWorld } from '../../../src/sim/world';
import { grid } from './grid';
import { overlapObb } from './helpers-obb';

/** Many more of them than in Prague, so a short run meets every case. */
const busy = { ...DEFAULT_SHARES, motorcycle: 0.1, bicycle: 0.25, escooter: 0.2, pathPerM: 0.02 };
const JULY = Date.UTC(2026, 6, 2, 14, 30); // 16:30 Prague

describe('two-wheeler shares', () => {
  it('follow the season and the hour', () => {
    const s = DEFAULT_SHARES;
    expect(bicycleLevel(s, 7, 8.5)).toBeGreaterThan(3 * bicycleLevel(s, 1, 8.5));
    expect(bicycleLevel(s, 7, 16)).toBeGreaterThan(5 * bicycleLevel(s, 7, 3));
    // the motorcycle months keep the yearly mean
    expect(s.motorcycleMonth.reduce((a, b) => a + b, 0) / 12).toBeCloseTo(1, 1);
  });

  it('give bicycles only where they may ride, more beside a cycle lane', () => {
    const m = new TwoWheelMix(parseCycling({ version: 1, shares: busy }));
    m.setTime(7, 16);
    const share = (bikes: boolean, laned: boolean): [number, number] => {
      let slow = 0;
      let motor = 0;
      for (let k = 0; k < 20000; k++) {
        const kind = m.pick((k + 0.5) / 20000, bikes, laned);
        if (isSlowKind(kind)) slow++;
        else if (kind) motor++;
      }
      return [slow / 20000, motor / 20000];
    };
    expect(share(false, false)[0]).toBe(0);
    expect(share(true, true)[0]).toBeCloseTo(2 * share(true, false)[0], 2);
    expect(share(false, false)[1]).toBeCloseTo(0.17, 2); // July: 1.7 × the mean
  });
});

describe('two-wheelers in the traffic', () => {
  function run(ticks: number, seed = 3) {
    const net = grid();
    net.edgeFlags[7]! |= EDGE_TUNNEL;
    const lanes: [number, number][] = [];
    for (let e = 0; e < net.edgeFrom.length; e += 2) lanes.push([e, LANE_FWD | LANE_BWD]);
    const w = createWorld(seed, { vehicles: 400, peds: 0 }, {}, 2000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(net, 400);
    sys.setCycling(parseCycling({ version: 1, lanes, shares: busy }));
    w.window.set({
      poly: [400, 400, 600, 400, 600, 600, 400, 600],
      camX: 500,
      camZ: 500,
      camY: 400,
      draw: 600,
    });
    w.time = JULY;
    w.speed = 1;
    const seen = new Map<number, number>();
    let inView = 0;
    let beside = 0;
    let worst = Infinity;
    let [passed, clash] = [0, 0];
    const body = (i: number): { x: number; z: number; h: number } => {
      const [o, P] = [sys.veh!.slot[i]! * 4, w.agents.pos];
      return { x: P[o]!, z: P[o + 2]!, h: P[o + 3]! };
    };
    for (let t = 0; t < ticks; t++) {
      w.tick++;
      w.dt = 0.1;
      w.obstacles.rebuild(); // (as core.ts does: cars go round what stands by it)
      sys.tick(w, 0.1);
      const A = w.agents;
      for (let s = 0; s < A.count; s++) {
        const id = A.id[s]!;
        if (!id || seen.has(id)) continue;
        seen.set(id, A.kind[s]!);
        if (!(A.flags[s]! & FLAG_SOURCE) && w.window.zone(A.pos[4 * s]!, A.pos[4 * s + 2]!) === ZONE_VISIBLE)
          inView++;
      }
      A.endTick(FLAG_SOURCE);
      const V = sys.veh!;
      V.sort(sys.links!);
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i] || !isSlowKind(V.kind[i]!)) continue;
        expect(V.v[i]!).toBeLessThan(TOP_SPEED[V.kind[i]!]! * 1.35);
        expect(net.access![V.link[i]! >> 1]! & ACC_NO_BIKE).toBe(0);
      }
      // two vehicles overlap along a lane only side by side, with room between them
      for (let r = 0; r + 1 < V.live; r++)
        for (let q = r + 1; q < Math.min(r + 4, V.live); q++) {
          const i = V.order[r]!;
          const j = V.order[q]!;
          if (V.link[i] !== V.link[j] || V.lane[i] !== V.lane[j]) break;
          const gap = V.s[j]! - V.len[j]! - V.s[i]!;
          if (gap > -0.5) continue;
          beside++;
          // (one on its way round something that stands moves across and turned: its drawn body counts)
          if (V.over[i] || V.over[j]) {
            passed++;
            if (overlapObb(body(i), kindLook(V.kind[i]!), body(j), kindLook(V.kind[j]!))) clash++;
            continue;
          }
          const half = (kindLook(V.kind[i]!).width + kindLook(V.kind[j]!).width) / 2;
          worst = Math.min(worst, Math.abs(V.lat[i]! - V.lat[j]!) - half);
        }
    }
    const pos = Array.from(w.agents.pos.subarray(0, 400));
    return { sys, kinds: [...seen.values()], inView, beside, worst, passed, clash, pos };
  }

  it('ride within their own speed and streets, and cars pass only beside a cycle lane', () => {
    const r = run(1500);
    for (const k of [KIND.motorcycle, KIND.moped, KIND.bicycle, KIND.escooter])
      expect(r.kinds.filter((v) => v === k).length).toBeGreaterThan(0);
    expect(r.inView).toBe(0);
    expect(r.beside).toBeGreaterThan(0);
    expect(r.worst).toBeGreaterThan(0.2);
    expect(r.clash).toBe(0);
  });

  it('is deterministic', () => {
    expect(run(200).pos).toEqual(run(200).pos);
  });

  it('keep off big streets without a lane, and tunnels', () => {
    const net = grid();
    net.edgeCls.fill(4);
    net.edgeCls[1] = 6;
    net.edgeCls[3] = 1;
    net.edgeCls[4] = 6;
    net.edgeFlags[4]! |= EDGE_TUNNEL;
    const L = buildLinks(net);
    const T = new TwoWheel(
      net,
      L,
      parseCycling({
        version: 1,
        lanes: [
          [0, LANE_FWD],
          [3, LANE_FWD],
        ],
      }),
    );
    expect([0, 1, 2, 3, 4].map((e) => T.rideable(2 * e))).toEqual([true, true, false, false, false]);
    expect([T.lane[0], T.lane[1]]).toEqual([1, 0]);
  });
});

describe('people on bicycles', () => {
  it('ride on cycle paths, push elsewhere, and never appear or go in view', () => {
    const d = pedsFromNetwork(grid());
    const E = d.net.edgeFrom.length;
    const paths: number[] = [];
    for (let e = 0; e < E; e++) if (e % 3 !== 2 && d.net.edgeCls[e] !== WALK.steps) paths.push(e);
    const w = createWorld(7, { vehicles: 0, peds: 400 }, {}, 1000);
    w.cycling = parseCycling({ version: 1, paths, shares: busy });
    const sys = new PedSystem();
    void sys.init(w, 2);
    sys.setData(d, 400);
    w.window.set({
      poly: [400, 400, 600, 400, 600, 600, 400, 600],
      camX: 500,
      camZ: 500,
      camY: 300,
      draw: 600,
    });
    w.time = JULY;
    w.speed = 1;
    const last = new Map<number, [number, number]>();
    let rode = 0;
    let pushed = 0;
    let popped = 0;
    let fast = 0;
    let late = 0;
    for (let t = 0; t < 2500; t++) {
      w.tick++;
      w.dt = 0.1;
      sys.tick(w, 0.1);
      const P = sys.P!;
      const now = new Map<number, [number, number]>();
      for (let i = 0; i < P.n; i++) {
        if (!P.alive[i] || P.arch[i] !== ARCH.cyclist) continue;
        const s = P.slot[i]!;
        const at: [number, number] = [w.agents.pos[4 * s]!, w.agents.pos[4 * s + 2]!];
        const id = w.agents.id[s]!;
        now.set(id, at);
        const was = last.get(id);
        if (!was && t > 0 && w.window.zone(...at) === ZONE_VISIBLE) popped++;
        // (out of view people are placed every 4th tick)
        if (
          was &&
          !P.far[i] &&
          w.window.zone(...at) === ZONE_VISIBLE &&
          Math.hypot(at[0] - was[0], at[1] - was[1]) > 1.2
        )
          fast++;
        const on = sys.bikes!.rides(P.link[i]!);
        if (P.pose[i] !== (on ? POSE.sit : POSE.walk)) late++; // (the tick it comes to a new edge)
        if (on) rode++;
        else pushed++;
      }
      for (const [id, at] of last) if (!now.has(id) && w.window.zone(...at) === ZONE_VISIBLE) popped++;
      last.clear();
      for (const [k, v] of now) last.set(k, v);
      w.agents.endTick(FLAG_SOURCE);
    }
    expect(rode).toBeGreaterThan(1000);
    expect(pushed).toBeGreaterThan(0);
    expect(late / (rode + pushed)).toBeLessThan(0.03);
    expect(popped).toBe(0);
    expect(fast).toBe(0);
  });
});
