// A tram junction of three double-track lines (M9 round 1, scene C): west, east and south, with every curve between
// them, and trams of all types that come to it from random seeds. Bodies are watched by the check of the tests.
import { REAL_TIME } from '../../../src/core/clock';
import { Rng } from '../../../src/core/rng';
import { MODE, type TransitData } from '../../../src/sim/data/transit';
import { TransitSystem } from '../../../src/sim/transit';
import { createWorld } from '../../../src/sim/world';
import { OverlapCheck } from '../../lib/overlaps';

type Line = [number, number][];
/** Half the distance between the two tracks of a line, the radius of a curve's inner track, how far lines lead (m). */
const HALF_M = 1.55;
const R_M = 22;
const FAR_M = 130;

/** From direction a to direction b (0 east, 1 south, 2 west) through the junction, on the right-hand track. */
export function route(a: number, b: number): Line {
  const dir = [[1, 0], [0, 1], [-1, 0]] as const; // prettier-ignore
  const [ax, az] = dir[a]!;
  const [bx, bz] = dir[b]!;
  // coming in it heads for the middle; the right-hand side of heading (hx, hz) is (-hz, hx)
  const p: Line = [];
  const inX = (d: number): [number, number] => [ax * d + az * HALF_M, az * d - ax * HALF_M];
  const outX = (d: number): [number, number] => [bx * d - bz * HALF_M, bz * d + bx * HALF_M];
  if (ax === -bx && az === -bz) {
    for (let d = FAR_M; d >= -FAR_M; d -= 5) p.push(inX(d));
    return p;
  }
  // the two lines meet at c; the arc is tangent to both, its radius that of the inner or the outer track
  const c: [number, number] = [ax !== 0 ? outX(0)[0] : inX(0)[0], ax !== 0 ? inX(0)[1] : outX(0)[1]];
  const right = -ax * bz + az * bx > 0;
  const r = right ? R_M : R_M + 2 * HALF_M;
  for (let d = FAR_M; d > r; d -= 5) p.push([c[0] + ax * d, c[1] + az * d]);
  const m: [number, number] = [c[0] + (ax + bx) * r, c[1] + (az + bz) * r];
  for (let k = 0; k <= 16; k++) {
    const u = ((k / 16) * Math.PI) / 2;
    p.push([
      m[0] - bx * r * Math.cos(u) - ax * r * Math.sin(u),
      m[1] - bz * r * Math.cos(u) - az * r * Math.sin(u),
    ]);
  }
  for (let d = r + 5; d <= FAR_M; d += 5) p.push([c[0] + bx * d, c[1] + bz * d]);
  return p;
}

export interface Trip {
  line: Line;
  /** Seconds after the start it leaves, and its speed (m/s). */
  at: number;
  v?: number;
}

/** Timetable data of these trips alone, on a weekday from 10:00. */
export function timetable(trips: Trip[]): TransitData {
  const n = trips.length;
  const order = trips.map((_, i) => i).sort((a, b) => trips[a]!.at - trips[b]!.at);
  const T = order.map((i) => trips[i]!);
  const len = (l: Line): number[] => {
    const out = [0];
    for (let i = 1; i < l.length; i++)
      out.push(out[i - 1]! + Math.hypot(l[i]![0] - l[i - 1]![0], l[i]![1] - l[i - 1]![1]));
    return out;
  };
  const sd = T.map((t) => len(t.line));
  const start = [0];
  for (const t of T) start.push(start[start.length - 1]! + t.line.length);
  const pts = T.flatMap((t) => t.line);
  const ends = T.flatMap((t) => [t.line[0]!, t.line[t.line.length - 1]!]);
  const secs = T.map((t, i) => Math.round(sd[i]![sd[i]!.length - 1]! / (t.v ?? 8)));
  return {
    days: [20261202, 20261205, 20261206],
    routeMode: new Uint8Array([MODE.tram]),
    routeColor: new Uint32Array([0xff0000]),
    stopX: Float32Array.from(ends, (p) => p[0]),
    stopZ: Float32Array.from(ends, (p) => p[1]),
    stopFlags: new Uint8Array(2 * n),
    shapeStart: Uint32Array.from(start),
    sx: Float32Array.from(pts, (p) => p[0]),
    sz: Float32Array.from(pts, (p) => p[1]),
    sy: new Float32Array(pts.length).fill(NaN),
    svf: new Uint8Array(pts.length),
    sd: Float32Array.from(sd.flat()),
    patShape: Uint16Array.from(T, (_, i) => i),
    patStart: Uint32Array.from({ length: n + 1 }, (_, i) => 2 * i),
    patStop: Uint16Array.from({ length: 2 * n }, (_, i) => i),
    patDist: Float32Array.from(sd.flatMap((s) => [0, s[s.length - 1]!])),
    profPattern: Uint16Array.from(T, (_, i) => i),
    profStart: Uint32Array.from({ length: n + 1 }, (_, i) => 2 * i),
    arr: Uint16Array.from(secs.flatMap((s) => [0, s])),
    dep: Uint16Array.from(secs.flatMap((s) => [0, s])),
    tripRoute: new Uint16Array(n),
    tripProfile: Uint32Array.from(T, (_, i) => i),
    tripStart: Uint32Array.from(T, (t) => 36000 + Math.round(t.at)),
    tripDays: new Uint8Array(n).fill(1),
    maxDuration: Math.max(...secs),
  };
}

