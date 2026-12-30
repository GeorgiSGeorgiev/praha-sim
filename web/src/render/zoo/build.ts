// Growing arrays for the zoo's still things: beams, boards, logs, walls, boulders, each with a colour and a material
// (look.ts draws the grain of wood, the courses of a wall, the beds of rock). One mesh per part of the zoo.
import * as THREE from 'three';

export const MAT = {
  plain: 0,
  wood: 1,
  stone: 2,
  rock: 3,
  steel: 4,
  thatch: 5,
  basalt: 6,
  concrete: 7,
} as const;
export type V3 = readonly [number, number, number];

class Grow {
  a: Float32Array;
  n = 0;
  constructor(size: number) {
    this.a = new Float32Array(size);
  }
  push(x: number, y: number, z: number): void {
    if (this.n + 3 > this.a.length) {
      const b = new Float32Array(this.a.length * 2);
      b.set(this.a);
      this.a = b;
    }
    this.a[this.n++] = x;
    this.a[this.n++] = y;
    this.a[this.n++] = z;
  }
}

/** A number 0–1 of its own for (a, b). */
export function hash(a: number, b = 0): number {
  const r = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return r - Math.floor(r);
}

const linear = new Map<number, readonly [number, number, number]>();
function rgb(hex: number): readonly [number, number, number] {
  let c = linear.get(hex);
  if (!c) {
    const k = new THREE.Color(hex);
    linear.set(hex, (c = [k.r, k.g, k.b]));
  }
  return c;
}

/** The way a, b, c faces; null when they lie in a line. */
function facing(a: V3, b: V3, c: V3): V3 | null {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const l = Math.hypot(x, y, z);
  return l < 1e-9 ? null : [x / l, y / l, z / l];
}

/** Faces of a boulder this far under its foot (as a share of its size) are left out. */
const BURIED = 0.45;

/** Triangles with flat or given normals. */
export class Solid {
  private readonly pos = new Grow(3 * 4096);
  private readonly nor = new Grow(3 * 4096);
  private readonly col = new Grow(3 * 4096);
  private readonly mat: number[] = [];
  /** Corners that faces share are stored once: the graphics chip works each out once, too. */
  private readonly idx: number[] = [];
  private c: readonly [number, number, number] = [1, 1, 1];
  private m = 0;
  /** Shade of the next faces. */
  private k = 1;
  /** Everything is stored relative to this, so that floats keep their millimetres. */
  constructor(readonly origin: V3) {}

  paint(hex: number, mat: number, shade = 1): this {
    this.c = rgb(hex);
    this.m = mat;
    this.k = shade;
    return this;
  }

