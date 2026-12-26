// The lane leader's junction control (split out of stepper.ts, 2026-12-18): signals, priority to the
// bigger road or to the right (right-of-way.ts), room beyond the junction, the tail of the next link and
// merges. One call per lane leader per substep; the result goes into a reused Lead (no allocation).
import { NODE_BOUNDARY } from '../data/network';
import type { SimWorld } from '../world';
import { isTransit } from '../obstacles';
import { boxBlock, overallTurn, roomBeyond, transitAtStart } from './entry';
import { IDM } from './idm';
import { arrowOf } from './movements';
import { LOOK_PAST_M, past, pastShort } from './look-past';
import { mergeLeader, targetLane } from './merge';
import { long } from './moves';
import {
  entersRing,
  fill,
  fullBy,
  LONG_WAIT_S,
  onRound,
  roomInRing,
  ZIP_FILL,
  ZIP_SLOW,
} from './roundabouts';
import { AMBER, GREEN, INSIDE, RED } from './signals';
import {
  WHY_BOX,
  WHY_CAR,
  WHY_FREE,
  WHY_FULL,
  WHY_JUNCTION,
  WHY_MERGE,
  WHY_NEXT,
  WHY_SIGNAL,
  WHY_TRANSIT,
  WHY_YIELD,
  WHY_ZIP,
  RULE_RAN,
  LONG_GAP_M,
  LONG_LEN_M,
  RULE_RUNNER,
} from './vehicles';
import { SINK } from './window';
import type { StepCtx } from './stepper';
import { aside, flushed } from './corridor';

