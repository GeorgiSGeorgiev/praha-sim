// Who has its way through a junction (M9 round 1, traffic step 4): the list of grants per junction that right-of-way.ts
// decides over. A grant names the vehicle, its way (moves.ts) and since when; it is taken shortly before the stop line
// and dropped when the vehicle is through, or stays at its line after all.
import type { SimWorld } from '../world';
import { IDM } from './idm';
import type { Junctions } from './junctions';
import type { Move, Moves } from './moves';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

/** Grants held per junction at once. */
export const SLOTS = 24;
/** A driver sets off this long after the way is clear (s): least, and by how much they differ. */
const REACT_S = 0.4;
const REACT_VARY_S = 0.6;

/** Seconds to drive `d` metres from speed v, speeding up by `a` to `top`. */
export function timeFor(d: number, v: number, a: number, top: number): number {
  if (d <= 0) return 0;
  if (v >= top) return d / Math.max(v, 0.5);
  const s = (top * top - v * v) / (2 * a);
  return d <= s ? (Math.sqrt(v * v + 2 * a * d) - v) / a : (top - v) / a + (d - s) / top;
}

/** A number in [0, 1) of its own for each driver. */
export const nature = (id: number): number => ((Math.imul(id, 0x9e3779b1) >>> 8) % 1000) / 1000;

export class Grants {
  protected readonly veh: Int32Array;
  protected readonly way: Int32Array;
  protected readonly since: Float32Array;
  protected readonly count: Uint8Array;
  /** Per vehicle: when it may set off with the grant it has (s), and its way through the junction ahead. */
  protected readonly goAt: Float64Array;
  private readonly cached: Int32Array;
  protected readonly chain = new Int32Array(3);

  constructor(
    protected readonly V: Vehicles,
    protected readonly J: Junctions,
    private readonly win: TrafficWindow,
    readonly moves: Moves,
  ) {
    const junctions = J.cluster.length;
    this.cached = new Int32Array(V.cap).fill(-1);
    this.veh = new Int32Array(junctions * SLOTS);
    this.way = new Int32Array(junctions * SLOTS);
    this.since = new Float32Array(junctions * SLOTS);
    this.count = new Uint8Array(junctions);
    this.goAt = new Float64Array(V.cap);
  }

  /** Slot of vehicle i's grant at junction c, or -1. */
  protected slot(c: number, i: number): number {
    const o = c * SLOTS;
    for (let k = o + this.count[c]! - 1; k >= o; k--) if (this.veh[k] === i) return k;
    return -1;
  }

  has(c: number, i: number): boolean {
    return this.slot(c, i) >= 0;
  }

  protected drop(c: number, k: number): void {
    const z = c * SLOTS + --this.count[c]!;
    this.veh[k] = this.veh[z]!;
    this.way[k] = this.way[z]!;
    this.since[k] = this.since[z]!;
  }

  /** Vehicle i has way m through junction c from now on. */
  take(c: number, i: number, m: Move, t: number, react = 0): void {
    let k = this.slot(c, i);
    if (k < 0) {
      if (this.count[c]! >= SLOTS) return;
      k = c * SLOTS + this.count[c]!++;
      this.since[k] = t;
      this.goAt[i] = t + react;
    }
    this.veh[k] = i;
    this.way[k] = m.id;
  }

  /** Metres of the lane way m leads into that are promised to others than i, who have their way and are not there yet. */
  promised(c: number, i: number, m: Move): number {
    const { V } = this;
    const out = m.chain.at(-1)!;
    let sum = 0;
    for (let k = c * SLOTS + this.count[c]! - 1; k >= c * SLOTS; k--) {
      const j = this.veh[k]!;
      const mj = this.moves.list[this.way[k]!]!;
      if (j === i || !V.alive[j] || mj.outLane !== m.outLane || mj.chain.at(-1) !== out || V.link[j] === out)
        continue;
      sum += V.len[j]! + IDM.s0;
    }
    return sum;
  }

  /** Vehicle i waits at its stop line after all. */
  giveBack(c: number, i: number): void {
    const k = this.slot(c, i);
    if (k >= 0) this.drop(c, k);
  }

  /** Seconds a driver takes to set off, standing. */
  react(i: number): number {
    return REACT_S + REACT_VARY_S * nature(this.V.slot[i]! * 31 + 7);
  }

  /** It has its grant but has not reacted yet. */
  reacting(i: number, t: number): boolean {
    return t < this.goAt[i]!;
  }

  /** The way of vehicle i, on approach l, through the junction ahead (null: it does not know yet, or drives out). */
  ahead(w: SimWorld, i: number, l: number, hour: number): Move | null {
    const { V, J, chain } = this;
    if (V.next[i]! < 0) return null;
    let n = 1;
    chain[0] = V.next[i]!;
    if (J.internal(chain[0])) {
      if (V.next2[i] === -1) V.next2[i] = this.win.nextOf(w, V, i, chain[0], hour);
      if (V.next2[i]! >= 0) {
        chain[n++] = V.next2[i]!;
        if (J.internal(chain[1]!)) {
          if (V.next3[i] === -1) V.next3[i] = this.win.nextOf(w, V, i, chain[1]!, hour);
          if (V.next3[i]! >= 0) chain[n++] = V.next3[i]!;
        }
      }
    }
    const had = this.cached[i]!;
    if (had >= 0) {
      const m = this.moves.list[had]!;
      if (m.entry === l && m.lane === V.lane[i] && m.chain.length === n) {
        let k = 0;
        while (k < n && m.chain[k] === chain[k]) k++;
        if (k === n) return m;
      }
    }
    const m = this.moves.get(l, V.lane[i]!, chain, n);
    this.cached[i] = m.id;
    return m;
  }

  /** The way of vehicle j, whose next link is chosen, from approach e; the links after it only if it knows them. */
  protected known(j: number, e: number): Move {
    const { V, J, chain } = this;
    let n = 1;
    chain[0] = V.next[j]!;
    if (J.internal(chain[0]) && V.next2[j]! >= 0) {
      chain[n++] = V.next2[j]!;
      if (J.internal(chain[1]!) && V.next3[j]! >= 0) chain[n++] = V.next3[j]!;
    }
    return this.moves.get(e, V.lane[j]!, chain, n);
  }
}
