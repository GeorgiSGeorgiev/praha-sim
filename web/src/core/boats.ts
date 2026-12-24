// Boats on the Vltava: how many are out by month, hour, weather and discharge, and how they sail along the ways
// that pack/boats.py found on the real water (boats.json): keeping off each other, one at a time through the
// locks, with their stops. Speeds are real (the clock runs faster than anything moves, as for trams); times
// in a lock are shortened (data/curated/game/boat_routes.yaml, estimates). No three.js: drawn by render/boats.
import { Rng } from './rng';

export interface BoatRoute {
  id: string;
  closed: boolean;
  p: number[];
  y: number[];
  room: number[];
  /** [lock, from, to] in metres along the way. */
  locks: [number, number, number][];
  /** [at, seconds]. */
  stops: [number, number][];
}
export interface BoatFleet {
  id: string;
  model: string;
  name: { cs: string; en: string };
  routes: string[];
  n: number;
  kmh: number;
  hours: [number, number];
  month: number[];
  rain: number;
  /** Length, beam and height (m); the discharge from which they stay in port (m³/s). */
  size: [number, number, number];
  maxQ: number;
}
export interface MooredBoat {
  model: string;
  name: { cs: string; en: string } | null;
  x: number;
  z: number;
  y: number;
  a: number;
  size: [number, number, number];
}
export interface BoatsFile {
  version: number;
  locks: { id: string; wait: number }[];
  routes: BoatRoute[];
  fleets: BoatFleet[];
  moored: MooredBoat[];
  weirs: { id: string; fall: number; y: number; p: number[] }[];
}

export interface Way {
  r: BoatRoute;
  /** Metres along the way at each point, and all of it. */
  s: Float32Array;
  len: number;
  /** Direction at each point, over a few points: what sails beside the line swings round its corners. */
  dir: Float32Array;
}

export interface Boat {
  f: BoatFleet;
  w: Way;
  s: number;
  v: number;
  /** Own cruising speed (m/s), and place beside the line as a share of the room there (−1 … 1). */
  speed: number;
  lane: number;
  /** Metres to the right to let another pass. */
  dodge: number;
  dodgeTo: number;
  /** Speed the others allow (m/s). */
  allow: number;
  /** Seconds left at a stop; the last stop served. */
  hold: number;
  served: number;
  /** Lock it holds and how far the water has moved there (0–1). */
  lock: number;
  filled: number;
  /** 0–1: faded in; out: on its way home. */
  up: number;
  out: boolean;
  /** Seconds it has stood behind another. */
  stuck: number;
  x: number;
  y: number;
  z: number;
  h: number;
}

export interface Conditions {
  hour: number;
  month: number;
  /** mm/h; m³/s at Chuchle (0: normal). */
  rain: number;
  q: number;
}

const FADE_S = 3;
const ACCEL = 0.25;
const LOOK_EVERY_S = 0.25;
/** Boats wait this far before a lock, so the one coming out can pass. */
const LOCK_WAIT_M = 45;
/** Boats come and go out of sight, or at this distance from the viewer. */
const FAR_M = 700;
const GAP_M = 5;
/** Free water at a pier before the next one comes in to turn there. */
const BERTH_M = 45;
/** Longer than any stop at a pier or in a lock. */
const PATIENCE_S = 240;

/** How many of a fleet are out now. */
export function boatsOut(f: BoatFleet, c: Conditions): number {
  if (c.q > f.maxQ || c.hour < f.hours[0] || c.hour >= f.hours[1]) return 0;
  const wet = Math.min(1, c.rain / 1.5);
  // the first and the last hour are quieter
  const edge = Math.min(1, 0.35 + Math.min(c.hour - f.hours[0], f.hours[1] - c.hour) * 0.4);
  const n = f.n * (f.month[c.month - 1] ?? 0) * (1 + (f.rain - 1) * wet) * edge;
  return f.n === 1 ? (n >= 0.25 ? 1 : 0) : Math.round(n);
}

