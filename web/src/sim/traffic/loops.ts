// Nobody drives round in circles (user 2026-12-22: "sometimes cars go in circles around the square for no
// reason"). Cars have no destination: each turn is drawn by the flow on the streets ahead, and round a
// one-way square the draw led some round and round. A driver remembers the last streets driven and how far
// they have turned; a turn onto a street just driven, or one that completes a circle, is taken only when
// there is hardly another way.
import type { NetworkData } from '../data/network';
import { linkDir } from './junctions';
import type { Vehicles } from './vehicles';

/** Streets (edges) a driver remembers. */
export const MEMORY = 24;
/** A street driven lately, and a turn that closes a circle, count this share of their flow. */
const AGAIN = 0.004;
/** Turned this far (rad) one way lately: more of it counts less; from the second on it closes a circle. */
const BENT = 3.6;
const CIRCLE = 5.0;
const BENT_SHARE = 0.15;
/** What has been turned is forgotten over this distance (m). */
const FORGET_M = 450;

const a = new Float64Array(2);
const b = new Float64Array(2);

/** Signed angle (rad, right positive) turned going from link l onto m. */
export function turnAngle(net: NetworkData, l: number, m: number): number {
  linkDir(net, l, true, a);
  linkDir(net, m, false, b);
  return Math.atan2(a[0]! * b[1]! - a[1]! * b[0]!, a[0]! * b[0]! + a[1]! * b[1]!);
}

/** What the driver of vehicle i knows when a turn at the end of `l` is chosen (window.ts nextOf). */
export class Loops {
  private V: Vehicles | null = null;
  private i = 0;
  private l = 0;
  private turned = 0;
  /** Streets driven onto, and those driven lately by the same car (stats). */
  driven = 0;
  again = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly length: ArrayLike<number>,
  ) {}

  /** For the choice at the end of l, the link vehicle i is on or one of those it has already chosen. */
  at(V: Vehicles, i: number, l: number): this {
    this.V = V;
    this.i = i;
    this.l = l;
    this.turned = V.turned[i]!;
    let k = V.link[i]!;
    for (let q = 0; q < 3 && k !== l; q++) {
      const n = q === 0 ? V.next[i]! : q === 1 ? V.next2[i]! : V.next3[i]!;
      if (n < 0) break;
      this.turned += turnAngle(this.net, k, n) + this.bend(n);
      k = n;
    }
    return this;
  }

  /** How far link l itself bends (rad): a square may be one long curved street. */
  bend(l: number): number {
    linkDir(this.net, l, false, a);
    linkDir(this.net, l, true, b);
    return Math.atan2(a[0]! * b[1]! - a[1]! * b[0]!, a[0]! * b[0]! + a[1]! * b[1]!);
  }

  /** The share of its flow link m counts with. */
  share(m: number): number {
    const V = this.V!;
    const i = this.i;
    const e = m >> 1;
    if (e === V.link[i]! >> 1 || e === V.next[i]! >> 1 || e === V.next2[i]! >> 1) return AGAIN;
    for (let k = i * MEMORY, n = k + MEMORY; k < n; k++) if (V.been[k] === e) return AGAIN;
    const t = turnAngle(this.net, this.l, m);
    const now = Math.abs(this.turned);
    const then = Math.abs(this.turned + t);
    if (then <= now || then < BENT) return 1;
    return then < CIRCLE ? BENT_SHARE : AGAIN;
  }

  /** Vehicle i goes from link l onto n. */
  passed(V: Vehicles, i: number, l: number, n: number): void {
    this.driven++;
    for (let k = i * MEMORY, e = k + MEMORY; k < e; k++)
      if (V.been[k] === n >> 1) {
        this.again++;
        break;
      }
    V.been[i * MEMORY + V.beenAt[i]!] = l >> 1;
    V.beenAt[i] = (V.beenAt[i]! + 1) % MEMORY;
    const keep = Math.exp(-this.length[l]! / FORGET_M);
    V.turned[i] = V.turned[i]! * keep + turnAngle(this.net, l, n) + this.bend(n);
  }
}
