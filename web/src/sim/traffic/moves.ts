// The ways vehicles take through a junction, as they are drawn, and where two of them meet (M9 round 1, traffic step
// 4). A way ("move") runs from an approach's stop line in one lane, over the short links inside the junction, into a
// lane of the link it leaves by. Every place on it is a distance `u` from the end of the approach (negative before
// it), counted along the links as the cars count it, so where a car is on its way is one subtraction. Who has to wait
// for whom follows from the stretches two ways share, not from the names of the turns. Worked out when first asked for.
import type { NetworkData } from '../data/network';
import type { Junctions } from './junctions';
import type { Links } from './links';
import type { TurnPath } from './path';
import { LONG_LEN_M, type Vehicles } from './vehicles';

/** Points along a way lie this far apart (m). */
const STEP_M = 1;
/** A way ends this far past the curve onto the link it leaves by (m). */
const PAST_M = 5;
/** Half widths (m) of a car and of a lorry or bus, and the room left between two bodies. */
const HALF_M = [0.95, 1.3] as const;
const CLEAR_M = 0.3;
/** The ends of a long body swing out of a curve; reckoned for this length (m). */
const LONG_M = 10;
/** Farther than any way goes: a car that is past its way, a stretch that is not there. */
export const NEVER = 1e6;

export interface Move {
  readonly id: number;
  readonly entry: number;
  readonly lane: number;
  /** The links after the approach; the last is the one it leaves by. */
  readonly chain: readonly number[];
  /** `u` at the start of each of them. */
  readonly at: readonly number[];
  readonly outLane: number;
  /** `u` of the stop line and of the end. */
  readonly from: number;
  readonly end: number;
  /** `u` of the first point: where the turn begins, before the line (a lorry's rear swings out there already). */
  readonly first: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  /** Per point: how much further in a long body reaches (m). */
  readonly cut: Float32Array;
  readonly box: readonly [number, number, number, number];
}

/** The stretches two ways share: of the first from a0 to a1, of the second from b0 to b1. */
export interface Meet {
  readonly a0: number;
  readonly a1: number;
  readonly b0: number;
  readonly b1: number;
  /** They end in the same lane: behind one another from there on. */
  readonly merge: boolean;
}

export class Moves {
  readonly list: Move[] = [];
  /** By approach and lane. */
  private readonly by = new Map<number, Move[]>();
  private readonly pairs = new Map<number, Meet | null>();
  private readonly pt = new Float64Array(5);

  constructor(
    private readonly net: NetworkData,
    readonly L: Links,
    private readonly J: Junctions,
    private readonly path: TurnPath,
  ) {}

  /** Metres before the end of link l its curve through the junction begins. */
  turnIn(l: number): number {
    return this.path.turnIn(l);
  }

  /** The way from `entry` in `lane` over the links c[0..n). */
  get(entry: number, lane: number, c: ArrayLike<number>, n: number): Move {
    const key = entry * 8 + lane;
    let all = this.by.get(key);
    if (!all) this.by.set(key, (all = []));
    for (let q = 0; q < all.length; q++) {
      const m = all[q]!;
      if (m.chain.length !== n) continue;
      let k = 0;
      while (k < n && m.chain[k] === c[k]) k++;
      if (k === n) return m;
    }
    const m = this.trace(
      entry,
      lane,
      Array.from({ length: n }, (_, k) => c[k]!),
    );
    all.push(m);
    return m;
  }

