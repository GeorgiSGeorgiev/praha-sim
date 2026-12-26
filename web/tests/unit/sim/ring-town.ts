// A roundabout with four arms (or a tram line across it) and traffic from every side, for roundabouts.test.ts. Bodies
// are watched by the check of the tests (tests/lib/overlaps.ts), not by the driving code.
import { Rng } from '../../../src/core/rng';
import { ACC_ROUND, EDGE_ONEWAY, NODE_BOUNDARY, type NetworkData } from '../../../src/sim/data/network';
import { KIND } from '../../../src/sim/kinds';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { trackIndex } from '../../../src/sim/traffic/keep-clear';
import { TrackCrossings } from '../../../src/sim/traffic/track-crossings';
import { createWorld } from '../../../src/sim/world';
import { OverlapCheck } from '../../lib/overlaps';
import { RingTrams } from './ring-trams';

export const MID = 500;
const ARM_M = 180;
const ARMS = 4;

/** Ring of `radius` m, `lanes` lanes; the arms meet it at one node each (way in and way out). */
export function ringNet(radius: number, lanes = 1): NetworkData {
  const nodes: [number, number, number][] = [];
  const at = (deg: number, r: number): [number, number] => [
    MID + r * Math.cos((deg * Math.PI) / 180),
    MID + r * Math.sin((deg * Math.PI) / 180),
  ];
  for (let a = 0; a < ARMS; a++) nodes.push([...at(a * 90, radius), 0]);
  for (let a = 0; a < ARMS; a++) nodes.push([...at(a * 90, radius + ARM_M), NODE_BOUNDARY]);
  const edges: { a: number; b: number; ring: boolean; p: [number, number][] }[] = [];
  for (let a = 0; a < ARMS; a++) {
    // (counter-clockwise seen from above: z points south, so the angle goes down)
    const p: [number, number][] = [];
    for (let q = 0; q <= 6; q++) p.push(at(a * 90 - q * 15, radius));
    edges.push({ a, b: (a + ARMS - 1) % ARMS, ring: true, p });
  }
  for (let a = 0; a < ARMS; a++)
    edges.push({ a: ARMS + a, b: a, ring: false, p: [at(a * 90, radius + ARM_M), at(a * 90, radius)] });
  const E = edges.length;
  const vertStart = new Uint32Array(E + 1);
  const [vx, vz]: [number[], number[]] = [[], []];
  edges.forEach((e, k) => {
    vertStart[k] = vx.length;
    for (const [x, z] of e.p) {
      vx.push(x);
      vz.push(z);
    }
  });
  vertStart[E] = vx.length;
  const len = edges.map((e) =>
    e.p.slice(1).reduce((s, q, k) => s + Math.hypot(q[0] - e.p[k]![0], q[1] - e.p[k]![1]), 0),
  );
  return {
    nodeX: Float32Array.from(nodes.map((n) => n[0])),
    nodeZ: Float32Array.from(nodes.map((n) => n[1])),
    nodeFlags: Uint8Array.from(nodes.map((n) => n[2])),
    nodeId: Uint32Array.from(nodes.map((_, i) => i + 1)),
    edgeFrom: Uint32Array.from(edges.map((e) => e.a)),
    edgeTo: Uint32Array.from(edges.map((e) => e.b)),
    edgeId: Uint32Array.from(edges.map((_, i) => i)),
    edgeCls: Uint8Array.from(edges.map(() => 7)),
    lanesFwd: Uint8Array.from(edges.map(() => lanes)),
    lanesBwd: Uint8Array.from(edges.map(() => lanes)),
    speed: Float32Array.from(edges.map(() => 50 / 3.6)),
    edgeFlags: Uint8Array.from(edges.map((e) => (e.ring ? EDGE_ONEWAY : 0))),
    access: Uint8Array.from(edges.map((e) => (e.ring ? ACC_ROUND : 0))),
    length: Float32Array.from(len),
    vertStart,
    vx: Float32Array.from(vx),
    vz: Float32Array.from(vz),
    vy: new Float32Array(vx.length).fill(NaN),
    vflags: new Uint8Array(vx.length),
  };
}

