// The way a unit with blue lights takes through the street (user 2026-12-22: "the fire engines are not
// aggressive enough. They should go in the oncoming, cars should make them way (but without crashing into
// parked cars, other vehicles, or buildings) ... also go onto walkways if there are no people"). It used
// to drive at a fixed offset from its lane and to overtake only well away from junctions, where no queue
// stands. Now its next RANGE_M are driven ahead in thought, at lines all across the street: its own
// lanes, the tram track, the oncoming lane and, where nobody walks and nothing stands there, the walkway.
// Each line is followed as its body would (it swings over as it drives), against the bodies of the
// vehicles, the parked cars and the houses; it takes the one that brings it on. What is ahead on its line
// is what it stops for (V.obs), so it touches nothing. Where no line gets it past, the cars ahead are
// told to drive on out of its way (corridor.ts), and those coming towards it to wait beyond it.
import { EDGE_BRIDGE, EDGE_TUNNEL, type NetworkData } from '../data/network';
import { KIND_LOOK } from '../kinds';
import type { SimWorld } from '../world';
import { rightKerb } from './carriageway';
import { LANE_W, linkPoint, segLevel, type Links } from './links';
import type { Parking } from './parking';
import { houseAt, parkedAt } from './standing';
import type { TurnPath } from './path';
import { WHY_CAR, WHY_PERSON, type Vehicles } from './vehicles';
import { carLane0 } from './lanes0';

/** How far ahead it looks (m), and in what steps (m). */
export const RANGE_M = 44;
const STEP_M = 2;
/** Lines tried this far apart (m). */
const LINE_M = 0.45;
/** It swings over by this much per metre driven (place.ts moves it the same). */
export const SWING = 0.3;
/** ... and a car at walking pace by this much. */
export const SWING_CAR = 0.55;
/** Clear space it keeps beside its body, and at the least where it squeezes by what it is beside already (m). */
const CLEAR_M = 0.2;
const TIGHT_M = 0.04;
/** It goes onto the walkway by at most this (m), not within this of a junction (poles, waiting people). */
const KERB_M = 2.4;
const KERB_ENDS_M = 11;
/** What a line costs, in metres of free road: per metre off its usual place, on the oncoming side, on the walkway. */
const OFF_COST = 0.7;
const ONCOMING_COST = 1;
const KERB_COST = 9;
/** It changes to another line only when that brings it this much further (m). */
const BETTER_M = 4;
/** With this much free road it keeps its line (m). */
const ENOUGH_M = 32;
/** Behind something that stands it stops this much further back: room to swing out round it (m). */
const STAND_OFF_M = 4.5;
/** Vehicles moving are judged where they will be in this long (s). */
const LEAD_S = 1.6;
/** It looks for a better line every so many ticks. */
const EVERY = 3;
/** People this near its body's side are in its way (m). */
const PEOPLE_M = 0.25;
/** ... within this far of it, and further at speed (m). */
const LOOK_M = 10;
/** Lines tried across the street past the junction (m apart). */
const NEXT_LINE_M = 0.9;
/** Held nose to nose this long (s) it backs up, this far at most (m), at this speed (m/s). */
const BACK_AFTER_S = 3;
const BACK_M = 6;
const BACK_V = 1.2;
/**
 * Held this long by nothing but a parked car or a house beside its line (s), it squeezes by, this far (m): the
 * outlines are not exact, and an engine stood at a corner for minutes (user 2026-12-22, (1200, -300)).
 */
const SQUEEZE_AFTER_S = 5;
const SQUEEZE_M = 14;
/** A body may reach over the kerb by this much anywhere (m). */
const OVER_KERB_M = 0.65;