export function wayOf(r: BoatRoute): Way {
  const n = r.y.length;
  const s = new Float32Array(n);
  for (let i = 1; i < n; i++)
    s[i] = s[i - 1]! + Math.hypot(r.p[2 * i]! - r.p[2 * i - 2]!, r.p[2 * i + 1]! - r.p[2 * i - 1]!);
  const dir = new Float32Array(2 * n);
  const m = r.closed ? n - 1 : n; // (the last point of a loop is its first)
  const at = (i: number): number => (r.closed ? (i + m) % m : Math.min(n - 1, Math.max(0, i)));
  for (let i = 0; i < n; i++) {
    let x = 0;
    let z = 0;
    for (let k = -3; k < 3; k++) {
      x += r.p[2 * at(i + k + 1)]! - r.p[2 * at(i + k)]!;
      z += r.p[2 * at(i + k + 1) + 1]! - r.p[2 * at(i + k) + 1]!;
    }
    const l = Math.hypot(x, z) || 1;
    dir[2 * i] = x / l;
    dir[2 * i + 1] = z / l;
  }
  return { r, s, len: s[n - 1]!, dir };
}

/** A point of a way: x, z, height, room, and the direction there. */
export function along(w: Way, at: number, out: Float64Array): void {
  const { r, s, len } = w;
  let d = at;
  if (r.closed) d = ((d % len) + len) % len;
  else d = Math.min(len, Math.max(0, d));
  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (s[m]! <= d) lo = m;
    else hi = m;
  }
  const t = (d - s[lo]!) / Math.max(1e-6, s[hi]! - s[lo]!);
  const ax = r.p[2 * lo]!;
  const az = r.p[2 * lo + 1]!;
  const bx = r.p[2 * hi]!;
  const bz = r.p[2 * hi + 1]!;
  const ux = w.dir[2 * lo]! + (w.dir[2 * hi]! - w.dir[2 * lo]!) * t;
  const uz = w.dir[2 * lo + 1]! + (w.dir[2 * hi + 1]! - w.dir[2 * lo + 1]!) * t;
  const l = Math.hypot(ux, uz) || 1;
  out[0] = ax + (bx - ax) * t;
  out[1] = az + (bz - az) * t;
  out[2] = r.y[lo]! + (r.y[hi]! - r.y[lo]!) * t;
  out[3] = r.room[lo]! + (r.room[hi]! - r.room[lo]!) * t;
  out[4] = ux / l;
  out[5] = uz / l;
}

/** From the line to the boat's own place beside it. */
function aside(p: Float64Array, b: Boat): void {
  const o = Math.max(-p[3]!, Math.min(p[3]!, b.lane * p[3]! + b.dodge));
  p[0]! -= p[5]! * o;
  p[1]! += p[4]! * o;
}

export class BoatFleets {
  readonly boats: Boat[] = [];
  private readonly ways = new Map<string, Way>();
  private readonly rnd: () => number;
  /** Per lock: the boat in it. */
  private readonly inLock: (Boat | null)[];
  private lookT = 0;
  private first = true;
  private readonly a = new Float64Array(6);
  private readonly b = new Float64Array(6);

  constructor(
    readonly file: BoatsFile,
    seed = 7,
  ) {
    for (const r of file.routes) this.ways.set(r.id, wayOf(r));
    this.inLock = file.locks.map(() => null);
    const rng = new Rng(seed);
    this.rnd = () => rng.next();
  }

  /** The clock was set to another time: boats are where they are then, at once. */
  jump(): void {
    this.first = true;
  }

  /** `dt`: seconds as boats move (0 while paused), `real`: for fades. */
  update(dt: number, real: number, c: Conditions, eyeX: number, eyeZ: number): void {
    this.lookT -= real;
    if (this.lookT <= 0) {
      this.lookT = LOOK_EVERY_S;
      this.staff(c, eyeX, eyeZ);
      if (dt > 0) this.lookout();
    }
    for (let i = this.boats.length - 1; i >= 0; i--) {
      const b = this.boats[i]!;
      const to = b.out ? 0 : 1;
      b.up += Math.sign(to - b.up) * Math.min(Math.abs(to - b.up), real / FADE_S);
      if (b.out && b.up <= 0) {
        if (b.lock >= 0) this.inLock[b.lock] = null;
        this.boats.splice(i, 1);
        continue;
      }
      if (dt > 0) this.sail(b, dt);
    }
  }

