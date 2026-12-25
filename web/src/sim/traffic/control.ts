// The lane leader's junction control (split out of stepper.ts, 2026-12-18): signals, priority to the
// bigger road or to the right, permissive left turns, the junction box, the tail of the next link and
// merges. One call per lane leader per substep; the result goes into a reused Lead (no allocation).
import { NODE_BOUNDARY } from '../data/network';
import type { SimWorld } from '../world';
import { isTransit } from '../obstacles';
import { boxBlock, overallTurn, roomBeyond, transitAtStart } from './entry';
import { IDM } from './idm';
import { JUNCTION_MAX_WAIT_S, TURN_BACK, TURN_LEFT } from './junctions';
import { arrowOf } from './movements';
import { LOOK_PAST_M, past, pastShort } from './look-past';
import { mainRoad, mergeLeader, targetLane } from './merge';
import { mustYield, yieldRight } from './priority';
import { AMBER, GREEN, RED } from './signals';
import {
  WHY_BOX,
  WHY_FREE,
  WHY_JUNCTION,
  WHY_MERGE,
  WHY_NEXT,
  WHY_RIGHT,
  WHY_SIGNAL,
  WHY_YIELD,
  RULE_RAN,
  LONG_GAP_M,
  LONG_LEN_M,
  RULE_RUNNER,
} from './vehicles';
import { SINK } from './window';
import type { StepCtx } from './stepper';
import { aside, flushed } from './corridor';

const YIELD_ZONE_M = 35;
/** This near the junction (m) a vehicle in a lane without its arrow goes where the lane goes. */
const WRONG_LANE_M = 25;
const LANE_TRIES = 6;
/** A light this far on, past the next link's start, is seen (m). */
const LIGHT_AHEAD_M = 45;
/** A red-light runner goes through a red at most this old (s; estimate). */
const RED_GRACE_S = 2;
/** A vehicle slower than this is not approaching traffic for giving way (m/s). */
export const ETA_MIN_V = 1;
/** Critical gaps by movement (straight, right, left, back), s: the time to the next priority vehicle a driver accepts. */
const CRITICAL_GAP_S = [4.5, 3.5, 5, 5];
/** After waiting this long (s) a driver accepts a shorter gap. */
const IMPATIENT_S = 20;
const GAP_IMPATIENT_S = 3;
/**
 * The gap a permissive left-turner accepts in the oncoming flow (s; HCM base critical headway for a
 * left turn from the major road, 4.1 s). It was the 5 s of a left turn out of a side street: drivers
 * waited for cars still far off (user 2026-12-22: "the turning car waits").
 */
const LEFT_ONCOMING_GAP_S = 4.1;
/** A vehicle held this long (s) short of a dead end turns in there anyway (it fades). */
const DEAD_END_WAIT_S = 3;
/**
 * Courtesy (user 2026-12-21: "if there is a lot of traffic behind the turning vehicle, the oncoming
 * vehicles will let it turn"): a left-turner held by oncoming traffic for COURTESY_ASK_S with at least
 * COURTESY_QUEUE vehicles behind it takes the short gap an impatient driver takes, in about COURTESY_SHARE of the
 * tries (one try per COURTESY_ASK_S; estimates): the oncoming driver then waits for it at the box.
 */
const COURTESY_ASK_S = 6;
const COURTESY_QUEUE = 2;
const COURTESY_SHARE = 0.6;
const COURTESY_GAP_S = GAP_IMPATIENT_S; // (what an impatient driver takes, safe for the oncoming to stop)
/** A left-turner waiting at the line this long (s) clears on the amber. */
const SNEAK_WAIT_S = 5;
export const MAX_WAIT_S = 15;
/** A blue-light vehicle crosses a red light or a give-way line at this speed (m/s; 10 km/h, rules). */
export const BLUE_ENTRY_V = 2.8;
/** ... and holds its movement through the junction from this far out (m), so others wait. */
const BLUE_RESERVE_M = 40;

/** What a lane leader keeps to: the gap (m) and the speed of what it is (vl), why, and whose slot. */
export interface Lead {
  gap: number;
  vl: number;
  why: number;
  ws: number;
  /** Distance to its stop line (m). */
  toStop: number;
  /** It turned into a dead end and was removed. */
  removed: boolean;
}