  private corner(p: V3, n: V3): number {
    this.pos.push(p[0] - this.origin[0], p[1] - this.origin[1], p[2] - this.origin[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(this.c[0] * this.k, this.c[1] * this.k, this.c[2] * this.k);
    this.mat.push(this.m);
    return this.mat.length - 1;
  }

  /** a, b, c counter-clockwise seen from outside. */
  tri(a: V3, b: V3, c: V3, na?: V3, nb?: V3, nc?: V3): void {
    na ??= facing(a, b, c) ?? undefined;
    if (!na) return;
    this.idx.push(this.corner(a, na), this.corner(b, nb ?? na), this.corner(c, nc ?? na));
  }

  quad(a: V3, b: V3, c: V3, d: V3): void {
    const [n, m] = [facing(a, b, c), facing(a, c, d)];
    if (n && m && n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0.99999) {
      const [i, j, k, l] = [this.corner(a, n), this.corner(b, n), this.corner(c, n), this.corner(d, n)];
      this.idx.push(i, j, k, i, k, l);
      return;
    }
    if (n) this.tri(a, b, c, n);
    if (m) this.tri(a, c, d, m);
  }

  /** A round log or pole from p to q, thinner at q when `r1` says so. `ends`: closed at both, none or only q. */
  pole(p: V3, q: V3, r0: number, r1 = r0, sides = 6, ends: boolean | 'top' = true): void {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as const;
    const l = Math.hypot(...d);
    if (l < 1e-4) return;
    const [dx, dy, dz] = [d[0] / l, d[1] / l, d[2] / l];
    // two directions across
    let u: V3 = Math.abs(dy) > 0.9 ? [1, 0, 0] : [-dz, 0, dx];
    const s = Math.hypot(...u);
    u = [u[0] / s, u[1] / s, u[2] / s];
    const dot = u[0] * dx + u[1] * dy + u[2] * dz;
    u = [u[0] - dot * dx, u[1] - dot * dy, u[2] - dot * dz];
    const v: V3 = [dy * u[2] - dz * u[1], dz * u[0] - dx * u[2], dx * u[1] - dy * u[0]];
    const at = (o: V3, r: number, i: number): [V3, V3] => {
      const a = (i / sides) * 2 * Math.PI;
      const [c, e] = [Math.cos(a), Math.sin(a)];
      const n: V3 = [c * u[0] + e * v[0], c * u[1] + e * v[1], c * u[2] + e * v[2]];
      return [[o[0] + r * n[0], o[1] + r * n[1], o[2] + r * n[2]], n];
    };
    const first = this.mat.length;
    const low: V3[] = [];
    const high: V3[] = [];
    for (let i = 0; i < sides; i++) {
      const [a, n] = at(p, r0, i);
      const [b] = at(q, r1, i);
      this.corner(a, n);
      this.corner(b, n);
      low.push(a);
      high.push(b);
    }
    for (let i = 0; i < sides; i++) {
      const [a, b] = [first + 2 * i, first + 2 * ((i + 1) % sides)];
      this.idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
    if (ends) this.fan(high, [dx, dy, dz], false);
    if (ends === true) this.fan(low, [-dx, -dy, -dz], true);
  }

  /** A flat round end. */
  private fan(ring: readonly V3[], n: V3, back: boolean): void {
    const k = ring.map((p) => this.corner(p, n));
    for (let i = 1; i + 1 < k.length; i++)
      this.idx.push(k[0]!, back ? k[i + 1]! : k[i]!, back ? k[i]! : k[i + 1]!);
  }

  /** A straight board or wall from p to q: `t` thick, from `lo` to `hi` over both ends. */
  board(p: V3, q: V3, lo: number, hi: number, t: number): void {
    const l = Math.hypot(q[0] - p[0], q[2] - p[2]);
    if (l < 1e-4) return;
    const [nx, nz] = [((q[2] - p[2]) / l) * (t / 2), (-(q[0] - p[0]) / l) * (t / 2)];
    const c = (o: V3, s: number, h: number): V3 => [o[0] + s * nx, o[1] + h, o[2] + s * nz];
    const [a, b, d, e] = [c(p, 1, lo), c(q, 1, lo), c(q, 1, hi), c(p, 1, hi)];
    const [f, g, h, i] = [c(p, -1, lo), c(q, -1, lo), c(q, -1, hi), c(p, -1, hi)];
    this.quad(b, a, e, d);
    this.quad(f, g, h, i);
    this.quad(e, i, h, d);
    this.quad(a, f, i, e);
    this.quad(g, b, d, h);
  }

  /** A box standing at (x, y, z), turned by `a` (rad, x to z): along, high, across. */
  box(x: number, y: number, z: number, a: number, long: number, high: number, wide: number): void {
    const [c, s] = [(Math.cos(a) * long) / 2, (Math.sin(a) * long) / 2];
    this.board([x - c, y, z - s], [x + c, y, z + s], 0, high, wide);
  }

  /** A boulder: a rough ball, `r` across, squashed and sunk into the ground. */
  boulder(x: number, y: number, z: number, r: number, seed: number, high = 0.8, wide = 1): void {
    const [T, N] = [ROCKS[Math.floor(hash(seed, 3) * ROCKS.length)]!, ROCKS[0]!.length];
    const a = hash(seed, 1) * 6.283;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const p: V3[] = [];
    for (let i = 0; i < N; i += 3) {
      const [vx, vy, vz] = [T[i]! * r * wide, T[i + 1]! * r * high, T[i + 2]! * r];
      p.push([x + c * vx - s * vz, y + vy + 0.35 * r * high, z + s * vx + c * vz]);
    }
    // (it lies sunk: what is far below its foot nobody sees)
    const foot = y - BURIED * r * high;
    for (let i = 0; i < p.length; i += 3)
      if (Math.max(p[i]![1], p[i + 1]![1], p[i + 2]![1]) > foot) this.tri(p[i]!, p[i + 1]!, p[i + 2]!);
  }

  /** A block of rock with a cracked edge: `a` is the way it runs, sunk into the slope behind it. */
  block(
    x: number,
    y: number,
    z: number,
    a: number,
    long: number,
    high: number,
    deep: number,
    seed: number,
  ): void {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const p: V3[] = [];
    for (let i = 0; i < 12; i++) {
      // six corners below, six above that lean in
      const [k, up] = [i % 6, i >= 6];
      const t = (k / 6) * 6.283 + 0.5 * (hash(seed, k) - 0.5);
      const r = (up ? 0.72 : 1.05) + 0.22 * hash(seed, i + 20);
      const [u, v] = [Math.cos(t) * r * long * 0.5, Math.sin(t) * r * deep * 0.5];
      p.push([
        x + c * u - s * v,
        y + (up ? high * (0.75 + 0.35 * hash(seed, i + 40)) : -high * 0.8),
        z + s * u + c * v,
      ]);
    }
    const top: V3 = [x, y + high * 0.95, z];
    for (let k = 0; k < 6; k++) {
      const n = (k + 1) % 6;
      this.quad(p[n]!, p[k]!, p[k + 6]!, p[n + 6]!);
      this.tri(p[n + 6]!, p[k + 6]!, top);
    }
  }

  get triangles(): number {
    return this.idx.length / 3;
  }

  geometry(): THREE.BufferGeometry | null {
    const n = this.pos.n;
    if (!n) return null;
    const g = new THREE.BufferGeometry();
    const nor = new Int8Array((n / 3) * 4);
    const col = new Uint8Array((n / 3) * 4);
    for (let i = 0, k = 0; i < n; i += 3, k += 4) {
      for (let j = 0; j < 3; j++) {
        nor[k + j] = Math.round(127 * this.nor.a[i + j]!);
        // (square root: more steps in the dark colours; look.ts squares it)
        col[k + j] = Math.round(255 * Math.sqrt(Math.min(1, this.col.a[i + j]!)));
      }
      col[k + 3] = this.mat[i / 3]!;
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.a.slice(0, n), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true));
    g.setIndex(
      new THREE.BufferAttribute(n / 3 > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1),
    );
    g.computeBoundingSphere();
    return g;
  }
}

/** Shapes of boulders: a ball of 80 faces with its corners moved, the same for all that share a corner. */
const ROCKS: Float32Array[] = [0, 1, 2, 3, 4].map((k) => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const a = p.array as Float32Array;
  for (let i = 0; i < a.length; i += 3) {
    const [x, y, z] = [a[i]!, a[i + 1]!, a[i + 2]!];
    const key = Math.round(x * 50) * 7 + Math.round(y * 50) * 131 + Math.round(z * 50) * 1009;
    // flat cuts make a stone of a ball
    let r = 0.82 + 0.3 * hash(key, k);
    for (let j = 0; j < 5; j++) {
      const [ca, cb] = [hash(j, k + 9) * 6.283, hash(j, k + 19) * 1.8 - 0.6];
      const n = [Math.cos(ca) * Math.cos(cb), Math.sin(cb), Math.sin(ca) * Math.cos(cb)];
      const d = x * n[0]! + y * n[1]! + z * n[2]!;
      if (d > 0.62) r = Math.min(r, 0.66 / d);
    }
    a.set([x * r, y * r, z * r], i);
  }
  return a;
});

/** What mesh, glass and rope a sheet is made of (look.ts draws it). */
export const SHEET = { mesh: 0, glass: 1, rope: 2, bars: 3, wires: 4, fine: 5, water: 6, fall: 7 } as const;

/** Upright or lying sheets with metres along and up as their own coordinates. */
export class Sheets {
  private readonly pos = new Grow(3 * 2048);
  private readonly uv: number[] = [];
  private readonly nor = new Grow(3 * 2048);
  private readonly idx: number[] = [];
  constructor(readonly origin: V3) {}