  private staff(c: Conditions, eyeX: number, eyeZ: number): void {
    for (const f of this.file.fleets) {
      const want = boatsOut(f, c);
      let n = 0;
      for (const b of this.boats) if (b.f === f && !b.out) n++;
      for (let k = n; k < want; k++) if (!this.launch(f, eyeX, eyeZ, this.first)) break;
      for (const b of this.boats) {
        if (n <= want) break;
        const seen = Math.hypot(b.x - eyeX, b.z - eyeZ) < FAR_M;
        const atPier = b.hold > 0 && b.served === 0;
        if (b.f !== f || b.out || b.lock >= 0 || (seen && !atPier && c.q <= f.maxQ && !this.first)) continue;
        b.out = true;
        n--;
      }
    }
    this.first = false;
  }

  /** A new boat: anywhere out of sight, or (at the start) anywhere. */
  private launch(f: BoatFleet, eyeX: number, eyeZ: number, anywhere: boolean): boolean {
    for (let k = 0; k < 12; k++) {
      const w = this.ways.get(f.routes[Math.floor(this.rnd() * f.routes.length)]!);
      if (!w) return false;
      const s = this.rnd() * w.len;
      along(w, s, this.a);
      if (!anywhere && Math.hypot(this.a[0]! - eyeX, this.a[1]! - eyeZ) < FAR_M) continue;
      const L = f.size[0];
      if (w.r.locks.some(([, a, b]) => s > a - L - LOCK_WAIT_M && s < b + L)) continue;
      const free = this.boats.every(
        (o) => Math.hypot(o.x - this.a[0]!, o.z - this.a[1]!) > (L + o.f.size[0]) / 2 + 2 * GAP_M,
      );
      if (!free) continue;
      const small = L < 6;
      const b: Boat = {
        f,
        w,
        s,
        v: f.kmh / 3.6,
        speed: (f.kmh / 3.6) * (small ? 0.6 + 0.7 * this.rnd() : 0.92 + 0.14 * this.rnd()),
        lane: small ? (this.rnd() * 2 - 1) * 0.85 : 0,
        dodge: 0,
        dodgeTo: 0,
        allow: Infinity,
        hold: 0,
        served: -1,
        lock: -1,
        filled: 0,
        up: 0,
        out: false,
        stuck: 0,
        x: 0,
        y: 0,
        z: 0,
        h: 0,
      };
      this.place(b);
      this.boats.push(b);
      return true;
    }
    return false;
  }

  /** Who is ahead: slower behind another, to the right for one that comes. */
  private lookout(): void {
    const B = this.boats;
    for (const b of B) {
      b.allow = Infinity;
      b.dodgeTo = 0;
    }
    for (const b of B) {
      const ux = Math.cos(b.h);
      const uz = Math.sin(b.h);
      for (const o of B) {
        if (o === b) continue;
        const dx = o.x - b.x;
        const dz = o.z - b.z;
        const ahead = dx * ux + dz * uz;
        const half = (b.f.size[0] + o.f.size[0]) / 2;
        const reach = half + GAP_M + b.v * 9;
        if (ahead <= 0 || ahead > reach) continue;
        const right = -dx * uz + dz * ux;
        const facing = Math.cos(o.h - b.h);
        const across = Math.abs(Math.sin(o.h - b.h)) * o.f.size[0] * 0.5;
        const wide = (b.f.size[1] + o.f.size[1]) / 2 + 1.2 + across;
        if (Math.abs(right) > wide) continue;
        if (facing < -0.3) {
          // both go to the right, as far as the water allows
          b.dodgeTo = Math.max(b.dodgeTo, wide - right);
          if (ahead < half + GAP_M) b.allow = Math.min(b.allow, 0.6);
          continue;
        }
        // small ones go round, others stay behind; of two that cross, the one with the other on its left goes
        if (b.f.size[0] < 6) {
          b.dodgeTo = Math.max(b.dodgeTo, wide - right);
          b.allow = Math.min(b.allow, 0.35);
          continue;
        }
        if (facing < 0.5 && right < 0) continue;
        b.allow = Math.min(b.allow, Math.max(0, (ahead - half - GAP_M) / 6 + Math.max(0, facing) * o.v));
      }
    }
  }

