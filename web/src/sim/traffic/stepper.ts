// One IDM substep for every vehicle (split out of traffic/index.ts): car-following in the lane, then
// for a lane leader the junction control (signals, priority to the bigger road or to the right,
// permissive left turns, the junction box), the tail of the next link, merges, sensed obstacles and
// parking; past its link's end a vehicle moves on to the next one (advance).
import type { NetworkData } from '../data/network';
import { NODE_BOUNDARY } from '../data/network';
import type { SimWorld } from '../world';
import { boxBlock, overallTurn, roomBeyond, transitAtStart, type EntryCtx } from './entry';
import { IDM, idmAccel, integrateInto } from './idm';
import { JUNCTION_MAX_WAIT_S, type Junctions, TURN_LEFT } from './junctions';
import { LANE_W, type Links } from './links';
import { freeLane, mergeLeader, targetLane, turnLane } from './merge';
import type { Parking } from './parking';
import { mustYield, yieldRight } from './priority';
import { AMBER, GREEN, RED, type Signals } from './signals';
import {
  type Vehicles,
  WHY_BOX,
  WHY_FREE,
  WHY_JUNCTION,
  WHY_LEADER,
  WHY_MERGE,
  WHY_NEXT,
  WHY_PARK,
  WHY_HOLD,
  WHY_RIGHT,
  WHY_SIGNAL,
  WHY_YIELD,
  RULE_RAN,
  LONG_GAP_M,
  LONG_LEN_M,
  RULE_RUNNER,
} from './vehicles';
import { SINK, type TrafficWindow } from './window';

const YIELD_ZONE_M = 35;
/** A red-light runner goes through a red at most this old (s; estimate). */
const RED_GRACE_S = 2;
/** A vehicle slower than this is not approaching traffic for giving way (m/s). */
const ETA_MIN_V = 1;
/** Critical gaps by movement (straight, right, left, back), s: the time to the next priority vehicle a driver accepts. */
const CRITICAL_GAP_S = [4.5, 3.5, 5, 5];
/** After waiting this long (s) a driver accepts a shorter gap. */
const IMPATIENT_S = 20;
const GAP_IMPATIENT_S = 3;
/** A vehicle held this long (s) short of a dead end turns in there anyway (it fades). */
const DEAD_END_WAIT_S = 3;
const MAX_WAIT_S = 15;
/** Vehicles change to their turn lane only farther than this from the junction (m). */
const LANE_CHANGE_MIN_M = 15;
/** ... and only once its rear is this far past the link's start (m) … */
const LANE_CHANGE_AFTER_M = 4;
/** ... and only while moving at least this fast (m/s): a lane change needs room to steer across. */
const LANE_CHANGE_MIN_V = 1.5;

export interface StepCtx {
  net: NetworkData;
  L: Links;
  V: Vehicles;
  sig: Signals;
  J: Junctions;
  win: TrafficWindow;
  parking: Parking | null;
  entry: EntryCtx;
  counters: { despawnSink: number };
  remove(w: SimWorld, i: number, fade: boolean): void;
}

export class Stepper {
  /** Agent time (s) since start: drives the signal cycles. */
  t = 0;
  /** Per link: lowest class id among the in-links of its end node (1 = biggest road). */
  private readonly top: Uint8Array;
  /** Per link: seconds until its lane leader reaches the end (last tick), for yielding. */
  private eta: Float32Array;
  private etaNext: Float32Array;
  /** Links written in eta / etaNext (only lane leaders near the end write), for a cheap reset. */
  private etaSet: Int32Array;
  private etaNextSet: Int32Array;
  private etaN = 0;
  private etaNextN = 0;
  /** Per lane key: the substep in which a vehicle last entered it. */
  private readonly entered: Int32Array;
  /**
   * ... and that vehicle: the lane order is sorted once a tick, so one that entered in an earlier
   * substep is not yet the lane's tail, and a car from the other lane drove in ahead of it, through it.
   */
  private readonly enteredBy: Int32Array;
  private substep = 0;
  private readonly pt = new Float64Array(5);
  private readonly dvds = new Float64Array(2);

  constructor(net: NetworkData, links: Links) {
    this.entered = new Int32Array(links.laneKeys).fill(-1);
    this.enteredBy = new Int32Array(links.laneKeys).fill(-1);
    this.eta = new Float32Array(links.n).fill(Infinity);
    this.etaNext = new Float32Array(links.n).fill(Infinity);
    this.etaSet = new Int32Array(links.n);
    this.etaNextSet = new Int32Array(links.n);
    const top = new Uint8Array(net.nodeX.length).fill(255);
    for (let l = 0; l < links.n; l++)
      if (links.valid[l]) top[links.to[l]!] = Math.min(top[links.to[l]!]!, links.cls[l]!);
    this.top = new Uint8Array(links.n);
    for (let l = 0; l < links.n; l++) this.top[l] = top[links.to[l]!]!;
  }