  private corner(p: V3, u: number, v: number, kind: number, n: V3): number {
    this.pos.push(p[0] - this.origin[0], p[1] - this.origin[1], p[2] - this.origin[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.uv.push(u, v, kind);
    return this.uv.length / 3 - 1;
  }

  /** From p to q, `lo` to `hi` over both; `u0`: metres along at p. */
  upright(p: V3, q: V3, lo: number, hi: number, kind: number, u0 = 0): void {
    const l = Math.hypot(q[0] - p[0], q[2] - p[2]);
    if (l < 1e-3) return;
    const n: V3 = [(q[2] - p[2]) / l, 0, -(q[0] - p[0]) / l];
    const a = this.corner([p[0], p[1] + lo, p[2]], u0, 0, kind, n);
    const b = this.corner([q[0], q[1] + lo, q[2]], u0 + l, 0, kind, n);
    const c = this.corner([q[0], q[1] + hi, q[2]], u0 + l, hi - lo, kind, n);
    const d = this.corner([p[0], p[1] + hi, p[2]], u0, hi - lo, kind, n);
    this.idx.push(a, b, c, a, c, d);
  }

  /** Lying: corners x, y, z; its coordinates are the scene's. */
  face(a: V3, b: V3, c: V3, kind: number): void {
    for (const p of [a, b, c]) this.idx.push(this.corner(p, p[0], p[2], kind, [0, 1, 0]));
  }

  geometry(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.a.slice(0, this.pos.n), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.a.slice(0, this.nor.n), 3));
    g.setAttribute('aSheet', new THREE.Float32BufferAttribute(this.uv, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