export interface Yard {
  /** Seconds until all had passed; over: they did. */
  secs: number;
  over: boolean;
  /** The deepest two trams reached into each other (m), for how long they touched (s), and where. */
  deep: number;
  touch: number;
  pair: string;
  /** The longest one stood (s). */
  stood: number;
}

/** Runs these trips, all in view, until they are through or for `most` seconds. */
export function yard(trips: Trip[], most = 400, watch?: (sys: TransitSystem, secs: number) => void): Yard {
  const w = createWorld(1, { vehicles: 10, peds: 10 }, {}, 200);
  const sys = new TransitSystem();
  void sys.init(w, 0);
  const d = timetable(trips);
  sys.setData(d);
  w.speed = REAL_TIME;
  const f = 200;
  w.window.set({ poly: [-f, -f, f, -f, f, f, -f, f], camX: 0, camZ: 0, camY: 200, draw: 400 });
  w.time = Date.UTC(2026, 11, 2, 9, 0, 0);
  const check = new OverlapCheck();
  const out: Yard = { secs: 0, over: false, deep: 0, touch: 0, pair: '', stood: 0 };
  const A = w.agents;
  const last = Math.max(...trips.map((t) => t.at));
  const still = new Map<number, number>();
  for (let k = 0; k < most * 10; k++) {
    w.tick++;
    w.dt = 0.1;
    w.time += 100;
    w.obstacles.rebuild();
    sys.tick(w);
    A.endTick(0);
    watch?.(sys, k / 10);
    const one = (s: number): number => sys['sectionKey'](s);
    // (each line's first and last metres are its ends: there is no more track to queue on)
    const hits = check.find(A, [-100, -100, 100, 100], one, 0.05, true).vehicles;
    if (hits.length) out.touch += 0.1;
    for (const h of hits)
      if (h.depth > out.deep) {
        out.deep = h.depth;
        const p = (s: number): string =>
          `${one(s)}k${A.kind[s]}(${A.pos[s * 4]!.toFixed(1)},${A.pos[s * 4 + 2]!.toFixed(1)})`;
        out.pair = `${(k / 10).toFixed(1)}s ${p(h.a)} ${p(h.b)}`;
      }
    let near = 0;
    for (let s = 0; s < A.count; s++) {
      if (!A.id[s] || Math.max(Math.abs(A.pos[s * 4]!), Math.abs(A.pos[s * 4 + 2]!)) > 100) continue;
      near++;
      const t = A.vel[s]! < 0.1 ? (still.get(s) ?? 0) + 0.1 : 0;
      still.set(s, t);
      out.stood = Math.max(out.stood, t);
    }
    out.secs = k / 10;
    if (k / 10 > last + 45 && !near) {
      out.over = true;
      break;
    }
  }
  return out;
}

/** `n` trams on random ways within `span` seconds. */
export function randomTrips(seed: number, n: number, span: number): Trip[] {
  const rng = new Rng(seed * 104729 + 7);
  const free = [0, 0, 0].map(() => rng.next() * 20);
  return Array.from({ length: n }, () => {
    const a = Math.floor(rng.next() * 3);
    const b = (a + 1 + Math.floor(rng.next() * 2)) % 3;
    const at = free[a]!;
    free[a] = at + 12 + (rng.next() * span * 3) / n;
    return { line: route(a, b), at, v: 5 + rng.next() * 5 };
  });
}