export interface RingRun {
  seed: number;
  radius?: number;
  lanes?: number;
  /** Vehicles an hour from each arm. */
  flow: number | readonly number[];
  secs: number;
  /** Share of lorries. */
  long?: number;
  /** Way out of this arm is blocked from, until (s). */
  shut?: readonly [arm: number, from: number, to: number];
  /** Trams through it from both sides, one every so many seconds each. */
  trams?: number;
  /** Each step, after the vehicles moved. */
  after?: (r: RingTown, t: number) => void;
}

export type RingTown = ReturnType<typeof ringTown>;

export function ringTown(o: Pick<RingRun, 'radius' | 'lanes' | 'seed'>) {
  const net = ringNet(o.radius ?? 13, o.lanes);
  const w = createWorld(o.seed, { vehicles: 260, peds: 0 }, {}, 700);
  const sys = new TrafficSystem();
  void sys.init(w, 0);
  sys.setNetwork(net, 260);
  // (all of it in view: what nobody sees may be thinned out)
  const [a, b] = [MID - 230, MID + 230];
  w.window.set({ poly: [a, a, b, a, b, b, a, b], camX: MID, camZ: MID, camY: 150, draw: 500 });
  w.time = Date.UTC(2026, 11, 2, 2, 0);
  w.speed = 1;
  const L = sys.links!;
  const arm = (k: number, out: boolean): number => 2 * (ARMS + k) + (out ? 1 : 0);
  return { net, w, sys, L, V: sys.veh!, arm };
}