  private sail(b: Boat, dt: number): void {
    const { r, len } = b.w;
    const L = b.f.size[0];
    if (b.hold > 0) {
      b.hold -= dt;
      b.v = 0;
      if (b.lock >= 0) b.filled = Math.min(1, b.filled + dt / this.file.locks[b.lock]!.wait);
      return;
    }
    // held up for long: it creeps on (two that wait for each other)
    b.stuck = b.allow < 0.2 ? b.stuck + dt : 0;
    let want = Math.min(b.speed, b.stuck > PATIENCE_S ? Math.max(b.allow, 0.5) : b.allow);
    const stopAt = (d: number): void => {
      want = Math.min(want, Math.sqrt(2 * ACCEL * Math.max(0, d)) + (d > 0.3 ? 0.15 : 0));
    };
    for (let k = 0; k < r.stops.length; k++) {
      let d = r.stops[k]![0] - b.s;
      if (r.closed && d < -1) d += len;
      if (k === b.served) {
        if (d > 30 && d < len - 30) b.served = -1;
        continue;
      }
      if (d < 0 || d > 200) continue;
      if (b.hold <= 0 && this.taken(b, k)) {
        stopAt(d - BERTH_M - L / 2);
        continue;
      }
      if (d > 60) continue;
      stopAt(d);
      if (d < 0.5) {
        b.served = k;
        b.hold = r.stops[k]![1];
        if (b.out) b.hold = FADE_S * 4;
      }
    }
    for (const [lock, s0, s1] of r.locks) {
      if (b.lock === lock && b.s > s0 - LOCK_WAIT_M - L && b.s < s1 + L) {
        const mid = (s0 + s1) / 2;
        if (b.filled < 1 && b.s < mid + 1) {
          stopAt(mid - b.s);
          if (mid - b.s < 0.5) b.hold = this.file.locks[lock]!.wait;
        }
        if (b.s > s1 + L / 2) {
          this.inLock[lock] = null;
          b.lock = -1;
          b.filled = 0;
        }
        continue;
      }
      const d = s0 - LOCK_WAIT_M - L / 2 - b.s;
      if (d < -4 || d > 60) continue;
      if (this.inLock[lock]) stopAt(d);
      else if (d < 12) {
        this.inLock[lock] = b;
        b.lock = lock;
        b.filled = 0;
      }
    }
    b.v += Math.sign(want - b.v) * Math.min(Math.abs(want - b.v), (want < b.v ? 3 : 1) * ACCEL * dt);
    b.s += b.v * dt;
    if (r.closed) b.s %= len;
    else if (b.s > len - 40) b.out = true; // out of the area: another takes its place
    b.dodge += Math.sign(b.dodgeTo - b.dodge) * Math.min(Math.abs(b.dodgeTo - b.dodge), 0.5 * dt);
    this.place(b);
  }

  /** Another boat of this way lies at stop k or is just leaving it. */
  private taken(b: Boat, k: number): boolean {
    const at = b.w.r.stops[k]![0];
    for (const o of this.boats) {
      if (o === b || o.w !== b.w) continue;
      let d = o.s - at;
      if (b.w.r.closed) d -= Math.round(d / b.w.len) * b.w.len;
      if (d > -BERTH_M / 2 && d < BERTH_M + o.f.size[0] / 2 && (d > 0 || o.hold > 0 || o.s > b.s))
        return true;
    }
    return false;
  }

  /** Position and heading: the bow and the stern both follow the way, so a long hull cuts the curves. */
  private place(b: Boat): void {
    const q = b.f.size[0] * 0.3;
    along(b.w, b.s + q, this.a);
    along(b.w, b.s - q, this.b);
    aside(this.a, b);
    aside(this.b, b);
    b.x = (this.a[0]! + this.b[0]!) / 2;
    b.z = (this.a[1]! + this.b[1]!) / 2;
    b.h = Math.atan2(this.a[1]! - this.b[1]!, this.a[0]! - this.b[0]!);
    b.y = (this.a[2]! + this.b[2]!) / 2;
    if (b.lock < 0) return;
    // in the lock the hull rises or sinks with the water, not along the way
    for (const [lock, s0, s1] of b.w.r.locks) {
      if (lock !== b.lock || b.s < s0 - 80 || b.s > s1 + 80) continue;
      along(b.w, s0, this.a);
      along(b.w, s1, this.b);
      if (b.s > s0 && b.s < s1) b.y = this.a[2]! + (this.b[2]! - this.a[2]!) * b.filled;
    }
  }
}
