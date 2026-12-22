// Blue-light vehicles that overtake (M6b, "aggressive engines"; user 2026-12-18, decision A): the
// corridor (corridor.ts) moves cars aside, but a tram, a bus or a unit standing in the lane cannot move.
// A unit held behind one goes round it: on the tram track left of its lane where the street has one,
// else on the oncoming lane when that is clear for the whole manoeuvre plus a margin. Never near a
// junction or on a curve; it goes back into its lane past the last body, or at once when the way ahead
// fills while there is room beside it. Bodies are always sensed (vehicles.ts): it never drives through one.
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { LANE_W, linkPoint, segLevel, type Links } from './links';
import type { Vehicles } from './vehicles';
import { carLane0 } from './window';

/** It overtakes after standing or crawling this long behind something (s). */
const HELD_S = 2;
const HELD_V = 1.5;
/** Not within this far of the end of its link, where the junction begins (m). */
const JUNCTION_M = 15;
/** The road turns by at most this over the manoeuvre (rad). */
const CURVE_RAD = 0.35;
/** The longest queue it passes (m), and the room it needs in its lane beyond it (m). */
const PASS_MAX_M = 80;
const GAP_M = 3;
/** Its speed while passing (m/s, for the time it takes) and the margin against oncoming traffic (s). */
const PASS_V = 8;
const MARGIN_S = 4;
/** Half the width it needs clear on the lane it goes over to (m). */
const HALF_W = 1.4;