/** This near the junction (m) a driver sees where to wait. */
const LINE_M = 90;
/** This near the junction (m) a vehicle in a lane without its arrow goes where the lane goes. */
const WRONG_LANE_M = 25;
/** ... and this long before its curve out of a roundabout begins it has to be in the outer lane (m). */
const OUT_BY_M = 2;
/** Standing this long (s) before a jammed way out, a driver goes round once more. */
const JAMMED_S = 4;
const LANE_TRIES = 6;
/** A light this far on, past the next link's start, is seen (m). */
const LIGHT_AHEAD_M = 45;
/** A red-light runner goes through a red at most this old (s; estimate). */
const RED_GRACE_S = 2;
/** A vehicle held this long (s) short of a dead end turns in there anyway (it fades). */
const DEAD_END_WAIT_S = 3;
/** A driver settles whether to go or wait where braking for the line would take this much (m/s²), and a little before (s, m). */
const SETTLE_B = 1.8;
const SETTLE_S = 0.8;
const SETTLE_M = 4;
/** With somebody this close ahead a car does not ask for its way: it could not use it (m). */
export const HELD_GAP_M = 4;
/** `wait` of a car on the move is not kept above this (s), and one waiting for room counts no further than ROOM_WAIT_S. */
export const MAX_WAIT_S = 15;
const ROOM_WAIT_S = 19;
/** A car this close to its line is at it (m). */
const AT_LINE_M = 4;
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
  readonly pt: Float64Array;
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
  const toStop = toEnd - (toEnd < LINE_M ? c.row.lineOf(l, long(V, i)) : c.J.stopBack[l]!);
  out.toStop = toStop;
  // the gap a driver accepts depends on the movement (critical gaps, HCM ch. 20, urban values)
  // out of a roundabout only from the outer lane (settled before its curve begins; one that stands there: later too): who did not get there goes round once more
  // (so does one whose way out is jammed, where the ring goes on: it would hold up everybody behind it)
  const outBy = L.round[l]! >= 0 ? c.row.moves.turnIn(l) + OUT_BY_M : 0;
  if (L.round[l]! >= 0 && toEnd < outBy && (V.lane[i]! < L.lanes[l]! - 1 || jammed(c, i, l))) {
    const on = onRound(L, l);
    if (on >= 0 && V.next[i] !== on && V.next[i]! >= 0) {
      V.next[i] = on;
      V.next2[i] = V.next3[i] = -1;
    }
  }
  let tn = overallTurn(c.entry, w, i, l);
  // in a lane whose arrows do not have its way (no room to change in time): it goes where the lane goes
  if (c.M.arrows[l]! && toStop > 0 && toEnd < WRONG_LANE_M && V.lane[i] !== V.asked[i])
    tn = goWithLane(c, w, i, l, tn);
  // what the light shows now. (It used to be asked about the moment the car would arrive, at its speed
  // of the moment: a car standing 4 m before the node set off 4 s before its green, and one before a
  // line far back 17 s before it, user 2026-12-22 "vehicles ignored the traffic light".)
  const st = sig.state(l, s.t, tn);
  let stop = false;
  let sw = WHY_SIGNAL;
  if (sig.on(L, l)) {
    stop = toStop > 0 && st !== GREEN && !(st === AMBER && toStop < (v * v) / (2 * IDM.b) + 1);
    // a red-light runner (violations.ts) goes on amber and through a red under RED_GRACE_S old
    if (stop && V.rule[i]! & RULE_RUNNER && sig.state(l, s.t - RED_GRACE_S, tn) !== RED) {
      if (st === RED) V.rule[i] = V.rule[i]! | RULE_RAN;
      stop = false;
    }
  }
  // blue lights (§41): at a red light or a give-way line it slows to BLUE_ENTRY_V and goes on when
  // the junction box is free for its movement (it holds the box from BLUE_RESERVE_M out)
  let blueSlow = false;
  // (so does a car in the way of one that cannot pass it: it clears the street)
  const cl = c.J.cluster[L.to[l]!]!;
  const m = c.J.entry(l) && toStop > 0 && V.next[i]! >= 0 ? c.row.ahead(w, i, l, c.entry.hour) : null;
  const urgent = V.blue[i] !== 0 || flushed(V, i, w.tick);
  if (stop && urgent && V.next[i]! >= 0) {
    if (!m || c.row.has(cl, i) || c.row.free(cl, i, m, s.t)) {
      stop = false;
      blueSlow = toStop > 0;
    }
  }
  // its way through the junction (right-of-way.ts): settled as late as it can still stop gently, and once granted
  // it keeps it. (One that can no longer stop goes, and has its way from there: the others wait.)
  const canStop = toStop > (v * v) / (2 * IDM.bMax) + 0.5;
  const near =
    toStop < (v * v) / (2 * SETTLE_B) + v * SETTLE_S + SETTLE_M || (V.blue[i]! > 0 && toEnd < BLUE_RESERVE_M);
  const ring = m !== null && entersRing(L, l, m.chain[0]!);
  let ask = false;
  let waitsFor = -1;
  if (!stop && m && near && !c.row.has(cl, i)) {
    ask = true;
    const room =
      !ring || roomInRing(L, V, i, m.chain[0]!, targetLane(c.net, L, c.J, l, m.chain[0]!, V.lane[i]!));
    const filled = fill;
    if (!room) {
      sw = WHY_FULL;
      c.row.holder = fullBy;
    } else if (!c.row.free(cl, i, m, s.t)) sw = WHY_JUNCTION;
    else if (sig.on(L, l) || c.row.clear(cl, i, l, m, tn, s.t)) sw = WHY_SIGNAL;
    else if (urgent) {
      sw = WHY_SIGNAL;
      blueSlow = true;
    } else sw = WHY_YIELD;
    // trams and buses on their lines go first
    const bus =
      sw === WHY_SIGNAL && canStop
        ? c.row.transit.before(w, i, m, c.row.moves.along(V, i, m), L.speed[l]!)
        : -1;
    if (bus >= 0) sw = WHY_TRANSIT;
    // somebody has stood at its line for long: it is that one's turn (fair-turn.ts)
    const due = sw === WHY_SIGNAL && canStop && !urgent && !ring ? c.row.turns.before(cl, i, m, s.t) : -1;
    if (due >= 0) {
      sw = WHY_JUNCTION;
      c.row.holder = due;
    } else if ((sw === WHY_YIELD || sw === WHY_JUNCTION) && !ring && v < 0.5 && toStop < AT_LINE_M)
      c.row.turns.ask(cl, i, m, s.t, !c.exits || c.exits.clear(c, i, l, m, cl, true));
    if (sw !== WHY_SIGNAL && canStop) {
      stop = true;
      const h = c.row.holder;
      waitsFor = bus >= 0 ? bus : h >= 0 && V.alive[h] ? V.slot[h]! : -1;
      // at a crawling roundabout with room enough: the next one in it lets this one in
      if (
        ring &&
        bus < 0 &&
        filled < ZIP_FILL &&
        h >= 0 &&
        (V.v[h]! < ZIP_SLOW * L.speed[m.chain[0]!]! || V.wait[i]! > LONG_WAIT_S) &&
        c.row.zip.ask(cl, i, V.wait[i]!, s.t)
      )
        sw = WHY_ZIP;
    }
  }
  // ... in it: it holds back for one that has waited at the entry, and is next again after that one
  if (
    !stop &&
    toStop > (V.why[i] === WHY_ZIP ? 0 : (v * v) / (2 * SETTLE_B) + 0.5) &&
    L.round[l]! >= 0 &&
    V.next[i]! >= 0 &&
    // (not where it would stand on tram rails)
    !(c.tracks?.has[l] && c.tracks.covers(l, V.s[i]! + toStop, V.len[i]!))
  ) {
    const j = L.round[V.next[i]!]! >= 0 ? c.row.zip.letIn(cl, s.t) : -1;
    if (
      j >= 0 &&
      V.alive[j] &&
      V.next[j] === V.next[i] &&
      (v < ZIP_SLOW * L.speed[l]! || V.wait[j]! > LONG_WAIT_S) &&
      // (where they would drive in one lane)
      targetLane(c.net, L, c.J, V.link[j]!, V.next[j]!, V.lane[j]!) ===
        targetLane(c.net, L, c.J, l, V.next[i]!, V.lane[i]!)
    ) {
      stop = true;
      sw = WHY_ZIP;
      waitsFor = V.slot[j]!;
    }
  }
  // two vehicles there are getting out of each other's way: nobody else drives in (jams.ts)
  if (!stop && toStop > (v * v) / (2 * IDM.bMax) && toEnd < 30 && c.jams?.shut(L.to[l]!, i, w.tick)) {
    stop = true;
    sw = WHY_JUNCTION;
    waitsFor = -1;
  }
  if (stop) {
    gap = Math.max(toStop, 0);
    vl = 0;
    why = sw;
    ws = waitsFor;
    if (toStop > 0.5 || why === WHY_ZIP) c.row.giveBack(cl, i);
    if (v < 0.5) V.wait[i] = V.wait[i]! + dt;
  } else {
    const n = V.next[i]!;
    if (n === SINK && toEnd < 60 && !(c.net.nodeFlags[L.to[l]!]! & NODE_BOUNDARY)) {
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
      if (sig.group[n]! < INSIDE && sig.on(L, n) && !V.blue[i] && !V.over[i]) {
        const far = toEnd + L.length[n]! - c.J.stopBack[n]!;
        if (far < LIGHT_AHEAD_M && far + IDM.s0 < gap && allRed(sig, n, s.t)) {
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
      // (on round a roundabout: one follows the other. Were each entry kept clear, the ring would hold so few that
      // they all wait for one another; how many come in is seen to at the entries)
      const onward = L.round[l]! >= 0 && L.round[n]! >= 0;
      if (
        canStop &&
        toEnd < 20 &&
        (c.J.entry(l) || c.M.gate[l]! >= 0) &&
        // (a unit on a call goes in: it stands there a moment, where it can swing round what is ahead)
        ((!V.blue[i] &&
          !(m && c.exits
            ? onward || c.exits.clear(c, i, l, m, cl, !c.row.has(cl, i))
            : (onward || vl >= 2 || gap - toEnd >= V.len[i]! + IDM.s0) && roomBeyond(c.entry, w, i, n))) ||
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
        if (toStop > 0.5) c.row.giveBack(cl, i);
        ask = false;
        if (m && !ring && v < 0.5 && toStop < AT_LINE_M) c.row.turns.ask(cl, i, m, s.t, false);
        if (v < 0.5) V.wait[i] = Math.min(V.wait[i]! + dt, ROOM_WAIT_S);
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
      // one from another approach that goes into the same lane before it
      const f = m && c.row.has(cl, i) && !V.blue[i] ? c.row.leader(cl, i, m) : -1;
      if (f >= 0 && c.row.lead < gap) {
        gap = Math.max(c.row.lead, 0);
        vl = V.v[f]!;
        why = WHY_MERGE;
        ws = V.slot[f]!;
      }
      // it goes: its way is its own from here, so that whoever comes meanwhile waits
      if (ask && m && (!canStop || Math.min(gap, V.obs[i]! - (V.s[i]! - V.obsS[i]!)) > HELD_GAP_M))
        c.row.take(cl, i, m, s.t, V.stopT[i]! > 1 ? c.row.react(i) : 0);
      if (v < 0.3 && c.row.reacting(i, s.t) && toStop > 0 && toStop < gap) {
        gap = toStop;
        vl = 0;
      }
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
function allRed(sig: StepCtx['sig'], n: number, t: number): boolean {
  for (let turn = 0; turn < 3; turn++)
    if ((turn === 0 || sig.own[n]) && sig.state(n, t, turn) !== RED) return false;
  return true;
}

/** Vehicle i, at the end of ring link l, has stood before its jammed way out for a while, and the ring goes on. */
function jammed(c: StepCtx, i: number, l: number): boolean {
  const { L, V } = c;
  const why = V.why[i]!;
  if (V.stopT[i]! < JAMMED_S || (why !== WHY_NEXT && why !== WHY_BOX && why !== WHY_CAR)) return false;
  const on = onRound(L, l);
  return on >= 0 && roomInRing(L, V, i, on, V.lane[i]!, true);
}
