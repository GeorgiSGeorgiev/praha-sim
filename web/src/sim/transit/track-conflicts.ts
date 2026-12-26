// Where two tram tracks cannot be used at once (M9 round 1, traffic step 2). A tram's body reaches beyond its rails:
// each section is a straight box between two points of the track, so in a curve its middle hangs over the inside
// and its corners over the outside. Per metre of a shape this gives how far the longest section reaches left and
// right; two shapes conflict where those reaches meet, which covers crossings, merges, and the curves in which the
// trams of the two parallel tracks cannot pass each other. Worked out once per pair of BLOCK_M long pieces, on use.
import type { TransitData } from '../data/transit';
import { ShapeCursor } from './timetable';

/** Length of a piece (m). */
export const BLOCK_M = 32;
/** Bodies keep this far apart (m). */
const CLEAR_M = 0.2;
/** Two shapes on one track: no farther apart than this (m), and headings within this (cos). */
const SAME_M = 0.75;
const SAME_COS = 0.97;
/** Pairs kept before the cache starts anew. */
const MOST_PAIRS = 30000;
const MOST_PIECES = 12000;
/** Heights this far apart are different levels (m; a bridge over a track). */
const LEVEL_M = 3.5;
const NONE = -32768;

/** What a tram's body is like for this: its longest section and its half width (m). */
export interface Body {
  readonly id: number;
  readonly len: number;
  readonly half: number;
}

interface Piece {
  /** Per metre: the point, unit heading, height, and the reach right and left of it. */
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly c: Float32Array;
  readonly s: Float32Array;
  readonly y: Float32Array;
  readonly right: Float32Array;
  readonly left: Float32Array;
  readonly mx: number;
  readonly mz: number;
  readonly r: number;
}

/** Per metre a of the first piece: the metres [lo, hi] of the second it conflicts with, and the one on the same track. */
export interface Touch {
  readonly lo: Int16Array;
  readonly hi: Int16Array;
  readonly same: Int16Array;
}

const pt = new Float64Array(5);
const e = new Float64Array(5);

export class TrackConflicts {
  private readonly pieces = new Map<number, Piece>();
  private readonly pairs = new Map<number, Touch | null>();
  private readonly cur = new ShapeCursor();
  private readonly ends = new ShapeCursor();

  constructor(private readonly d: TransitData) {}

  private length(shape: number): number {
    return this.d.sd[this.d.shapeStart[shape + 1]! - 1]!;
  }

  private piece(shape: number, b: Body, block: number): Piece {
    const key = (shape * 8 + b.id) * 4096 + block;
    const was = this.pieces.get(key);
    if (was) return was;
    const n = BLOCK_M;
    const f = (): Float32Array => new Float32Array(n);
    const p = { x: f(), z: f(), c: f(), s: f(), y: f(), right: f(), left: f() };
    const end = this.length(shape);
    let [sx, sz] = [0, 0];
    for (let k = 0; k < n; k++) {
      const at = Math.min(Math.max(block * BLOCK_M + k, 0), end);
      this.cur.at(this.d, shape, at, pt);
      const [x, z] = [pt[0]!, pt[2]!];
      const [c, s] = [Math.cos(pt[3]!), Math.sin(pt[3]!)];
      let [right, left] = [b.half, b.half];
      // the section over this point, in five places as it passes
      for (let u = 0; u <= 4; u++) {
        const rear = Math.max(0, at - (b.len * u) / 4);
        this.ends.at(this.d, shape, rear, e);
        const [ax, az] = [e[0]!, e[2]!];
        this.ends.at(this.d, shape, Math.min(end, rear + b.len), e);
        const [dx, dz] = [e[0]! - ax, e[2]! - az];
        const l = Math.hypot(dx, dz) || 1;
        // how far right of the point the body's middle line passes, and the corners of a body askew to the track
        const off = ((x - ax) * dz - (z - az) * dx) / l;
        const skew = u === 0 || u === 4 ? 0 : Math.abs(off);
        right = Math.max(right, b.half + off);
        left = Math.max(left, b.half - off);
        if (skew > 2) break; // (a turning loop's sharp end: its own business)
      }
      p.x[k] = x;
      p.z[k] = z;
      p.c[k] = c;
      p.s[k] = s;
      p.y[k] = pt[1]!;
      p.right[k] = right;
      p.left[k] = left;
      sx += x / n;
      sz += z / n;
    }
    let r = 0;
    for (let k = 0; k < n; k++) r = Math.max(r, Math.hypot(p.x[k]! - sx, p.z[k]! - sz));
    const out: Piece = { ...p, mx: sx, mz: sz, r: r + 3.5 };
    if (this.pieces.size > MOST_PIECES) this.pieces.clear();
    this.pieces.set(key, out);
    return out;
  }

  /** The middle and radius of a piece, for a quick look whether two can meet. */
  where(shape: number, b: Body, block: number): { mx: number; mz: number; r: number } {
    return this.piece(shape, b, block);
  }

  /** A piece with its reaches (tools). */
  reachOf(shape: number, b: Body, block: number): Readonly<Piece> {
    return this.piece(shape, b, block);
  }

  /** How piece `ba` of one shape and `bb` of another meet; null: not at all. */
  touch(sa: number, a: Body, ba: number, sb: number, b: Body, bb: number): Touch | null {
    const ka = (sa * 8 + a.id) * 1024 + ba;
    const key = ka * 33554432 + (sb * 8 + b.id) * 1024 + bb;
    const was = this.pairs.get(key);
    if (was !== undefined) return was;
    const [p, q] = [this.piece(sa, a, ba), this.piece(sb, b, bb)];
    const out = Math.hypot(p.mx - q.mx, p.mz - q.mz) > p.r + q.r ? null : meet(p, q);
    if (this.pairs.size > MOST_PAIRS) this.pairs.clear();
    this.pairs.set(key, out);
    return out;
  }
}

export const NO_METRE = NONE;

function meet(p: Piece, q: Piece): Touch | null {
  const n = BLOCK_M;
  let any = false;
  const lo = new Int16Array(n).fill(NONE);
  const hi = new Int16Array(n).fill(NONE);
  const same = new Int16Array(n).fill(NONE);
  for (let i = 0; i < n; i++) {
    let near = SAME_M;
    for (let j = 0; j < n; j++) {
      const dx = q.x[j]! - p.x[i]!;
      const dz = q.z[j]! - p.z[i]!;
      const d = Math.hypot(dx, dz);
      if (d > 5) continue;
      if (Math.abs(p.y[i]! - q.y[j]!) > LEVEL_M) continue; // (NaN, on the ground: false)
      const cos = p.c[i]! * q.c[j]! + p.s[i]! * q.s[j]!;
      const side = p.c[i]! * dz - p.s[i]! * dx; // right of p's heading
      const other = q.s[j]! * dx - q.c[j]! * dz; // p's point, right of q's heading
      const one = Math.abs(side) < SAME_M && cos > SAME_COS;
      if (one) {
        if (d < near || same[i] === NONE) {
          near = d;
          same[i] = j;
          any = true;
        }
        continue;
      }
      const reach = (side >= 0 ? p.right[i]! : p.left[i]!) + (other >= 0 ? q.right[j]! : q.left[j]!);
      if (d >= reach + CLEAR_M) continue;
      any = true;
      if (lo[i] === NONE) lo[i] = j;
      hi[i] = j;
    }
    // on one track here: whoever is ahead is followed, not waited for
    if (same[i] !== NONE) lo[i] = hi[i] = NONE;
  }
  return any ? { lo, hi, same } : null;
}
