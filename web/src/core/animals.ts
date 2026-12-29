// Squirrels in the parks and coypu on the river (animals.json, pipeline content/animals.py; facts:
// data/curated/animals.A1.yaml). Every way was cleared of houses, trees, walls and roads when it was made; how
// many there are and what they do when are estimates of the game. No three.js: render/animals draws them.

/** A number 0–1 of its own for (a, b, c). */
function hash(a: number, b: number, c = 0): number {
  const r = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return r - Math.floor(r);
}

export interface AnimalPlace {
  id: string;
  animal: 'pigeon' | 'squirrel' | 'coypu';
  x: number;
  z: number;
  r: number;
  /** x, z of free places on the ground. */
  spots?: number[];
  /** Pigeons: the height of their rounds, clear of the roofs (m over the ground). */
  high?: number;
  /** Squirrels: x, z, height of each tree of a run. */
  runs?: number[][];
  /** Coypu: ways in the water along the bank (x, z …). */
  swims?: number[][];
  /** The water's level at each of them (m). */
  levels?: number[];
}
export interface AnimalsFile {
  version: number;
  places: AnimalPlace[];
}

/** What the squirrel does: on the ground, or on the bark with its head up (1) or down (−1). */
export interface AnimalPose {
  x: number;
  z: number;
  /** Over the ground there, or over the water (m). */
  up: number;
  h: number;
  climb: number;
  /** 0–1: how far it is through a hop; its speed (m/s). */
  hop: number;
  v: number;
}

/** Metres a second on the ground and on the bark; seconds it rests in a tree and listens on the ground. */
const RUN_MS = 3.2;
const CLIMB_MS = 1.5;
const REST_S = [3, 14] as const;
const LISTEN_S = 1.6;
/** Length of a hop (m). */
const HOP_M = 0.55;
/** The bark as drawn, from the middle of the trunk (share of the height; most kinds, render/trees/kinds.ts). */
const TRUNK = 0.022;
/** It climbs to just under the crown. */
const climbTo = (h: number): number => Math.min(3.4, 0.24 * h);

/** One squirrel on its run, there and back. */
export class SquirrelRun {
  /** Per leg: from, to (indices of trees), its start (s) and its rests. */
  private readonly legs: { a: number; b: number; at: number; rest: number; listen: number }[] = [];
  readonly total: number;

  constructor(
    readonly run: readonly number[],
    seed: number,
  ) {
    const n = run.length / 3;
    let t = 0;
    for (let k = 0; k < 2 * (n - 1); k++) {
      const a = k < n - 1 ? k : 2 * (n - 1) - k;
      const b = k < n - 1 ? k + 1 : a - 1;
      const rest = REST_S[0] + (REST_S[1] - REST_S[0]) * hash(seed, k);
      const listen = LISTEN_S * (0.4 + hash(seed, k, 5));
      this.legs.push({ a, b, at: t, rest, listen });
      t += rest + this.moves(a, b) + listen;
    }
    this.total = t;
  }

  private way(a: number, b: number): number {
    const R = this.run;
    const gap = Math.hypot(R[3 * b]! - R[3 * a]!, R[3 * b + 1]! - R[3 * a + 1]!);
    return Math.max(0.2, gap - TRUNK * (R[3 * a + 2]! + R[3 * b + 2]!));
  }
  private moves(a: number, b: number): number {
    const R = this.run;
    return (climbTo(R[3 * a + 2]!) + climbTo(R[3 * b + 2]!)) / CLIMB_MS + this.way(a, b) / RUN_MS;
  }

  pose(time: number, o: AnimalPose): void {
    const t = ((time % this.total) + this.total) % this.total;
    let k = this.legs.length - 1;
    while (k > 0 && this.legs[k]!.at > t) k--;
    const L = this.legs[k]!;
    const R = this.run;
    const [ax, az, ha] = [R[3 * L.a]!, R[3 * L.a + 1]!, R[3 * L.a + 2]!];
    const [bx, bz, hb] = [R[3 * L.b]!, R[3 * L.b + 1]!, R[3 * L.b + 2]!];
    const d = Math.hypot(bx - ax, bz - az);
    const [ux, uz] = [(bx - ax) / d, (bz - az) / d];
    const [ra, rb] = [TRUNK * ha, TRUNK * hb];
    const [ca, cb] = [climbTo(ha), climbTo(hb)];
    o.h = Math.atan2(uz, ux);
    o.hop = o.v = 0;
    let s = t - L.at - L.rest;
    // on the side of the trunk towards the next tree: head up while it rests, then down
    if (s < ca / CLIMB_MS) {
      o.climb = s < 0 ? 1 : -1;
      o.up = s < 0 ? ca : ca - s * CLIMB_MS;
      o.v = s < 0 ? 0 : CLIMB_MS;
      o.x = ax + ux * ra;
      o.z = az + uz * ra;
      return;
    }
    s -= ca / CLIMB_MS;
    const way = this.way(L.a, L.b);
    const half = way / 2 / RUN_MS;
    o.climb = 0;
    if (s < 2 * half + L.listen) {
      // half way it sits up and listens
      const w = s < half ? s * RUN_MS : s < half + L.listen ? way / 2 : (s - L.listen) * RUN_MS;
      const still = s >= half && s < half + L.listen;
      o.hop = still ? 0 : (w / HOP_M) % 1;
      o.v = still ? 0 : RUN_MS;
      o.up = still ? 0 : 0.09 * Math.sin(Math.PI * o.hop);
      o.x = ax + ux * (ra + w);
      o.z = az + uz * (ra + w);
      return;
    }
    s -= 2 * half + L.listen;
    o.climb = 1;
    o.up = Math.min(cb, s * CLIMB_MS);
    o.v = CLIMB_MS;
    // it goes round to the other side, where the next leg begins, while it climbs
    const N = this.legs[(k + 1) % this.legs.length]!;
    const [nx, nz] = [R[3 * N.b]!, R[3 * N.b + 1]!];
    const to = Math.atan2(nz - bz, nx - bx);
    const from = Math.atan2(-uz, -ux);
    let turn = to - from;
    turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
    const a = from + turn * Math.min(1, o.up / cb);
    o.x = bx + Math.cos(a) * rb;
    o.z = bz + Math.sin(a) * rb;
    o.h = a;
  }
}