/** The stepper's state the control reads. */
export interface LeadState {
  readonly t: number;
  readonly top: Uint8Array;
  readonly eta: Float32Array;
  readonly etaThru: Float32Array;
  readonly pt: Float64Array;
  markEta(l: number, eta: number, thru?: boolean): void;
}

/** The junction control for lane leader i on link l (speed v, toEnd to the link's end). */
export function leaderControl(
  c: StepCtx,
  w: SimWorld,
  s: LeadState,
  i: number,
  l: number,
  v: number,
  toEnd: number,
  dt: number,
  out: Lead,
): void {
  const L = c.L;
  const V = c.V;
  const sig = c.sig;
  const o = V.order;
  let gap = Infinity;
  let vl = 0;
  let why = WHY_FREE;
  let ws = -1;
  out.removed = false;
  out.toStop = -1;
  // lane leader: junction control, then the tail of the next link
  // the stop line lies before the junction box (junctions.stopBack); past it, a vehicle goes on
  const toStop = toEnd - c.J.stopBack[l]!;
  out.toStop = toStop;
  // the gap a driver accepts depends on the movement (critical gaps, HCM ch. 20, urban values)
  let tn = overallTurn(c.entry, w, i, l);
  // in a lane whose arrows do not have its way (no room to change in time): it goes where the lane goes
  if (c.M.arrows[l]! && toStop > 0 && toEnd < WRONG_LANE_M && V.lane[i] !== V.asked[i])
    tn = goWithLane(c, w, i, l, tn);
  // what the light shows now. (It used to be asked about the moment the car would arrive, at its speed
  // of the moment: a car standing 4 m before the node set off 4 s before its green, and one before a
  // line far back 17 s before it, user 2026-12-22 "vehicles ignored the traffic light".)
  const st = sig.state(L, l, s.t, tn);
  const crit = V.wait[i]! > IMPATIENT_S ? GAP_IMPATIENT_S : CRITICAL_GAP_S[tn]!;
  let stop = false;
  let sw = WHY_SIGNAL;
  if (sig.on(L, l)) {
    stop = toStop > 0 && st !== GREEN && !(st === AMBER && toStop < (v * v) / (2 * IDM.b) + 1);
    // a red-light runner (violations.ts) goes on amber and through a red under RED_GRACE_S old
    if (stop && V.rule[i]! & RULE_RUNNER && sig.state(L, l, s.t - RED_GRACE_S, tn) !== RED) {
      if (st === RED) V.rule[i] = V.rule[i]! | RULE_RAN;
      stop = false;
    }
  } else if (L.cls[l]! > s.top[l]! && toStop > 0 && toEnd < YIELD_ZONE_M && V.wait[i]! < MAX_WAIT_S) {
    stop = mustYield(L, s.eta, s.top, l, crit);
    sw = WHY_YIELD;
  } else if (L.cls[l]! === s.top[l]! && toStop > 0 && toEnd < YIELD_ZONE_M && V.wait[i]! < MAX_WAIT_S) {
    // roads of the same rank, no signals: priority to the right (Czech road rules, § 22)
    stop = yieldRight(c.net, L, s.eta, l, crit);
    sw = WHY_RIGHT;
  }
  // a left turn gives way to oncoming traffic going straight or right, on a green light too
  // (permissive left turn, § 21): it used to wait only for vehicles already reserving the box
  if (
    !stop &&
    tn === TURN_LEFT &&
    c.J.entry(l) &&
    // (the main road bending left at a junction: the side street opposite gives way to it)
    !(V.next[i]! >= 0 && mainRoad(L, l, V.next[i]!)) &&
    toStop > (v * v) / (2 * IDM.bMax) &&
    toEnd < YIELD_ZONE_M &&
    (sig.on(L, l) || L.cls[l]! <= s.top[l]!) &&
    // one that waited through the green for a gap goes on the amber, as the oncoming flow stops (a
    // starved left-turner held its lane for minutes and the queue behind it spilled back, M6)
    !(sig.on(L, l) && st === AMBER && V.wait[i]! > SNEAK_WAIT_S && toStop < 3)
  ) {
    // courtesy: held this long with a queue behind it, it takes a short gap, and the oncoming driver
    // lets it go (it holds the junction box once it moves in: the oncoming car waits for it there)
    const n = V.next[i]!;
    const kind =
      V.wait[i]! > COURTESY_ASK_S &&
      n >= 0 &&
      followers(c, l, i) >= COURTESY_QUEUE &&
      roomBeyond(c.entry, w, i, n) &&
      courteous(w.agents.id[V.slot[i]!]! + Math.floor(V.wait[i]! / COURTESY_ASK_S));
    // only oncoming traffic that goes on through counts: one turning left passes in front of it, one
    // braking for its own red light or give-way line does not come (etaThru, marked below)
    const lgap = Math.min(crit, LEFT_ONCOMING_GAP_S);
    stop = c.J.oncoming(l, s.etaThru, kind ? COURTESY_GAP_S : lgap);
    sw = WHY_YIELD;
    if (kind && !stop && c.J.oncoming(l, s.etaThru, lgap)) c.counters.courtesy++;
  }
  // only a moving vehicle is traffic others give way to: one standing at the node (itself waiting or
  // giving way) is not, as a driver sees (one standing there kept a side street waiting until the
  // fail-safe sent its cars in anyway), nor one braking for its own red light. (One braking for a
  // give-way line still is: two cars giving way to the right each went on, unseen by the other.)
  if (toEnd < 60 && v >= ETA_MIN_V && !(stop && sw === WHY_SIGNAL && toStop > 0))
    s.markEta(l, toEnd / v, tn !== TURN_LEFT && tn !== TURN_BACK);
  // blue lights (§41): at a red light or a give-way line it slows to BLUE_ENTRY_V and goes on when
  // the junction box is free for its movement (it holds the box from BLUE_RESERVE_M out)
  let blueSlow = false;
  // (so does a car in the way of one that cannot pass it: it clears the street)
  if (stop && (V.blue[i] || flushed(V, i, w.tick)) && V.next[i]! >= 0) {
    const n = V.next[i]!;
    if (c.J.free(l, n, s.t, i, V.stopT, targetLane(c.net, L, c.J, l, n, V.lane[i]!))) {
      stop = false;
      blueSlow = toStop > 0;
    }
  }
  // two vehicles there are getting out of each other's way: nobody else drives in (jams.ts)
  if (!stop && toStop > (v * v) / (2 * IDM.bMax) && toEnd < 30 && c.jams?.shut(L.to[l]!, i, w.tick)) {
    stop = true;
    sw = WHY_JUNCTION;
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
      !c.J.free(l, n, s.t, i, V.stopT, targetLane(c.net, L, c.J, l, n, V.lane[i]!))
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
        out.removed = true;
        return;
      }
      gap = toEnd + 0.5;
      vl = 0;
      why = WHY_NEXT;
      ws = -1;
    } else if (n >= 0) {
      const nk = L.laneBase[n]! + targetLane(c.net, L, c.J, l, n, V.lane[i]!);
      // (a blue-light vehicle passes those making way for it)
      let q = V.laneStart[nk]!;
      if (V.blue[i]) while (q < V.laneStart[nk + 1]! && aside(V, o[q]!, w.tick)) q++;
      if (q < V.laneStart[nk + 1]!) {
        const j = o[q]!;
        gap = toEnd + V.s[j]! - V.len[j]! - (V.len[j]! > LONG_LEN_M ? LONG_GAP_M : 0);
        vl = V.v[j]!;
        why = WHY_NEXT;
        ws = V.slot[j]!;
      } else if (toEnd + L.length[n]! < (v * v) / (2 * IDM.b) + LOOK_PAST_M) {
        const j = pastShort(c, w, i, n, targetLane(c.net, L, c.J, l, n, V.lane[i]!), toEnd, v);
        if (j >= 0) {
          gap = past.gap;
          vl = V.v[j]!;
          why = WHY_NEXT;
          ws = V.slot[j]!;
        }
      }
      // (a unit on a call: what stands on its own line, ways.ts)
      if (V.over[i] && (V.blue[i] || V.esc[i])) {
        gap = V.obs[i]! - (V.s[i]! - V.obsS[i]!);
        vl = gap < Infinity ? V.obsV[i]! : 0;
        ws = gap < Infinity ? V.obsSlot[i]! : -1;
      }
      // a light at the end of a short link ahead: seen from here (a car came onto the link at full speed
      // and could not stop on it any more)
      if (sig.group[n] !== 255 && sig.on(L, n) && !V.blue[i] && !V.over[i]) {
        const far = toEnd + L.length[n]! - c.J.stopBack[n]!;
        if (far < LIGHT_AHEAD_M && far + IDM.s0 < gap && allRed(sig, L, n, s.t)) {
          gap = far;
          vl = 0;
          why = WHY_SIGNAL;
          ws = -1;
        }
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
        (c.J.entry(l) || c.M.gate[l]! >= 0) &&
        // (a unit on a call goes in: it stands there a moment, where it can swing round what is ahead)
        ((!V.blue[i] && vl < 2 && gap - toEnd < V.len[i]! + IDM.s0) ||
          (!V.blue[i] && !roomBeyond(c.entry, w, i, n)) ||
          transitAtStart(
            w,
            c.net,
            L,
            n,
            targetLane(c.net, L, c.J, l, n, V.lane[i]!),
            V.len[i]! + IDM.s0,
            s.pt,
          ))
      ) {
        gap = Math.min(gap, Math.max(toStop, 0));
        vl = 0;
        why = WHY_BOX;
        // what it waits for room behind: a ring of such waits is a gridlock (rings.ts)
        ws = boxBlock.slot;
        // a unit on a call held by trams across the crossing: the next ones wait short of it
        if (V.blue[i] && ws >= 0 && isTransit(w.agents.kind[ws]!)) {
          const node = L.to[l]!;
          w.keepClear.ask(c.net.nodeX[node]!, c.net.nodeZ[node]!, w.tick);
        }
        if (toStop > 0.5) c.J.release(l, i);
        if (v < 0.5) V.wait[i] = Math.min(V.wait[i]! + dt, JUNCTION_MAX_WAIT_S - 1);
      }
      // another lane of this approach turns into the same lane: zip in behind its leader
      if (toEnd < 40 && !V.blue[i]) {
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
      if (
        (toEnd < 20 || inside || (V.blue[i] && toEnd < BLUE_RESERVE_M)) &&
        (inside || !canStop || V.blue[i] || (toStop < 3 && gap - toEnd > V.len[i]! + 1))
      )
        c.J.reserve(l, n, s.t, V.len[i]! + toEnd, v, i, targetLane(c.net, L, c.J, l, n, V.lane[i]!));
    }
  }
  // slowing for the red light or give-way line it crosses: a lead moving at BLUE_ENTRY_V past the line
  if (blueSlow && toStop + 5 < gap) {
    gap = toStop + 5;
    vl = BLUE_ENTRY_V;
    why = WHY_SIGNAL;
    ws = -1;
  }
  out.gap = gap;
  out.vl = vl;
  out.why = why;
  out.ws = ws;
}