  private trace(entry: number, lane0: number, chain: number[]): Move {
    const { L, path, pt } = this;
    const all = [entry, ...chain];
    const from = -Math.min(this.J.stopBack[entry]!, L.length[entry]!);
    const x: number[] = [];
    const z: number[] = [];
    const h: number[] = [];
    const at: number[] = [];
    let lane = lane0;
    let latIn = path.laneLat(entry, lane, L.length[entry]!);
    let base = -L.length[entry]!;
    const first = Math.min(from, -path.turnIn(entry));
    let u = first;
    let end = 0;
    for (let q = 0; q < all.length; q++) {
      const l = all[q]!;
      const next = all[q + 1] ?? -1;
      const len = L.length[l]!;
      const stop = next < 0 ? base + Math.min(len, path.turnOut(l) + PAST_M) : base + len;
      if (q > 0) at.push(base);
      for (; u < stop; u += STEP_M) {
        const s = u - base;
        path.point(l, s, path.laneLat(l, lane, s), lane, latIn, 0, all[q - 1] ?? -1, next, pt);
        x.push(pt[0]!);
        z.push(pt[2]!);
        h.push(pt[3]!);
      }
      end = stop;
      latIn = path.laneLat(l, lane, len);
      if (next >= 0) lane = path.laneInto(l, next, lane);
      base += len;
    }
    // a long body lies straight with its middle on the way: how far its two ends then reach beside it
    const cut = new Float32Array(x.length);
    for (let k = 0; k < x.length; k++)
      for (const side of [-1, 1]) {
        const e = k + (side * LONG_M) / 2;
        if (e < 0 || e >= x.length) continue;
        const dx = x[k]! + (side * LONG_M * Math.cos(h[k]!)) / 2 - x[e]!;
        const dz = z[k]! + (side * LONG_M * Math.sin(h[k]!)) / 2 - z[e]!;
        const out = Math.abs(dz * Math.cos(h[e]!) - dx * Math.sin(h[e]!));
        for (let q = Math.max(e - 1, 0); q <= Math.min(e + 1, x.length - 1); q++)
          cut[q] = Math.max(cut[q]!, out);
      }
    const m: Move = {
      id: this.list.length,
      entry,
      lane: lane0,
      chain,
      at,
      outLane: lane,
      from,
      end,
      first,
      x: Float32Array.from(x),
      z: Float32Array.from(z),
      cut,
      box: [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)],
    };
    this.list.push(m);
    return m;
  }

  /** Where vehicle i's front is on way m (NEVER: past it, or not on it any more). */
  along(V: Vehicles, i: number, m: Move): number {
    const l = V.link[i]!;
    if (l === m.entry) return V.s[i]! - this.L.length[l]!;
    const n = m.chain.length;
    for (let k = 0; k < n; k++) if (m.chain[k] === l) return m.at[k]! + V.s[i]!;
    const out = m.chain[n - 1]!;
    if (V.prev[i] === out) return m.at[n - 1]! + this.L.length[out]! + V.s[i]!;
    return NEVER;
  }

  /** The stretches ways a and b share, for bodies of these sizes (1: a long one), or null. */
  meet(a: Move, b: Move, longA: number, longB: number): Meet | null {
    const key = (a.id * 0x100000 + b.id) * 4 + longA * 2 + longB;
    const had = this.pairs.get(key);
    if (had !== undefined) return had;
    const m = this.share(a, b, longA, longB);
    this.pairs.set(key, m);
    this.pairs.set(
      (b.id * 0x100000 + a.id) * 4 + longB * 2 + longA,
      m && { a0: m.b0, a1: m.b1, b0: m.a0, b1: m.a1, merge: m.merge },
    );
    return m;
  }

  private share(a: Move, b: Move, longA: number, longB: number): Meet | null {
    const near = HALF_M[longA]! + HALF_M[longB]! + CLEAR_M;
    const most = near + 2 * LONG_M * 0.3;
    if (a.box[0] - most > b.box[2] || b.box[0] - most > a.box[2]) return null;
    if (a.box[1] - most > b.box[3] || b.box[1] - most > a.box[3]) return null;
    let [a0, a1, b0, b1] = [NEVER, -NEVER, NEVER, -NEVER];
    for (let i = 0; i < a.x.length; i++) {
      for (let j = 0; j < b.x.length; j++) {
        const dx = a.x[i]! - b.x[j]!;
        const dz = a.z[i]! - b.z[j]!;
        const r = near + (longA ? a.cut[i]! : 0) + (longB ? b.cut[j]! : 0);
        if (dx * dx + dz * dz >= r * r) continue;
        a0 = Math.min(a0, a.first + i * STEP_M);
        a1 = Math.max(a1, a.first + i * STEP_M);
        b0 = Math.min(b0, b.first + j * STEP_M);
        b1 = Math.max(b1, b.first + j * STEP_M);
      }
    }
    const merge = a.chain.at(-1) === b.chain.at(-1) && a.outLane === b.outLane;
    if (a0 === NEVER) {
      if (!merge) return null;
      return { a0: a.end - 1, a1: a.end, b0: b.end - 1, b1: b.end, merge };
    }
    return { a0, a1, b0, b1, merge };
  }
}

/** 1 for a body that swings out in a curve. */
export function long(V: Vehicles, i: number): number {
  return V.len[i]! > LONG_LEN_M - 1 ? 1 : 0;
}
