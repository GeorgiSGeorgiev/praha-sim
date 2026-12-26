// Where each lane of an approach may go, and which way a vehicle goes through a junction as a whole
// (user 2026-12-22, "now goes the left turning lane, now straight"). Prague's stop lines are mostly
// tagged on a node a few metres before the junction, so the link that ends at the light ends at a plain
// node, and the turn is made one short link (a "stub") later: seen from the light every movement was
// straight on. Lane arrows come from OSM turn:lanes (network.bin section 5) where they are mapped
// (1256 roads of the pilot); an unmapped approach of three or more car lanes with a left turn gets a left lane of
// its own (an estimate), smaller ones share their lanes.
import type { NetworkData } from '../data/network';
import { type Junctions, TURN_BACK, TURN_RIGHT, TURN_STRAIGHT } from './junctions';
import type { Links } from './links';
import { carLane0 } from './lanes0';

/** A link this short before a junction, with no other way on, is the stub behind a stop line (m). */
const STUB_M = 40;
export const ARROW_L = 1;
export const ARROW_S = 2;
export const ARROW_R = 4;
/** Fewest car lanes at which an unmapped approach has a left lane of its own (estimate). */
const LEFT_LANE_FROM = 3;

/** The arrow bit of a movement (TURN_*). */
export function arrowOf(turn: number): number {
  return turn === TURN_STRAIGHT ? ARROW_S : turn === TURN_RIGHT ? ARROW_R : ARROW_L;
}

export class Movements {
  /** Per link: the stub it leads into (its end is no junction, its one way on ends at one), or -1. */
  readonly gate: Int32Array;
  /** Per link: 1 for such a stub, or a link inside a junction: a vehicle on it is passing through. */
  readonly passing: Uint8Array;
  /** Per link: arrow bits of all its ways through the junction ahead (0: no junction ahead). */
  readonly ways: Uint8Array;
  /** Per link: arrows per lane, 3 bits each from the innermost lane (0: any). */
  readonly arrows: Uint16Array;

  constructor(
    net: NetworkData,
    private readonly L: Links,
    private readonly J: Junctions,
  ) {
    const n = L.n;
    this.gate = new Int32Array(n).fill(-1);
    this.passing = new Uint8Array(n);
    this.ways = new Uint8Array(n);
    this.arrows = new Uint16Array(n);
    for (let l = 0; l < n; l++) {
      if (!L.valid[l]) continue;
      if (J.internal(l)) this.passing[l] = 1;
      const b = L.to[l]!;
      let on = -1;
      for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) {
        const m = L.outList[k]!;
        if (m !== (l ^ 1)) on = on < 0 ? m : -2;
      }
      if (on < 0 || J.internal(l) || J.internal(on) || L.length[on]! >= STUB_M) continue;
      if (L.round[on]! >= 0 || L.round[l]! >= 0) continue; // (each entry of a roundabout is on its own)
      if (J.isJunction[L.to[on]!] && this.waysFrom(on, on, 3) & ~ARROW_S) {
        this.gate[l] = on;
        this.passing[on] = 1;
      }
    }
    for (let l = 0; l < n; l++) {
      if (!L.valid[l] || J.internal(l)) continue;
      const g = this.gate[l]!;
      const e = g >= 0 ? g : l;
      if (!J.isJunction[L.to[e]!]) continue;
      this.ways[l] = this.waysFrom(e, e, 3);
      this.arrows[l] = this.lanes(net, l);
    }
  }

  private waysFrom(e: number, at: number, depth: number): number {
    const L = this.L;
    let bits = 0;
    const b = L.to[at]!;
    for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (at ^ 1) || m === (e ^ 1)) continue;
      if (this.J.internal(m)) {
        if (depth > 0) bits |= this.waysFrom(e, m, depth - 1);
        continue;
      }
      const t = this.J.turn(e, m);
      if (t !== TURN_BACK) bits |= arrowOf(t);
    }
    return bits;
  }

  private lanes(net: NetworkData, l: number): number {
    const L = this.L;
    const n = L.lanes[l]!;
    const ways = this.ways[l]!;
    const tag = net.turns ? net.turns[l]! : 0;
    const lo = carLane0(net, L, l);
    if (tag) {
      // an arrow for a way the drawn junction does not have binds nobody
      let out = 0;
      for (let k = 0; k < n; k++) {
        const b = (tag >> (3 * k)) & 7;
        out |= (b & ways || !b ? b : 0) << (3 * k);
      }
      return out;
    }
    if (n - lo < LEFT_LANE_FROM || !(ways & ARROW_L) || !(ways & ARROW_S)) return 0;
    let out = ARROW_L << (3 * lo);
    for (let k = lo + 1; k < n; k++)
      out |= (ARROW_S | (k === n - 1 && ways & ARROW_R ? ARROW_R : 0)) << (3 * k);
    return out;
  }

  /** Lane k of link l may be used for arrow bit `a`. */
  allows(l: number, k: number, a: number): boolean {
    const b = (this.arrows[l]! >> (3 * k)) & 7;
    return b === 0 || (b & a) !== 0;
  }

  /** Link l has a lane from which only arrow `a` goes (its movement can have a light of its own). */
  ownLane(l: number, a: number): boolean {
    let own = false;
    for (let k = 0; k < this.L.lanes[l]!; k++) {
      const b = (this.arrows[l]! >> (3 * k)) & 7;
      if (b === a) own = true;
      else if (b & a) return false; // another lane has it too, with other ways: one light for both
    }
    return own;
  }

  /** The lane of l nearest to `lane` marked for arrow bit `a` (not below lo), or -1 where no lane is marked for it. */
  laneFor(l: number, lane: number, a: number, lo: number): number {
    const mask = this.arrows[l]!;
    if (!mask) return -1;
    let best = -1;
    for (let k = lo; k < this.L.lanes[l]!; k++)
      if ((mask >> (3 * k)) & a && (best < 0 || Math.abs(k - lane) < Math.abs(best - lane))) best = k;
    return best;
  }
}
