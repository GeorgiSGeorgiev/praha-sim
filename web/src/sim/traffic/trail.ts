// Where each vehicle has just been: a crumb every metre or so, its pose and its place in the network. A driver
// who has to back up (manoeuvre.ts) goes back exactly the way they came: that line fits the vehicle's steering
// and nothing was built on it.
import { KIND } from '../kinds';
import type { SimWorld } from '../world';
import type { Links } from './links';
import type { Vehicles } from './vehicles';

/** Crumbs kept per vehicle, this far apart (m). */
export const CRUMBS = 56;
const EVERY_M = 1;
/** A step longer than this is a placement, not a drive (m). */
const JUMP_M = 9;
/** Values per crumb: x, z, heading, s, lat, latIn, and a trailer's x, z, heading. */
export const CRUMB = 9;

export class Trail {
  readonly f: Float32Array;
  /** Per crumb: link, lane, prev, ent. */
  readonly k: Int32Array;
  private readonly head: Uint8Array;
  private readonly n: Uint8Array;
  /** The newest crumb's x, z and link once more, close together: most ticks end with a look at them. */
  private readonly lastXz: Float32Array;
  private readonly lastLink: Int32Array;

  constructor(cap: number) {
    this.f = new Float32Array(cap * CRUMBS * CRUMB);
    this.k = new Int32Array(cap * CRUMBS * 4);
    this.head = new Uint8Array(cap);
    this.n = new Uint8Array(cap);
    this.lastXz = new Float32Array(cap * 2);
    this.lastLink = new Int32Array(cap).fill(-1);
  }

  forget(i: number): void {
    this.lastLink[i] = -1;
    this.n[i] = 0;
  }

  /** Crumbs of vehicle i. */
  count(i: number): number {
    return this.n[i]!;
  }

  /** The place of vehicle i's crumb `back` steps ago (0 the newest) in `f` (× CRUMB) and `k` (× 4). */
  at(i: number, back: number): number {
    return i * CRUMBS + ((this.head[i]! - back + CRUMBS) % CRUMBS);
  }

  /** Drops the newest `m` crumbs (it has backed over them). */
  drop(i: number, m: number): void {
    this.lastLink[i] = -1;
    const q = Math.min(m, this.n[i]!);
    this.n[i] = this.n[i]! - q;
    this.head[i] = (this.head[i]! - q + CRUMBS) % CRUMBS;
  }

  /** Vehicle i was drawn at (x, z), heading h: a crumb if it has come far enough or onto another link. */
  record(w: SimWorld, V: Vehicles, L: Links, i: number, x: number, z: number, h: number): void {
    if (this.lastLink[i] === V.link[i]!) {
      const lx = x - this.lastXz[i * 2]!;
      const lz = z - this.lastXz[i * 2 + 1]!;
      if (lx * lx + lz * lz < EVERY_M * EVERY_M) return;
    }
    const n = this.n[i]!;
    if (n > 0) {
      const a = this.at(i, 0);
      const dx = x - this.f[a * CRUMB]!;
      const dz = z - this.f[a * CRUMB + 1]!;
      const d2 = dx * dx + dz * dz;
      const was = this.k[a * 4]!;
      const l = V.link[i]!;
      if (d2 < EVERY_M * EVERY_M && was === l) return;
      // (two links in one step: how it came between them is not known)
      if (d2 > JUMP_M * JUMP_M || (was !== l && L.to[was] !== L.from[l])) this.n[i] = 0;
      else this.head[i] = (this.head[i]! + 1) % CRUMBS;
    }
    if (this.n[i]! < CRUMBS) this.n[i] = this.n[i]! + 1;
    const c = this.at(i, 0);
    const f = this.f;
    const o = c * CRUMB;
    f[o] = x;
    f[o + 1] = z;
    f[o + 2] = h;
    f[o + 3] = V.s[i]!;
    f[o + 4] = V.lat[i]!;
    f[o + 5] = V.latIn[i]!;
    const t = V.kind[i] === KIND.tractor ? w.agents.tow[V.slot[i]!]! : -1;
    if (t >= 0) {
      const P = w.agents.pos;
      f[o + 6] = P[t * 4]!;
      f[o + 7] = P[t * 4 + 2]!;
      f[o + 8] = P[t * 4 + 3]!;
    }
    this.lastXz[i * 2] = x;
    this.lastXz[i * 2 + 1] = z;
    this.lastLink[i] = V.link[i]!;
    const k = this.k;
    k[c * 4] = V.link[i]!;
    k[c * 4 + 1] = V.lane[i]!;
    k[c * 4 + 2] = V.prev[i]!;
    k[c * 4 + 3] = V.ent[i]!;
  }
}
