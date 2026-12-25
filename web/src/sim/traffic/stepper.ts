// One IDM substep for every vehicle (split out of traffic/index.ts): car-following in the lane, then
// for a lane leader the junction control (control.ts: signals, priority, the junction box, the tail
// of the next link, merges), sensed obstacles and parking; past its link's end a vehicle moves on to
// the next one (advance.ts).
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { isSlowKind, isUnitKind } from '../kinds';
import { advance, toTurnLane } from './advance';
import { ETA_MIN_V, leaderControl, MAX_WAIT_S, type Lead } from './control';
import type { EntryCtx } from './entry';
import { IDM, idmAccel, integrateInto } from './idm';
import type { Jams } from './jams';
import type { Junctions } from './junctions';
import type { Links } from './links';
import { freeLane } from './merge';
import { NEXT_BACK_M, type ClosedLinks } from './closed';
import type { Movements } from './movements';
import { overallTurn } from './entry';
import { ESCAPE_V } from './escape';
import type { Parking } from './parking';
import type { Signals } from './signals';
import {
  WHY_FREE,
  type Vehicles,
  WHY_LEADER,
  WHY_PARK,
  WHY_HOLD,
  WHY_CLOSED,
  LONG_GAP_M,
  LONG_LEN_M,
} from './vehicles';
import { carLane0, type TrafficWindow } from './window';
import { aside, ASIDE_MULTI_V, ASIDE_SINGLE_V, flushed } from './corridor';
import { passes, TOP_SPEED } from './two-wheel';

/** A blue-light vehicle drives up to this factor over the limit, and at most BLUE_MAX_V (m/s; rules). */
/** A vehicle leaving a junction faster than this (m/s) keeps its movement reserved until its rear is out. */
const TAIL_HOLD_V = 2.5;
const BLUE_V0F = 1.3;
const BLUE_MAX_V = 22.2;

/** Vehicles change to their turn lane only farther than this from the junction (m). */
const LANE_CHANGE_MIN_M = 15;
/** ... and only once its rear is this far past the link's start (m) … */
const LANE_CHANGE_AFTER_M = 4;
/** ... and only while moving at least this fast (m/s): a lane change needs room to steer across. */
const LANE_CHANGE_MIN_V = 1.5;
/** A vehicle standing this long (s) behind a held one steps round it. */
const SIDESTEP_WAIT_S = 3;
/** Held vehicles this far ahead in the lane (m) are stepped round. */
const SIDESTEP_LOOK_M = 60;

/** A held vehicle (V.hold) stands within SIDESTEP_LOOK_M ahead of rank r in its lane. */
function heldAhead(V: Vehicles, o: Int32Array, r: number, laneEnd: number, l: number): boolean {
  const i = o[r]!;
  for (let q = r + 1; q < laneEnd && q <= r + 8; q++) {
    const j = o[q]!;
    if (!V.alive[j] || V.link[j] !== l) continue;
    if (V.s[j]! - V.s[i]! > SIDESTEP_LOOK_M) return false;
    if (V.hold[j] !== Infinity && V.v[j]! < 0.3) return true;
  }
  return false;
}

/** Into the lane beside (left first) if it has room there; it edges across (place.ts creep). */
function sidestep(c: StepCtx, i: number, l: number): void {
  const V = c.V;
  const lane = V.lane[i]!;
  const lo = carLane0(c.net, c.L, l);
  const len = V.len[i]!;
  for (let d = -1; d <= 1; d += 2) {
    const to = lane + d;
    if (to < lo || to >= c.L.lanes[l]!) continue;
    if (!c.win.roomAt(V, l, to, V.s[i]!, len, len + 4)) continue;
    V.lane[i] = to;
    V.sidestep[i] = 1;
    return;
  }
}

export interface StepCtx {
  net: NetworkData;
  L: Links;
  V: Vehicles;
  sig: Signals;
  J: Junctions;
  M: Movements;
  win: TrafficWindow;
  parking: Parking | null;
  closed: ClosedLinks;
  entry: EntryCtx;
  jams: Jams | null;
  counters: { despawnSink: number; courtesy: number };
  remove(w: SimWorld, i: number, fade: boolean): void;
}