export class Ways {
  parking: Parking | null = null;
  path: TurnPath | null = null;
  /** Per vehicle: its line (m right of the centreline; NaN: none yet), on which link, and 1 while it has one. */
  private readonly line: Float32Array;
  private readonly link: Int32Array;
  readonly on: Uint8Array;
  /** Per vehicle, 1: no line gets it past what is ahead (the cars there drive on). */
  readonly shut: Uint8Array;
  /** Per vehicle, 1: its line runs on the oncoming side. */
  readonly left: Uint8Array;
  /** Per vehicle: how far it has backed up lately (m). */
  private readonly backed: Float32Array;
  /** Per vehicle: up to this s on its link it squeezes by what is parked or built there. */
  private readonly tight: Float32Array;
  private readonly pt = new Float64Array(5);
  /** What the last trace met: an agent slot, or -1 (a parked car, a house, people on the walkway). */
  private met = -1;
  private touch0 = -1;
  private touch1 = -1;
  /** Bounds of the carriageway across the vehicle's link (m right of the centreline). */
  private lo = 0;
  private hi = 0;
  private kerbs = false;
  /** Its offset on the next link in the trace at hand; the last trace ended past the junction. */
  private to = NaN;
  private beyond = false;
  /** While `look`: the first person on the line, and how far off. */
  private look = false;
  private person = -1;
  private people = Infinity;
  /** Counters (stats): lines taken on the oncoming side and on the walkway. */
  oncoming = 0;
  walkway = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    capacity: number,
  ) {
    this.line = new Float32Array(capacity).fill(NaN);
    this.link = new Int32Array(capacity).fill(-1);
    this.on = new Uint8Array(capacity);
    this.shut = new Uint8Array(capacity);
    this.left = new Uint8Array(capacity);
    this.backed = new Float32Array(capacity);
    this.tight = new Float32Array(capacity).fill(-1);
  }

  forget(V: Vehicles, i: number): void {
    if (!this.on[i]) return;
    this.on[i] = this.shut[i] = this.left[i] = 0;
    this.line[i] = NaN;
    this.backed[i] = 0;
    this.link[i] = -1;
    this.tight[i] = -1;
    V.over[i] = 0;
    V.latNext[i] = NaN;
  }

  /** How far vehicle i is from the middle of its lane (m). */
  off(V: Vehicles, i: number): number {
    return V.lat[i]! - this.L.offset0[V.link[i]!]! - V.lane[i]! * LANE_W;
  }

  /** One tick of unit i: its sideways offset from its lane (V.shift), and what is ahead of it (V.obs). */
  tick(w: SimWorld, V: Vehicles, i: number): void {
    const L = this.L;
    const l = V.link[i]!;
    if (!this.path) return;
    this.on[i] = 1;
    V.over[i] = 1;
    const lane0 = carLane0(this.net, L, l);
    const r = l ^ 1;
    const two = L.valid[r] === 1;
    this.hi = rightKerb(L, l);
    this.lo = two ? -rightKerb(L, r) : -this.hi;
    this.kerbs = !(this.net.edgeFlags[l >> 1]! & (EDGE_BRIDGE | EDGE_TUNNEL));
    const hw = KIND_LOOK[V.kind[i]!]!.width / 2;
    const own = L.offset0[l]! + V.lane[i]! * LANE_W;
    const stands = V.standLat[i]!;
    const many = L.lanes[l]! - lane0 >= 2;
    const usual = !Number.isNaN(stands) ? stands : many ? L.offset0[l]! + (lane0 + 0.5) * LANE_W : own;
    // no further than its stand
    const range = Math.min(RANGE_M, Math.max(V.hold[i]! - V.s[i]!, 0) + STEP_M);
    if (this.link[i] !== l || Number.isNaN(this.line[i]!)) {
      this.link[i] = l;
      this.tight[i] = -1;
      // (the line it came out of the junction on)
      this.line[i] = Number.isNaN(this.line[i]!) || V.prev[i]! < 0 ? usual : V.lat[i]!;
    }
    if (V.stopT[i]! > SQUEEZE_AFTER_S && V.obs[i]! < 2 * STEP_M && V.obsSlot[i]! < 0)
      this.tight[i] = V.s[i]! + SQUEEZE_M;
    this.beside(w, V, i, hw);
    this.to = V.latNext[i]!;
    let free = this.trace(w, V, i, this.line[i]!, hw, range);
    let met = this.met;
    const score = this.score(V, w, i, this.line[i]!, usual, free, met, hw, range);
    const off = Math.abs(this.line[i]! - usual);
    if ((w.tick + i) % EVERY === 0 && (free < Math.min(ENOUGH_M, range) || off > 0.3)) {
      let best = score + (free >= Math.min(ENOUGH_M, range) ? 0.5 : Math.min(BETTER_M, range / 3));
      const kerb = this.kerbs ? KERB_M : 0;
      const a = this.lo + hw + CLEAR_M - kerb;
      const b = this.hi - hw - CLEAR_M + kerb;
      const n = Math.max(1, Math.ceil((b - a) / LINE_M));
      for (let k = -1; k <= n; k++) {
        const c = k < 0 ? usual : a + ((b - a) * k) / n;
        // (a line cannot be worth more than its whole range)
        if (this.worth(c, usual, hw) + range <= best) continue;
        const f = this.trace(w, V, i, c, hw, range);
        const q = this.score(V, w, i, c, usual, f, this.met, hw, range);
        if (q <= best) continue;
        best = q;
        if (c + hw > this.hi + OVER_KERB_M || c - hw < this.lo - OVER_KERB_M) {
          if (!this.offRoad(this.line[i]!, hw)) this.walkway++;
        } else if (two && c - hw < -0.3 && this.line[i]! - hw >= -0.3) this.oncoming++;
        this.line[i] = c;
      }
    }
    // blocked past the junction: out of it onto another line of the next street
    const next = V.next[i]!;
    if (next < 0) V.latNext[i] = NaN;
    else if ((w.tick + i) % EVERY === 1 && free < range && this.beyond) {
      const lane = this.path.laneLat(next, this.path.laneInto(l, next, V.lane[i]!));
      const n2 = next ^ 1;
      const a = (L.valid[n2] ? -rightKerb(L, n2) : -rightKerb(L, next)) + hw + CLEAR_M;
      const b = rightKerb(L, next) - hw - CLEAR_M;
      const was = V.latNext[i]!;
      let best = free + BETTER_M;
      for (let k = -1; k * NEXT_LINE_M <= b - a; k++) {
        const c = k < 0 ? lane : a + k * NEXT_LINE_M;
        this.to = c;
        const f = this.trace(w, V, i, this.line[i]!, hw, range);
        const q =
          f - OFF_COST * Math.abs(c - lane) + OFF_COST * (Number.isNaN(was) ? 0 : Math.abs(was - lane));
        if (q <= best) continue;
        best = q;
        V.latNext[i] = k < 0 ? NaN : c;
      }
      this.to = V.latNext[i]!;
    }
    this.people = Infinity;
    this.look = true;
    free = this.trace(w, V, i, this.line[i]!, hw, range);
    this.look = false;
    met = this.met;
    const c = this.line[i]!;
    this.left[i] = two && c - hw < 0.2 ? 1 : 0;
    V.shift[i] = c - own;
    // what is ahead on its line
    let obs = free >= range - STEP_M ? Infinity : free;
    let v = 0;
    const j = obs < Infinity && met >= 0 ? this.vehOf(V, met) : -1;
    if (j >= 0) v = Math.max(0, V.v[j]! * Math.cos(V.heading[j]! - V.heading[i]!));
    this.shut[i] = free < Math.min(18, range - STEP_M) ? 1 : 0;
    if (obs < Infinity && v < 1 && range >= RANGE_M) obs = Math.max(0, obs - STAND_OFF_M);
    V.obsWhy[i] = WHY_CAR;
    V.obsSlot[i] = met;
    V.obsV[i] = v;
    V.blk[i] = met;
    // people on its line step aside for it (peds/make-room.ts); it stops for those who have not yet
    const p = this.people;
    if (p < Infinity) {
      const f = this.person;
      w.agents.nudge[f] = w.tick;
      w.agents.nudgeBy[f] = V.slot[i]!;
      w.agents.press[V.slot[i]!] = w.tick;
      w.agents.pressGen[V.slot[i]!] = 1;
      if (p < obs) {
        obs = p;
        V.obsWhy[i] = WHY_PERSON;
        V.obsSlot[i] = f;
        V.obsV[i] = 0;
        V.blk[i] = -1;
      }
    }
    V.obs[i] = obs;
    V.obsS[i] = V.s[i]!;
    this.backUp(w, V, i, obs, met, hw);
  }

  /** Nose to nose with what is ahead, no room to swing out: it backs up a little first. */
  private backUp(w: SimWorld, V: Vehicles, i: number, obs: number, met: number, hw: number): void {
    if (V.v[i]! > 0.3) this.backed[i] = Math.max(0, this.backed[i]! - V.v[i]! * w.dt);
    if (met < 0 || obs > 1 || V.v[i]! > 0.05 || V.stopT[i]! < BACK_AFTER_S || this.backed[i]! > BACK_M)
      return;
    const d = BACK_V * w.dt;
    const s = V.slot[i]!;
    const P = w.agents.pos;
    const h = P[s * 4 + 3]!;
    const hl = V.len[i]! / 2;
    if (V.s[i]! - V.len[i]! - d < 1) return;
    const x = P[s * 4]! - Math.cos(h) * (d + 1);
    const z = P[s * 4 + 2]! - Math.sin(h) * (d + 1);
    const lvl = w.agents.level[s]!;
    if (w.obstacles.hits(x, z, h, hl, hw, 3, s, met, -1, lvl) >= 0) return;
    if (w.obstacles.hits(x, z, h, hl, hw + PEOPLE_M, 4, s, -1, -1, lvl) >= 0) return;
    this.backed[i] = this.backed[i]! + d;
    V.s[i] = V.s[i]! - d;
    V.obs[i] = V.obs[i]! + d;
    V.obsS[i] = V.s[i]!;
  }

  /**
   * Whether a body `len` m long and 2 hw wide gets along link l from s0 to s1 on one line past all that
   * stands there: vehicles, parked cars, houses (over the kerb a little too, as the police wave it).
   */
  room(w: SimWorld, l: number, s0: number, s1: number, len: number, hw: number, self: number): boolean {
    const L = this.L;
    const hi = rightKerb(L, l);
    const lo = L.valid[l ^ 1] ? -rightKerb(L, l ^ 1) : -hi;
    const a = lo + hw - KERB_M / 2;
    const b = hi - hw + KERB_M / 2;
    const n = Math.max(1, Math.ceil((b - a) / LINE_M));
    const pt = this.pt;
    for (let k = 0; k <= n; k++) {
      const c = b - ((b - a) * k) / n;
      let ok = true;
      for (let s = s0; ok && s <= s1; s += len) {
        linkPoint(this.net, L, l, s, c, 0, pt);
        ok =
          w.obstacles.hits(pt[0]!, pt[2]!, pt[3]!, len / 2, hw + TIGHT_M, 3, self, -1, -1, 0) < 0 &&
          !parkedAt(this.L, this.parking, l, s, c, len / 2, hw) &&
          !houseAt(w, pt[0]!, pt[2]!, pt[3]!, len / 2, hw);
      }
      if (ok) return true;
    }
    return false;
  }

  private offRoad(c: number, hw: number): boolean {
    return c + hw > this.hi + OVER_KERB_M || c - hw < this.lo - OVER_KERB_M;
  }

  /** What line c is worth before any free road. */
  private worth(c: number, usual: number, hw: number): number {
    return (
      -OFF_COST * Math.abs(c - usual) -
      (this.lo < -this.hi + 0.01 && c - hw < -0.3 && usual > 0 ? ONCOMING_COST : 0) -
      (this.offRoad(c, hw) ? KERB_COST : 0)
    );
  }

  private score(
    V: Vehicles,
    w: SimWorld,
    i: number,
    c: number,
    usual: number,
    free: number,
    met: number,
    hw: number,
    range: number,
  ): number {
    let f = free;
    if (met >= 0 && f < range) {
      const j = this.vehOf(V, met);
      const v = j >= 0 ? V.v[j]! : 3;
      f += v * LEAD_S * Math.cos(w.agents.pos[met * 4 + 3]! - V.heading[i]!);
    }
    return Math.min(Math.max(f, 0), range) + this.worth(c, usual, hw);
  }

  vehOf(V: Vehicles, slot: number): number {
    for (let j = 0; j < V.n; j++) if (V.alive[j] && V.slot[j] === slot) return j;
    return -1;
  }

  /** The bodies unit i stands beside already, nearer than CLEAR_M: it may drive on past them. */
  private beside(w: SimWorld, V: Vehicles, i: number, hw: number): void {
    const s = V.slot[i]!;
    const o = s * 4;
    const P = w.agents.pos;
    const lvl = w.agents.level[s]!;
    const hl = V.len[i]! / 2;
    this.touch0 = this.touch1 = -1;
    const m = CLEAR_M + 0.1;
    this.touch0 = w.obstacles.hits(P[o]!, P[o + 2]!, P[o + 3]!, hl + m, hw + m, 3, s, -1, -1, lvl);
    if (this.touch0 >= 0)
      this.touch1 = w.obstacles.hits(P[o]!, P[o + 2]!, P[o + 3]!, hl + m, hw + m, 3, s, this.touch0, -1, lvl);
  }

  /** Metres unit i can drive on while it swings over to line c, before its body would meet something. */
  private trace(w: SimWorld, V: Vehicles, i: number, c: number, hw: number, range: number): number {
    const L = this.L;
    const net = this.net;
    const path = this.path!;
    const O = w.obstacles;
    const l = V.link[i]!;
    const slot = V.slot[i]!;
    const lvl = w.agents.level[slot]!;
    const hl = V.len[i]! / 2;
    const mid = V.s[i]! - hl;
    const cur = V.lat[i]!;
    const swing = V.esc[i] ? SWING_CAR : SWING;
    const next = V.next[i]!;
    const end = L.length[l]!;
    const past = next >= 0 ? path.turnOut(next) : 0;
    const pt = this.pt;
    const P = w.agents.pos;
    this.met = -1;
    this.beyond = false;
    // (a car that squeezes past something close, in finer steps: it clipped a corner between two of them)
    const step = V.esc[i] ? STEP_M / 4 : STEP_M;
    for (let d = step; d <= range; d += d < 4 * STEP_M ? step : STEP_M) {
      const s = mid + d;
      const dl = c - cur;
      const lat = cur + Math.max(-swing * d, Math.min(swing * d, dl));
      let on = l;
      if (s <= end + past) {
        path.point(l, s, lat, V.lane[i]!, V.latIn[i]!, V.hint[i]!, V.prev[i]!, next, pt, this.to);
      } else {
        // beyond the junction: along the lane it turns into
        if (next < 0 || s - end > L.length[next]!) return range;
        on = next;
        const far = Number.isNaN(this.to) ? path.laneLat(next, path.laneInto(l, next, V.lane[i]!)) : this.to;
        linkPoint(net, L, next, s - end, far, 0, pt);
      }
      const x = pt[0]!;
      const z = pt[2]!;
      const yaw = on === l && Math.abs(dl) > swing * d ? Math.atan(swing) * Math.sign(dl) : 0;
      const h = pt[3]! + yaw;
      const at = segLevel(net, on, pt[4]!);
      let j = O.hits(
        x,
        z,
        h,
        hl,
        hw + CLEAR_M,
        3,
        slot,
        this.touch0,
        this.touch1,
        s <= end + past ? lvl : at,
      );
      // what it is beside now: past it as tightly as it stands, but never nearer
      for (let k = 0; j < 0 && k < 2; k++) {
        const t = k ? this.touch1 : this.touch0;
        if (t < 0 || !O.touches(t, x, z, h, hl, hw + TIGHT_M)) continue;
        const o = slot * 4;
        // (clear of it now: then clear of it all the way, also when it swings back in past it)
        if (!O.touches(t, P[o]!, P[o + 2]!, P[o + 3]!, hl, hw + TIGHT_M)) {
          j = t;
          break;
        }
        const was = Math.hypot(P[t * 4]! - P[o]!, P[t * 4 + 2]! - P[o + 2]!);
        if (Math.hypot(P[t * 4]! - x, P[t * 4 + 2]! - z) < was) j = t;
      }
      if (j >= 0) {
        this.met = j;
        this.beyond = s + hl > end;
        return Math.max(0, d - STEP_M);
      }
      if (this.look && this.people === Infinity && d < LOOK_M + 2.5 * V.v[i]!) {
        const f = O.hits(x, z, h, hl, hw + PEOPLE_M, 4, slot, -1, -1, lvl);
        if (f >= 0) {
          this.person = f;
          this.people = Math.max(0, d - STEP_M);
        }
      }
      if (on !== l || s > end || this.tight[i]! > V.s[i]!) continue;
      if (parkedAt(this.L, this.parking, l, s, lat, hl, hw)) return Math.max(0, d - STEP_M);
      if (lat + hw > this.hi + 0.1 || lat - hw < this.lo - 0.1) {
        // on the walkway: nobody there, no house, not at a junction's corner
        const deep = lat + hw > this.hi + OVER_KERB_M || lat - hw < this.lo - OVER_KERB_M;
        if (deep && Math.abs(c - cur) > 0.3 && (s < KERB_ENDS_M || s > end - KERB_ENDS_M))
          return Math.max(0, d - STEP_M);
        if (deep && O.hits(x, z, h, hl, hw + 0.5, 4, slot, -1, -1, lvl) >= 0) return Math.max(0, d - STEP_M);
        if (houseAt(w, x, z, h, hl, hw)) return Math.max(0, d - STEP_M);
      }
    }
    return range;
  }
}