  /** One IDM substep for every vehicle. */
  step(c: StepCtx, w: SimWorld, dt0: number): void {
    const L = c.L;
    const V = c.V;
    const sig = c.sig;
    V.sort(L);
    this.substep++;
    for (let k = 0; k < this.etaNextN; k++) this.etaNext[this.etaNextSet[k]!] = Infinity;
    this.etaNextN = 0;
    const o = V.order;
    const total = V.live; // removals during the loop must not shorten it
    const rm = V.farRate - 1;
    const odd = w.tick & rm;
    for (let r = 0; r < total; r++) {
      const i = o[r]!;
      if (!V.alive[i]) continue;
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
        if (r + 1 >= laneEnd && toEnd < 60 && v >= ETA_MIN_V) {
          if (this.etaNext[l] === Infinity) this.etaNextSet[this.etaNextN++] = l;
          this.etaNext[l] = Math.min(this.etaNext[l]!, toEnd / v);
        }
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
        if (V.next[i]! >= 0) this.toTurnLane(c, i, l, V.next[i]!);
        else if (((i + w.tick) & 7) === 0)
          V.lane[i] = freeLane(c.net, L, V, c.win, i, l, r + 1 < laneEnd ? o[r + 1]! : -1);
      }
      let gap = Infinity;
      let vl = 0;
      let why = WHY_FREE;
      let leadToStop = -1;
      let ws = -1;
      if (r + 1 < laneEnd) {
        const j = o[r + 1]!;
        gap = V.s[j]! - V.len[j]! - V.s[i]! - (V.len[j]! > LONG_LEN_M ? LONG_GAP_M : 0);
        vl = V.v[j]!;
        why = WHY_LEADER;
        ws = V.slot[j]!;
      } else {
        // lane leader: junction control, then the tail of the next link
        // only a moving vehicle is traffic others give way to: one standing at the node (itself waiting
        // or giving way) is not, as a driver sees (one standing there kept a side street waiting until
        // the fail-safe sent its cars in anyway)
        if (toEnd < 60 && v >= ETA_MIN_V) {
          if (this.etaNext[l] === Infinity) this.etaNextSet[this.etaNextN++] = l;
          this.etaNext[l] = Math.min(this.etaNext[l]!, toEnd / v);
        }
        const st = sig.state(L, l, this.t + toEnd / Math.max(v, 1));
        // the stop line lies before the junction box (junctions.stopBack); past it, a vehicle goes on
        const toStop = toEnd - c.J.stopBack[l]!;
        leadToStop = toStop;
        // the gap a driver accepts depends on the movement (critical gaps, HCM ch. 20, urban values)
        const tn = overallTurn(c.entry, w, i, l);
        const crit = V.wait[i]! > IMPATIENT_S ? GAP_IMPATIENT_S : CRITICAL_GAP_S[tn]!;
        let stop = false;
        let sw = WHY_SIGNAL;
        if (sig.group[l] !== 255) {
          stop = toStop > 0 && st !== GREEN && !(st === AMBER && toStop < (v * v) / (2 * IDM.b) + 1);
          // a red-light runner (violations.ts) goes on amber and through a red under RED_GRACE_S old
          if (
            stop &&
            V.rule[i]! & RULE_RUNNER &&
            sig.state(L, l, this.t + toEnd / Math.max(v, 1) - RED_GRACE_S) !== RED
          ) {
            if (st === RED) V.rule[i] = V.rule[i]! | RULE_RAN;
            stop = false;
          }
        } else if (
          L.cls[l]! > this.top[l]! &&
          toStop > 0 &&
          toEnd < YIELD_ZONE_M &&
          V.wait[i]! < MAX_WAIT_S
        ) {
          stop = mustYield(L, this.eta, this.top, l, crit);
          sw = WHY_YIELD;
        } else if (
          L.cls[l]! === this.top[l]! &&
          toStop > 0 &&
          toEnd < YIELD_ZONE_M &&
          V.wait[i]! < MAX_WAIT_S
        ) {
          // roads of the same rank, no signals: priority to the right (Czech road rules, § 22)
          stop = yieldRight(c.net, L, this.eta, l, crit);
          sw = WHY_RIGHT;
        }
        // a left turn gives way to oncoming traffic going straight or right, on a green light too
        // (permissive left turn, § 21): it used to wait only for vehicles already reserving the box
        if (
          !stop &&
          tn === TURN_LEFT &&
          c.J.entry(l) &&
          toStop > (v * v) / (2 * IDM.bMax) &&
          toEnd < YIELD_ZONE_M &&
          (sig.group[l] !== 255 || L.cls[l]! <= this.top[l]!)
        ) {
          stop = c.J.oncoming(l, this.eta, crit);
          sw = WHY_YIELD;
        }
        if (stop) {
          gap = Math.max(toStop, 0);
          vl = 0;
          why = sw;
          ws = -1;
          if (toStop > 0.5) c.J.release(l, i);
          if (v < 0.5) V.wait[i] = V.wait[i]! + dt;
        } else {
          const n = V.next[i]!;
          const canStop = toStop > (v * v) / (2 * IDM.bMax) + 0.5;
          if (
            n >= 0 &&
            toEnd < 20 &&
            V.wait[i]! < JUNCTION_MAX_WAIT_S &&
            canStop &&
            !c.J.free(l, n, this.t, i, V.stopT, targetLane(c.net, L, c.J, l, n, V.lane[i]!))
          ) {
            // a conflicting movement holds the junction: wait at the stop line
            gap = Math.max(toStop, 0);
            vl = 0;
            why = WHY_JUNCTION;
            const hv = c.J.holder;
            ws = hv >= 0 && V.alive[hv] ? V.slot[hv]! : -1;
            if (toStop > 0.5) c.J.release(l, i);
            if (v < 0.5) V.wait[i] = V.wait[i]! + dt;
          } else if (n === SINK && toEnd < 60 && !(c.net.nodeFlags[L.to[l]!]! & NODE_BOUNDARY)) {
            // a dead end in the network (a gateway, a pedestrian zone's edge): drive up to its end and
            // stop there, then fade as it turns in; it used to drive in at full speed and vanish
            if ((toEnd < IDM.s0 + 1.5 || V.stopT[i]! > DEAD_END_WAIT_S) && v < 0.5) {
              c.counters.despawnSink++;
              c.remove(w, i, true);
              continue;
            }
            gap = toEnd + 0.5;
            vl = 0;
            why = WHY_NEXT;
            ws = -1;
          } else if (n >= 0) {
            const nk = L.laneBase[n]! + targetLane(c.net, L, c.J, l, n, V.lane[i]!);
            if (V.laneStart[nk + 1]! > V.laneStart[nk]!) {
              const j = o[V.laneStart[nk]!]!;
              gap = toEnd + V.s[j]! - V.len[j]! - (V.len[j]! > LONG_LEN_M ? LONG_GAP_M : 0);
              vl = V.v[j]!;
              why = WHY_NEXT;
              ws = V.slot[j]!;
            }
            // don't block the box: at a junction, wait at the stop line until the next link has room
            // for the whole vehicle (it used to enter with a metre of room and stand across the
            // junction, its rear in the way of the other approaches). No time-out: entering without
            // room gains nothing (advance() holds it at the link's end, inside the box), and the wait
            // is capped below the junction fail-safe, so a vehicle that waited for room does not then
            // drive through a conflicting movement
            boxBlock.slot = ws;
            if (
              canStop &&
              toEnd < 20 &&
              c.J.entry(l) &&
              ((vl < 2 && gap - toEnd < V.len[i]! + IDM.s0) ||
                !roomBeyond(c.entry, w, i, n) ||
                transitAtStart(
                  w,
                  c.net,
                  L,
                  n,
                  targetLane(c.net, L, c.J, l, n, V.lane[i]!),
                  V.len[i]! + IDM.s0,
                  this.pt,
                ))
            ) {
              gap = Math.min(gap, Math.max(toStop, 0));
              vl = 0;
              why = WHY_BOX;
              // what it waits for room behind: a ring of such waits is a gridlock (deadlock.ts)
              ws = boxBlock.slot;
              if (toStop > 0.5) c.J.release(l, i);
              if (v < 0.5) V.wait[i] = Math.min(V.wait[i]! + dt, JUNCTION_MAX_WAIT_S - 1);
            }
            // another lane of this approach turns into the same lane: zip in behind its leader
            if (toEnd < 40) {
              const j = mergeLeader(c.net, L, c.J, V, l, i, n);
              if (j >= 0 && V.s[j]! - V.len[j]! - V.s[i]! < gap) {
                gap = V.s[j]! - V.len[j]! - V.s[i]!;
                vl = V.v[j]!;
                why = WHY_MERGE;
                ws = V.slot[j]!;
              }
            }
            // committed (it can no longer stop, or it leaves the stop line with room beyond the
            // junction): hold the movement from here, so a conflicting vehicle arriving meanwhile
            // waits (it used to be reserved only at the node, and two vehicles that both found the
            // junction free entered it together)
            // a vehicle on a short link inside the junction cluster is crossing it: its onward movement
            // is held all the way (it used to be reserved only on leaving, and crossing flows met it)
            const inside = c.J.internal(l);
            if ((toEnd < 20 || inside) && (inside || !canStop || (toStop < 3 && gap - toEnd > V.len[i]! + 1)))
              c.J.reserve(l, n, this.t, V.len[i]! + toEnd, v, i, targetLane(c.net, L, c.J, l, n, V.lane[i]!));
          }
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
      V.why[i] = why;
      V.whySlot[i] = ws;
      const v0 = L.speed[l]! * V.v0f[i]!;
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
      if (V.prev[i]! >= 0 && V.s[i]! - V.len[i]! < 8) c.J.hold(V.prev[i]!, l, this.t, i);
      if (V.s[i]! >= len) this.advance(c, w, i);
    }
    const tmp = this.eta;
    this.eta = this.etaNext;
    this.etaNext = tmp;
    const tmpSet = this.etaSet;
    this.etaSet = this.etaNextSet;
    this.etaNextSet = tmpSet;
    const tmpN = this.etaN;
    this.etaN = this.etaNextN;
    this.etaNextN = tmpN;
    this.t += dt0;
  }

  /** Vehicle i on link l moves to the lane of its turn onto n, if that lane has room beside it. */
  private toTurnLane(c: StepCtx, i: number, l: number, n: number): void {
    const V = c.V;
    const want = turnLane(c.net, c.L, c.J, l, n, V.lane[i]!);
    if (want === V.lane[i]) return;
    // one lane at a time, towards the wanted one
    const step = want > V.lane[i]! ? V.lane[i]! + 1 : V.lane[i]! - 1;
    if (c.win.roomAt(V, l, step, V.s[i]!, V.len[i]!, V.len[i]! + 2)) V.lane[i] = step;
  }

  /** Past the end of its link: onto the chosen next link, or out at a sink. */
  private advance(c: StepCtx, w: SimWorld, i: number): void {
    const L = c.L;
    const V = c.V;
    const net = c.net;
    const l = V.link[i]!;
    let n = V.next[i]!;
    if (n === -1) n = c.win.nextOf(w, V, i, l, c.entry.hour);
    if (n < 0) {
      // natural sink: the network edge, or a dead-end service road (garage, courtyard)
      // any other dead end (a street turning into a pedestrian zone, a courtyard gate): the car turns
      // in there and fades; it used to stand at the end for minutes with a queue behind it (user
      // 2026-12-09: vehicles stopped at random places and waited for a long time)
      c.counters.despawnSink++;
      c.remove(w, i, true);
      return;
    }
    // merging into the same lane from two links (or two lanes into one): only one per substep, and
    // only with room behind the lane's last vehicle; otherwise wait at the stop line
    const lane = targetLane(net, L, c.J, l, n, V.lane[i]!);
    const nk = L.laneBase[n]! + lane;
    const tail = V.laneStart[nk + 1]! > V.laneStart[nk]! ? V.order[V.laneStart[nk]!]! : -1;
    const over = V.s[i]! - L.length[l]!;
    const last = this.enteredBy[nk]!;
    const blocked =
      this.entered[nk] === this.substep ||
      (tail >= 0 && V.alive[tail] && V.link[tail] === n && V.s[tail]! - V.len[tail]! - over < IDM.s0 * 0.5) ||
      (last >= 0 &&
        last !== i &&
        V.alive[last] &&
        V.link[last] === n &&
        V.lane[last] === lane &&
        V.s[last]! - V.len[last]! - over < IDM.s0 * 0.5);
    if (blocked) {
      V.s[i] = L.length[l]!;
      V.v[i] = 0;
      return;
    }
    this.entered[nk] = this.substep;
    this.enteredBy[nk] = i;
    c.J.reserve(l, n, this.t, V.len[i]!, V.v[i]!, i, lane);
    V.prev[i] = l;
    V.obs[i] = Infinity;
    V.s[i] = over;
    V.link[i] = n;
    V.lane[i] = lane;
    // the turn curve (path.ts) ends on the new lane: a car from a one-way street, whose lanes are
    // centred on its line, used to keep its offset and drive on the oncoming side of the two-way
    // street after it until it had eased across (user 2026-12-17: they met the oncoming cars there)
    V.latIn[i] = V.lat[i]!;
    V.lat[i] = L.offset0[n]! + lane * LANE_W;
    V.next[i] = V.next2[i]!;
    V.next2[i] = -1;
    V.hint[i] = 0;
    V.wait[i] = 0;
    const P = c.parking;
    if (P && lane === L.lanes[n]! - 1)
      V.park[i] = P.choose(w, V.kind[i]!, n, over, c.entry.hour, c.win.mix.stopFactor);
  }
}