export class Stepper {
  /** Agent time (s) since start: drives the signal cycles. */
  t = 0;
  /** Per link: lowest class id among the in-links of its end node (1 = biggest road). */
  readonly top: Uint8Array;
  /** Per link: seconds until its lane leader reaches the end (last tick), for yielding. */
  eta: Float32Array;
  private etaNext: Float32Array;
  /** ... of lane leaders going on through the node, not turning left (an oncoming left-turner's view). */
  etaThru: Float32Array;
  private etaThruNext: Float32Array;
  /** Links written in eta / etaNext (only lane leaders near the end write), for a cheap reset. */
  private etaSet: Int32Array;
  private etaNextSet: Int32Array;
  private etaN = 0;
  private etaNextN = 0;
  /** Per lane key: the substep in which a vehicle last entered it. */
  readonly entered: Int32Array;
  /**
   * ... and that vehicle: the lane order is sorted once a tick, so one that entered in an earlier
   * substep is not yet the lane's tail, and a car from the other lane drove in ahead of it, through it.
   */
  readonly enteredBy: Int32Array;
  substep = 0;
  readonly pt = new Float64Array(5);
  private readonly lead: Lead = { gap: 0, vl: 0, why: 0, ws: -1, toStop: -1, removed: false };
  private readonly dvds = new Float64Array(2);

  constructor(net: NetworkData, links: Links) {
    this.entered = new Int32Array(links.laneKeys).fill(-1);
    this.enteredBy = new Int32Array(links.laneKeys).fill(-1);
    this.eta = new Float32Array(links.n).fill(Infinity);
    this.etaNext = new Float32Array(links.n).fill(Infinity);
    this.etaThru = new Float32Array(links.n).fill(Infinity);
    this.etaThruNext = new Float32Array(links.n).fill(Infinity);
    this.etaSet = new Int32Array(links.n);
    this.etaNextSet = new Int32Array(links.n);
    const top = new Uint8Array(net.nodeX.length).fill(255);
    for (let l = 0; l < links.n; l++)
      if (links.valid[l]) top[links.to[l]!] = Math.min(top[links.to[l]!]!, links.cls[l]!);
    this.top = new Uint8Array(links.n);
    for (let l = 0; l < links.n; l++) this.top[l] = top[links.to[l]!]!;
  }

  /** One IDM substep for every vehicle. */
  /** Marks link l's lane leader due at its end in `eta` s (for those giving way to it). */
  markEta(l: number, eta: number, thru = true): void {
    if (this.etaNext[l] === Infinity) this.etaNextSet[this.etaNextN++] = l;
    this.etaNext[l] = Math.min(this.etaNext[l]!, eta);
    if (thru) this.etaThruNext[l] = Math.min(this.etaThruNext[l]!, eta);
  }