export class Overtake {
  /** Per vehicle: seconds held, the lateral shift while overtaking (0 none) and where it ends (s on its link). */
  private readonly held: Float32Array;
  private readonly shift: Float32Array;
  private readonly until: Float32Array;
  private readonly link: Int32Array;
  private readonly pt = new Float64Array(5);
  /** Counters (stats). */
  onTracks = 0;
  oncoming = 0;
  aborted = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    capacity: number,
  ) {
    this.held = new Float32Array(capacity);
    this.shift = new Float32Array(capacity);
    this.until = new Float32Array(capacity);
    this.link = new Int32Array(capacity).fill(-1);
  }

  /**
   * One tick of blue vehicle i in lane `lane0`: the lateral shift from its lane it drives at (0: as the
   * corridor has it). V.over marks it for the stepper, which then ignores what stands in its own lane.
   */
  tick(w: SimWorld, V: Vehicles, i: number): number {
    const l = V.link[i]!;
    if (this.shift[i] !== 0) {
      const back = this.clearBeside(w, V, i);
      const blocked = V.obs[i]! < 4 && V.v[i]! < 0.5;
      if (this.link[i] !== l || (V.s[i]! >= this.until[i]! && back) || (blocked && back)) {
        if (blocked && V.s[i]! < this.until[i]!) this.aborted++;
        this.end(V, i);
        return 0;
      }
      return this.shift[i]!;
    }
    const slow = V.v[i]! < HELD_V && V.hold[i] === Infinity;
    this.held[i] = slow ? this.held[i]! + w.dt : 0;
    if (this.held[i]! < HELD_S || (w.tick + i) % 5 !== 0) return 0;
    const pass = this.passLength(w, V, i);
    if (!(pass > 0) || V.s[i]! + pass > this.L.length[l]! - JUNCTION_M || this.bends(l, V.s[i]!, pass))
      return 0;
    const lane0 = carLane0(this.net, this.L, l);
    const r = l ^ 1;
    if (V.lane[i] !== lane0) return 0;
    let shift = 0;
    if (lane0 > 0 && this.clear(w, V, i, -LANE_W * lane0, pass + GAP_M)) {
      shift = -LANE_W * lane0;
      this.onTracks++;
    } else if (this.L.valid[r]) {
      // to the middle of the oncoming traffic's lane nearest the centreline
      const over = -this.L.offset0[r]! - carLane0(this.net, this.L, r) * LANE_W;
      const own = this.L.offset0[l]! + lane0 * LANE_W;
      const need = pass + (pass / PASS_V + MARGIN_S) * this.L.speed[r]!;
      if (
        this.clear(w, V, i, over - own, pass + GAP_M) &&
        this.noneComing(V, r, this.L.length[r]! - V.s[i]!, need, V.blue[i] ? Infinity : pass + GAP_M)
      ) {
        shift = over - own;
        this.oncoming++;
      }
    }
    if (shift === 0) return 0;
    this.shift[i] = shift;
    this.until[i] = V.s[i]! + pass;
    this.link[i] = l;
    V.over[i] = 1;
    V.sidestep[i] = 1;
    return shift;
  }

  private end(V: Vehicles, i: number): void {
    this.shift[i] = 0;
    this.held[i] = 0;
    V.over[i] = 0;
    V.sidestep[i] = 1;
  }

  /** A vehicle index given to another vehicle, or its call over: nothing left of a manoeuvre. */
  forget(V: Vehicles, i: number): void {
    if (this.shift[i] !== 0) this.end(V, i);
    this.held[i] = 0;
  }

  /** Metres vehicle i must drive to have passed the bodies ahead in its lane (NaN: nothing there, too long). */
  private passLength(w: SimWorld, V: Vehicles, i: number): number {
    const o = V.slot[i]! * 4;
    const P = w.agents.pos;
    const h = V.heading[i]!;
    const c = Math.cos(h);
    const s = Math.sin(h);
    let d = 0; // from its front
    const fx = P[o]! + c * V.len[i]! * 0.5;
    const fz = P[o + 2]! + s * V.len[i]! * 0.5;
    const lvl = w.agents.level[V.slot[i]!]!;
    const room = V.len[i]! + 2 * GAP_M;
    for (let k = 0; k < 12 && d < PASS_MAX_M; k++) {
      const g = w.obstacles.ahead(fx + c * d, fz + s * d, h, room, 0.9, 3, -2, V.slot[i]!, -1, -1, lvl);
      if (g >= room) return d > 0 ? d + V.len[i]! + GAP_M : NaN;
      const f = w.obstacles.found;
      const along = (P[f * 4]! - fx) * c + (P[f * 4 + 2]! - fz) * s;
      d = Math.max(d + 1, along + w.obstacles.half[f]! + 0.5);
    }
    return NaN;
  }

  /** Nothing within `range` m ahead of vehicle i on a line `lat` m right of its own. */
  private clear(w: SimWorld, V: Vehicles, i: number, lat: number, range: number): boolean {
    const o = V.slot[i]! * 4;
    const h = V.heading[i]!;
    const c = Math.cos(h);
    const s = Math.sin(h);
    const back = V.len[i]! * 0.5; // from its rear: it moves across beside where it stands
    const x = w.agents.pos[o]! - c * back - s * lat;
    const z = w.agents.pos[o + 2]! - s * back + c * lat;
    const reach = range + V.len[i]!;
    const lvl = w.agents.level[V.slot[i]!]!;
    return w.obstacles.ahead(x, z, h, reach, HALF_W, 7, -2, V.slot[i]!, -1, -1, lvl) >= reach;
  }

  /** Its own lane beside vehicle i is free for its body. */
  private clearBeside(w: SimWorld, V: Vehicles, i: number): boolean {
    return this.clear(w, V, i, -this.shift[i]!, GAP_M);
  }

  /**
   * No vehicle on link r with its front within `need` m short of `at`. One standing further than `still` m
   * off is not coming (the queue at the other end of a closed street, for a car going round a unit in it).
   */
  private noneComing(V: Vehicles, r: number, at: number, need: number, still: number): boolean {
    const L = this.L;
    for (let k = L.laneBase[r]!; k < L.laneBase[r]! + L.lanes[r]!; k++)
      for (let q = V.laneStart[k]!; q < V.laneStart[k + 1]!; q++) {
        const j = V.order[q]!;
        if (!V.alive[j] || V.link[j] !== r || V.s[j]! >= at || V.s[j]! <= at - need) continue;
        if (V.v[j]! < 0.3 && V.s[j]! < at - still) continue;
        return false;
      }
    return true;
  }

  private bends(l: number, s: number, pass: number): boolean {
    linkPoint(this.net, this.L, l, s, 0, 0, this.pt);
    const h = this.pt[3]!;
    if (segLevel(this.net, l, this.pt[4]!) !== 0) return true; // (a tunnel)
    for (let d = 10; d <= pass; d += 10) {
      linkPoint(this.net, this.L, l, s + d, 0, 0, this.pt);
      if (Math.cos(this.pt[3]! - h) < Math.cos(CURVE_RAD)) return true;
    }
    return false;
  }
}