const SWIM_MS = 0.45;
/** How deep it lies in the water (m). */
const DRAUGHT = 0.12;

/** A coypu swims along the bank, turns and comes back. */
export class Swim {
  private readonly s: number[] = [0];
  constructor(readonly way: readonly number[]) {
    for (let k = 2; k < way.length; k += 2)
      this.s.push(this.s.at(-1)! + Math.hypot(way[k]! - way[k - 2]!, way[k + 1]! - way[k - 1]!));
  }
  get length(): number {
    return this.s.at(-1)!;
  }
  pose(time: number, o: AnimalPose): void {
    const L = this.length;
    // slower towards the ends, where it turns round
    const p = (time * SWIM_MS * Math.PI) / (2 * L);
    const at = L * (0.5 - 0.5 * Math.cos(p));
    const fwd = Math.sin(p) >= 0;
    let k = 1;
    while (k < this.s.length - 1 && this.s[k]! < at) k++;
    const w = this.way;
    const f = (at - this.s[k - 1]!) / Math.max(0.01, this.s[k]! - this.s[k - 1]!);
    const [ax, az, bx, bz] = [w[2 * k - 2]!, w[2 * k - 1]!, w[2 * k]!, w[2 * k + 1]!];
    o.x = ax + (bx - ax) * f;
    o.z = az + (bz - az) * f;
    // it swings round within the last metre of the way
    const turn = Math.PI * Math.min(1, Math.max(0, 0.5 - Math.sin(p) * 2));
    o.h = Math.atan2(bz - az, bx - ax) + (fwd || Math.sin(p) > -0.25 ? turn : Math.PI);
    o.up = -DRAUGHT + 0.012 * Math.sin(time * 1.9);
    o.climb = o.hop = 0;
    o.v = SWIM_MS;
  }
}

/** Which share of a kind is out now (`day`: 0 at sunrise, 1 at sunset; rain mm/h; river's extra flow). */
export function animalsOut(
  a: AnimalPlace['animal'],
  c: { day: number; rain: number; q: number; month: number },
): number {
  if (a === 'squirrel') {
    const light = c.day > 0.02 && c.day < 0.96 ? 1 : 0;
    const cold = c.month === 12 || c.month <= 2 ? 0.6 : 1; // no hibernation, but shorter outings
    return light * cold * (c.rain > 1 ? 0.2 : 1);
  }
  if (c.q > 0) return 0;
  return c.day < 0.15 || c.day > 0.8 ? 1 : 0.6; // coypu are busiest about dusk and dawn
}

/**
 * Small animals make room: each keeps a side step (x, z) away from people nearer than KEEP_M and goes back
 * when they have passed.
 */
const KEEP_M = 1.15;
const MOST_M = 1.1;
export class SideStep {
  readonly d: Float32Array;
  constructor(n: number) {
    this.d = new Float32Array(2 * n);
  }
  /** `people`: x, z pairs, `n` of them; (x, z): where animal i would be. */
  step(i: number, x: number, z: number, people: Float32Array, n: number, dt: number): void {
    const d = this.d;
    const [px, pz] = [x + d[2 * i]!, z + d[2 * i + 1]!];
    let [tx, tz] = [0, 0];
    for (let k = 0; k < n; k++) {
      const [ax, az] = [px - people[2 * k]!, pz - people[2 * k + 1]!];
      const r = Math.hypot(ax, az);
      if (r >= KEEP_M) continue;
      const f = (KEEP_M - r) / Math.max(r, 0.05);
      tx += ax * f;
      tz += az * f;
    }
    if (tx || tz) {
      const q = Math.min(1, dt * 9);
      d[2 * i] = d[2 * i]! + tx * q;
      d[2 * i + 1] = d[2 * i + 1]! + tz * q;
      const l = Math.hypot(d[2 * i]!, d[2 * i + 1]!);
      if (l > MOST_M) {
        d[2 * i]! *= MOST_M / l;
        d[2 * i + 1]! *= MOST_M / l;
      }
    } else {
      const q = Math.exp(-dt * 0.35);
      d[2 * i]! *= q;
      d[2 * i + 1]! *= q;
    }
  }
}