  step(c: StepCtx, w: SimWorld, dt0: number): void {
    const L = c.L;
    const V = c.V;
    V.sort(L);
    this.substep++;
    for (let k = 0; k < this.etaNextN; k++) {
      this.etaNext[this.etaNextSet[k]!] = Infinity;
      this.etaThruNext[this.etaNextSet[k]!] = Infinity;
    }
    this.etaNextN = 0;
    const o = V.order;
    const total = V.live; // removals during the loop must not shorten it
    const rm = V.farRate - 1;
    const odd = w.tick & rm;
    for (let r = 0; r < total; r++) {
      const i = o[r]!;
      if (!V.alive[i]) continue;
      // turning round at a closure (closed.ts): it stands in its lane until the turn is done
      // in a crash: impact.ts moves it, then it stands
      // (nor one driven by a plan out of a jam: jams.ts)
      if (V.crash[i] || V.man[i]) continue;
      if (c.closed.turnT[i]! >= 0) {
        V.v[i] = 0;
        continue;
      }
      const l = V.link[i]!;
      const key = L.laneBase[l]! + V.lane[i]!;
      const laneEnd = V.laneStart[key + 1]!;
      const v = V.v[i]!;
      const len = L.length[l]!;
      const toEnd = len - V.s[i]!;
      // hidden and beyond sensing (place.ts): every farRate-th tick with that many times the step; on
      // the others its arrival time at the node still counts for whoever gives way to it
      const half = V.far[i]!;
      if (half && (i & rm) !== odd) {
        if (r + 1 >= laneEnd && toEnd < 60 && v >= ETA_MIN_V) this.markEta(l, toEnd / v);
        continue;
      }
      const dt = half ? dt0 * V.farRate : dt0;
      // the turn is chosen 80 m before the junction, and the vehicle moves to its lane if there is room
      if (V.next[i] === -1 && toEnd < 80) V.next[i] = c.win.nextOf(w, V, i, l, c.entry.hour);
      // (never while still leaving the junction: one that just turned in from the other lane is not in
      // the lane order until the next tick, and the room check missed it)
      if (
        toEnd > LANE_CHANGE_MIN_M &&
        V.s[i]! > V.len[i]! + LANE_CHANGE_AFTER_M &&
        V.park[i]! < 0 &&
        v > LANE_CHANGE_MIN_V
      ) {
        if (V.next[i]! >= 0) {
          if (c.L.lanes[l]! > 1) toTurnLane(c, i, l, V.next[i]!, overallTurn(c.entry, w, i, l));
        } else if (((i + w.tick) & 7) === 0 && !isSlowKind(V.kind[i]!))
          V.lane[i] = freeLane(c.net, L, V, c.win, i, l, r + 1 < laneEnd ? o[r + 1]! : -1);
      }
      // standing behind a held vehicle (a crash, a stopped lorry) in its lane: step round it into the
      // next lane where there is room (they used to wait behind it until the scene was cleared, and
      // the queue spilled back over the junctions; the police were stuck in it)
      else if (
        v < LANE_CHANGE_MIN_V &&
        V.stopT[i]! > SIDESTEP_WAIT_S &&
        ((i + w.tick) & 7) === 0 &&
        L.lanes[l]! > 1 &&
        V.hold[i] === Infinity &&
        heldAhead(V, o, r, laneEnd, l)
      )
        sidestep(c, i, l);
      let gap: number;
      let vl: number;
      let why: number;
      let leadToStop = -1;
      let ws: number;
      // a blue-light vehicle's leader is the first one ahead not making way for it (corridor.ts)
      let r1 = r + 1;
      if (V.over[i]) r1 = laneEnd;
      else if (V.blue[i]) while (r1 < laneEnd && aside(V, o[r1]!, w.tick)) r1++;
      // (a rider in the cycle lane beside the cars, and the cars beside the rider: two-wheel.ts)
      else while (r1 < laneEnd && passes(V, i, o[r1]!)) r1++;
      if (r1 < laneEnd) {
        const j = o[r1]!;
        gap = V.s[j]! - V.len[j]! - V.s[i]! - (V.len[j]! > LONG_LEN_M ? LONG_GAP_M : 0) - V.back[j]!;
        vl = V.v[j]!;
        why = WHY_LEADER;
        ws = V.slot[j]!;
      } else {
        leaderControl(c, w, this, i, l, v, toEnd, dt, this.lead);
        if (this.lead.removed) continue;
        gap = this.lead.gap;
        vl = this.lead.vl;
        why = this.lead.why;
        ws = this.lead.ws;
        leadToStop = this.lead.toStop;
        // on its way out of a trap past its stop line: only what stands on its own line (escape.ts)
        if (V.esc[i] && leadToStop <= 0) {
          gap = Infinity;
          vl = 0;
          why = WHY_FREE;
          ws = -1;
        }
      }
      // a tram or bus ahead in the lane, or a person on the carriageway (sensed at the tick start)
      const og = V.obs[i]! - (V.s[i]! - V.obsS[i]!);
      if (og < gap) {
        gap = og;
        vl = V.obsV[i]!;
        why = V.obsWhy[i]!;
        ws = V.obsSlot[i]!;
        if (v < 0.5) V.wait[i] = V.wait[i]! + dt;
      }
      const pk = V.park[i]!;
      if (pk >= 0) {
        // stop with the front at the end of the reserved space; overshot (pushed on): give up
        const stopS = c.parking!.spS[pk]! + V.len[i]! / 2;
        if (V.s[i]! > stopS + 2) {
          c.parking!.release(pk);
          V.park[i] = -1;
        } else if (stopS - V.s[i]! + IDM.s0 < gap) {
          gap = stopS - V.s[i]! + IDM.s0;
          vl = 0;
          why = WHY_PARK;
          ws = -1;
        }
      }
      // held at a scene (scenes.ts): stop at the hold point
      const hg = V.hold[i]! - V.s[i]!;
      if (hg < gap) {
        gap = Math.max(hg, 0);
        vl = 0;
        why = WHY_HOLD;
        ws = -1;
      }
      // short of a closed stretch of its link, or of a car turning round across it (closed.ts);
      // units on a call drive into the closed street to their scene
      const pushed = V.flushT[i] !== 0 && flushed(V, i, w.tick);
      let cs = isUnitKind(V.kind[i]!) ? Infinity : c.closed.stopAt(l, V.s[i]!, this.t, i, pushed);
      // ... and short of the end of its link when the next one is closed from its start (it chooses
      // again there and, with no other way on, turns round: closed.ts)
      const nx = V.next[i]!;
      if (
        cs === Infinity &&
        nx >= 0 &&
        !isUnitKind(V.kind[i]!) &&
        c.closed.closedAtStart(nx) &&
        !(pushed && c.closed.passable(nx)) &&
        !c.closed.caughtIn(l, V.s[i]!) &&
        c.closed.patient.thru[i] !== nx
      ) {
        const at = Math.max(L.length[l]! - NEXT_BACK_M, 0);
        if (V.s[i]! <= at + 0.5) cs = at;
      }
      if (cs - V.s[i]! < gap) {
        gap = Math.max(cs - V.s[i]!, 0);
        vl = 0;
        why = WHY_CLOSED;
        ws = -1;
      }
      V.why[i] = why;
      V.whySlot[i] = ws;
      let v0 = Math.min(L.speed[l]!, TOP_SPEED[V.kind[i]!]!) * V.v0f[i]! * IDM.speed;
      if (V.blue[i]) v0 = Math.min(L.speed[l]! * BLUE_V0F, BLUE_MAX_V) * IDM.speed;
      else if (V.esc[i]) v0 = Math.min(v0, ESCAPE_V);
      // making way for one: slow to a crawl (gently: no harder than about 1.3 m/s²)
      else if (
        V.asideT[i] &&
        aside(V, i, w.tick) &&
        !flushed(V, i, w.tick) &&
        !(c.J.internal(l) || toEnd <= c.J.stopBack[l]! || (V.prev[i]! >= 0 && V.s[i]! - V.len[i]! < 8))
      )
        v0 = Math.min(v0, Math.max(Math.abs(V.shift[i]!) > 1.1 ? ASIDE_SINGLE_V : ASIDE_MULTI_V, v - 1.5));
      const acc = idmAccel(v, v0, gap, vl);
      integrateInto(v, acc, dt, this.dvds);
      V.v[i] = v + this.dvds[0]!;
      V.s[i] = V.s[i]! + this.dvds[1]!;
      V.stopT[i] = V.v[i]! < 0.3 ? V.stopT[i]! + dt : 0;
      // waiting before its stop line (a leader, a light, a person): its movement is not under way, and
      // a reservation held meanwhile kept the crossing flows standing for a car that was not coming
      if (leadToStop > 0.5 && V.v[i]! < 1) c.J.release(l, i);
      if (V.v[i]! > 0.5) V.wait[i] = Math.min(V.wait[i]!, MAX_WAIT_S - 1) * 0.98;
      else if (gap === Infinity) V.wait[i] = V.wait[i]! + dt;
      // still in the junction box (rear within 8 m of its entry): keep the movement reserved
      // (not one creeping in a queue that ends there: the crossing flow lost its whole green to it, light
      // after light, though its own sensing keeps it clear of the body, user 2026-12-22)
      if (V.prev[i]! >= 0 && V.s[i]! - V.len[i]! < 8 && V.v[i]! > TAIL_HOLD_V)
        c.J.hold(V.prev[i]!, l, this.t, i);
      if (V.s[i]! >= len) advance(c, w, this, i);
    }
    const tmp = this.eta;
    this.eta = this.etaNext;
    this.etaNext = tmp;
    const tmpThru = this.etaThru;
    this.etaThru = this.etaThruNext;
    this.etaThruNext = tmpThru;
    const tmpSet = this.etaSet;
    this.etaSet = this.etaNextSet;
    this.etaNextSet = tmpSet;
    const tmpN = this.etaN;
    this.etaN = this.etaNextN;
    this.etaNextN = tmpN;
    this.t += dt0;
  }
}