/**
 * Lane leader i stands in a lane whose arrows do not have its movement: it chooses among the ways the
 * lane has (a few tries by the turn flows). A vehicle on a route keeps its way. Asked once per lane.
 */
function goWithLane(c: StepCtx, w: SimWorld, i: number, l: number, turn: number): number {
  const V = c.V;
  V.asked[i] = V.lane[i]!;
  if (c.M.allows(l, V.lane[i]!, arrowOf(turn)) || c.win.routed(V, i, l)) return turn;
  const was = [V.next[i]!, V.next2[i]!, V.next3[i]!];
  for (let k = 0; k < LANE_TRIES; k++) {
    V.next[i] = c.win.nextOf(w, V, i, l, c.entry.hour);
    V.next2[i] = V.next3[i] = -1;
    const t = overallTurn(c.entry, w, i, l);
    if (c.M.allows(l, V.lane[i]!, arrowOf(t))) return t;
  }
  V.next[i] = was[0]!;
  V.next2[i] = was[1]!;
  V.next3[i] = was[2]!;
  return turn;
}

/** No movement from link n has green or amber now. */
function allRed(sig: StepCtx['sig'], L: StepCtx['L'], n: number, t: number): boolean {
  for (let turn = 0; turn < 3; turn++)
    if ((turn === 0 || sig.own[n]) && sig.state(L, n, t, turn) !== RED) return false;
  return true;
}

/** Vehicles behind lane leader i in its lane of link l. */
function followers(c: StepCtx, l: number, i: number): number {
  const k = c.L.laneBase[l]! + c.V.lane[i]!;
  return c.V.laneStart[k + 1]! - c.V.laneStart[k]! - 1;
}

/** A stable share of approaches (by the turner's agent id and the link) let a waiting left-turner go. */
function courteous(id: number): boolean {
  return ((Math.imul(id, 0x9e3779b1) >>> 8) % 1000) / 1000 < COURTESY_SHARE;
}