/** Traffic for a while: what came through, how long who waited at each entry, bodies in each other, who stood. */
export function ringRun(o: RingRun) {
  const t = ringTown(o);
  const { w, sys, L, V, arm } = t;
  const A = w.agents;
  const trams = o.trams ? new RingTrams(w, MID, o.trams) : null;
  if (trams) {
    // (as the traffic system lays them once the timetable is there)
    const path = sys['path']!;
    sys.tracks = new TrackCrossings(t.net, L, sys['junctions']!, path, trams.data, trackIndex(trams.data));
  }
  const onTrack = new Map<number, number>();
  const rng = new Rng(o.seed * 7919 + 5);
  const flow = (k: number): number => (typeof o.flow === 'number' ? o.flow : o.flow[k]!);
  const mine = new Set<number>();
  const due = [0, 1, 2, 3].map(() => rng.next() * 5);
  const wait = new Map<number, { arm: number; secs: number; still: number; stop: boolean }>();
  const still = new Map<number, number>();
  const check = new OverlapCheck();
  const res = {
    came: 0,
    through: 0,
    waits: [[], [], [], []] as number[][],
    stopped: 0,
    deep: 0,
    pair: '',
    stood: 0,
    inRing: 0,
    brake: 0,
    hard: [] as string[],
    wrongWay: 0,
    perMin: [] as number[],
    /** Trams: the longest one stood, how many came through; the longest a vehicle stood on the rails (s). */
    tramStood: 0,
    trams: 0,
    onRails: 0,
  };
  const before = new Map<number, number>();
  for (let k = 0; k < o.secs * 10; k++) {
    const now = k / 10;
    w.tick++;
    w.dt = 0.1;
    w.obstacles.rebuild();
    for (let q = 0; q < ARMS; q++) {
      if (now < due[q]!) continue;
      // (the queue reaches the edge of the map: nobody can come)
      const a0 = arm(q, false);
      let full = false;
      for (let i = 0; i < V.n; i++) full ||= V.alive[i] === 1 && V.link[i] === a0 && V.s[i]! - V.len[i]! < 32;
      if (full) {
        due[q] = now + 0.5;
        continue;
      }
      const kind = rng.next() < (o.long ?? 0) ? KIND.truck18 : KIND.car;
      const lane = Math.floor(rng.next() * (o.lanes ?? 1));
      const i = sys['window']!.spawnAt(w, V, 0, kind, arm(q, false), lane, 30, 9, 0);
      if (i >= 0) {
        mine.add(A.id[V.slot[i]!]!);
        res.came++;
        due[q] = now + (-Math.log(1 - rng.next()) * 3600) / flow(q);
      } else due[q] = now + 0.5;
    }
    trams?.step(now);
    sys.tick(w, 0.1);
    let live = 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const id = A.id[V.slot[i]!]!;
      if (!mine.has(id)) {
        sys.remove(w, i, false);
        continue;
      }
      live++;
      const l = V.link[i]!;
      const v = V.v[i]!;
      const q = (l >> 1) - ARMS;
      const x = wait.get(id);
      if (q >= 0 && !(l & 1)) {
        // on the way in: the time it takes over what an empty roundabout asks
        if (V.s[i]! > L.length[l]! - 60) {
          const e = x ?? { arm: q, secs: 0, still: 0, stop: false };
          e.secs += 0.1;
          if (v < 0.3) e.still += 0.1;
          if (v < 0.3) e.stop = true;
          wait.set(id, e);
        }
      } else if (x) {
        res.waits[x.arm]!.push(x.still);
        if (x.stop) res.stopped++;
        wait.delete(id);
      }
      if (L.round[l]! >= 0) {
        const b = ((before.get(id) ?? v) - v) / 0.1;
        if (b > 3.5)
          res.hard.push(
            `${now} ${id} b${b.toFixed(1)} v${v.toFixed(1)} why${V.why[i]} by${V.whySlot[i]! >= 0 ? A.id[V.whySlot[i]!] : -1} l${l} s${V.s[i]!.toFixed(1)}/${L.length[l]!.toFixed(1)} next${V.next[i]}`,
          );
        res.brake = Math.max(res.brake, b);
        const p = V.slot[i]! * 4;
        const [rx, rz] = [A.pos[p]! - MID, A.pos[p + 2]! - MID];
        // counter-clockwise from above: x east, z south
        if (rx * Math.sin(A.pos[p + 3]!) - rz * Math.cos(A.pos[p + 3]!) > 0 && V.s[i]! > 6) res.wrongWay++;
      }
      before.set(id, v);
      if (trams) {
        const p = V.slot[i]! * 4;
        const inside = Math.hypot(A.pos[p]! - MID, A.pos[p + 2]! - MID) < 40;
        const on = inside && v < 0.2 && trams.off(A.pos[p]!, A.pos[p + 2]!) < 2.2;
        onTrack.set(id, on ? (onTrack.get(id) ?? 0) + 0.1 : 0);
        res.onRails = Math.max(res.onRails, onTrack.get(id)!);
      }
      const s = v < 0.2 ? (still.get(id) ?? 0) + 0.1 : 0;
      still.set(id, s);
      if (!o.shut || now > o.shut[2] || now < o.shut[1]) res.stood = Math.max(res.stood, s);
      if (o.shut && l === arm(o.shut[0], true))
        V.hold[i] = now >= o.shut[1] && now < o.shut[2] && V.s[i]! < 26 ? 26 : Infinity;
    }
    res.through = res.came - live;
    if (trams) [res.tramStood, res.trams] = [trams.stood, trams.through];
    if (k % 600 === 599) res.perMin.push(res.through - res.perMin.reduce((s, x) => s + x, 0));
    o.after?.(t, now);
    A.endTick(FLAG_SOURCE);
    if (k % 2 === 0)
      for (const p of check.find(A, [MID - 85, MID - 85, MID + 85, MID + 85], (s) => s, 0.05).vehicles)
        if (p.depth > res.deep) {
          res.deep = p.depth;
          res.pair = `${now}s ${A.kind[p.a]}/${A.kind[p.b]} ${A.pos[p.a * 4]!.toFixed(1)},${A.pos[p.a * 4 + 2]!.toFixed(1)} ${A.pos[p.b * 4]!.toFixed(1)},${A.pos[p.b * 4 + 2]!.toFixed(1)}`;
        }
  }
  return { ...res, t };
}
