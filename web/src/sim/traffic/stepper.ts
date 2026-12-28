// One IDM substep for every vehicle (split out of traffic/index.ts): car-following in the lane, then
// for a lane leader the junction control (control.ts: signals, priority, the junction box, the tail
// of the next link, merges), sensed obstacles and parking; past its link's end a vehicle moves on to
// the next one (advance.ts).
import type { NetworkData } from '../data/network';
import { PRESS_AFTER_S } from '../agents';
import type { SimWorld } from '../world';
import { isSlowKind, isUnitKind } from '../kinds';
import { advance, toTurnLane } from './advance';
import { HELD_GAP_M, leaderControl, MAX_WAIT_S, type Lead } from './control';
import type { EntryCtx } from './entry';
import { IDM, idmAccel, integrateInto } from './idm';
import type { Jams } from './jams';
import type { Junctions } from './junctions';
import type { Links } from './links';
import { freeLane, heldInLane } from './merge';
import { NEXT_BACK_M, type ClosedLinks } from './closed';
import type { Movements } from './movements';
import { overallTurn } from './entry';
import { ESCAPE_V } from './escape';
import { long } from './moves';
import { type ExitRoom, roomBy } from './exit-room';
import type { KerbPark } from './kerb-park';
import type { Parking } from './parking';
import type { TrackCrossings } from './track-crossings';
import type { RightOfWay } from './right-of-way';
import { easeInto } from './roundabouts';
import type { Signals } from './signals';
import {
  WHY_FREE,
  type Vehicles,
  WHY_LEADER,
  WHY_BOX,
  WHY_TRANSIT,
  WHY_PARK,
  WHY_PERSON,
  WHY_HOLD,
  WHY_CLOSED,
  LONG_GAP_M,
  LONG_LEN_M,
} from './vehicles';
import { carLane0, type TrafficWindow } from './window';
import { aside, ASIDE_MULTI_V, ASIDE_SINGLE_V, flushed } from './corridor';
import { passes, TOP_SPEED } from './two-wheel';

/** Braking (m/s²) for one that comes in close ahead in a roundabout, on top of what the speeds ask for. */
const EASY_B = 1.5;
/** The first car before its line is looked for this near the junction (m). */
const FIRST_AT_LINE_M = 40;
/** A blue-light vehicle drives up to this factor over the limit, and at most BLUE_MAX_V (m/s; rules). */
const BLUE_V0F = 1.3;
const BLUE_MAX_V = 22.2;

/** Vehicles change to their turn lane only farther than this from the junction (m). */
const LANE_CHANGE_MIN_M = 15;
/** ... in a roundabout up to this long before its curve out begins (m): its links are short. */
const LANE_CHANGE_RING_M = 4;
/** ... and only once its rear is this far past the link's start (m) … */
const LANE_CHANGE_AFTER_M = 4;
/** ... and only while moving at least this fast (m/s): a lane change needs room to steer across. */
const LANE_CHANGE_MIN_V = 1.5;
/** A vehicle standing this long (s) behind a held one steps round it. */
const SIDESTEP_WAIT_S = 3;
/** Held vehicles this far ahead in the lane (m) are stepped round. */
const SIDESTEP_LOOK_M = 80;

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
    if (!c.win.roomAt(V, l, to, V.s[i]!, len, len + 4) || heldInLane(c.L, V, l, to, V.s[i]!)) continue;
    V.lane[i] = to;
    V.sidestep[i] = 1;
    return;
  }
}

/** A stop at the end of a link `len` m long for one at s on it, unless it is over the line already. */
const endStop = (len: number, s: number): number => (s <= len - 1 ? len - 1.5 : Infinity);

export interface StepCtx {
  net: NetworkData;
  L: Links;
  V: Vehicles;
  sig: Signals;
  J: Junctions;
  row: RightOfWay;
  M: Movements;
  win: TrafficWindow;
  parking: Parking | null;
  kerbs: KerbPark | null;
  closed: ClosedLinks;
  entry: EntryCtx;
  jams: Jams | null;
  tracks: TrackCrossings | null;
  exits: ExitRoom | null;
  counters: { despawnSink: number; courtesy: number };
  remove(w: SimWorld, i: number, fade: boolean): void;
}

export class Stepper {
  /** Agent time (s) since start: drives the signal cycles. */
  t = 0;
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
  }

  /** One IDM substep for every vehicle. */
  step(c: StepCtx, w: SimWorld, dt0: number): void {
    const L = c.L;
    const V = c.V;
    V.sort(L);
    this.substep++;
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
      const laneEnd = V.laneEnd[key]!;
      const v = V.v[i]!;
      const len = L.length[l]!;
      const toEnd = len - V.s[i]!;
      // hidden and beyond sensing (place.ts): every farRate-th tick with that many times the step
      const half = V.far[i]!;
      if (half && (i & rm) !== odd) continue;
      const dt = half ? dt0 * V.farRate : dt0;
      // the turn is chosen 80 m before the junction, and the vehicle moves to its lane if there is room
      if (V.next[i] === -1 && toEnd < 80) V.next[i] = c.win.nextOf(w, V, i, l, c.entry.hour);
      // (never while still leaving the junction: one that just turned in from the other lane is not in
      // the lane order until the next tick, and the room check missed it)
      if (
        toEnd > (L.round[l]! >= 0 ? c.row.moves.turnIn(l) + LANE_CHANGE_RING_M : LANE_CHANGE_MIN_M) &&
        V.s[i]! > V.len[i]! + LANE_CHANGE_AFTER_M &&
        V.park[i]! < 0 &&
        v > LANE_CHANGE_MIN_V
      ) {
        // somebody stands in this lane for long: into the next one while it still rolls (they drove up to it, stood
        // there, and changed only then, one after the other; user 2026-12-28)
        if (L.lanes[l]! > 1 && ((i + w.tick) & 3) === 0 && heldAhead(V, o, r, laneEnd, l)) sidestep(c, i, l);
        else if (V.next[i]! >= 0) {
          if (c.L.lanes[l]! > 1) toTurnLane(c, i, l, V.next[i]!, overallTurn(c.entry, w, i, l));
        } else if (((i + w.tick) & 7) === 0 && !isSlowKind(V.kind[i]!) && L.round[l]! < 0)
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
        // the one ahead is past the line where they wait, still on this link: this one is first at it, and asks for its
        // way like a leader. (It asked only once that one had left the link, by then past the line itself.)
        const line = toEnd < FIRST_AT_LINE_M && c.J.entry(l) ? c.row.lineOf(l, long(V, i)) : 0;
        if (line > 0 && toEnd > line && len - V.s[j]! < line && !V.over[i]) {
          leaderControl(c, w, this, i, l, v, toEnd, dt, this.lead);
          if (this.lead.removed) continue;
          leadToStop = this.lead.toStop;
          if (this.lead.gap < gap) {
            gap = this.lead.gap;
            vl = this.lead.vl;
            why = this.lead.why;
            ws = this.lead.ws;
          }
        }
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
        // stop with the front at the end of the reserved space, or past it to back in (kerb-park.ts); overshot
        // (pushed on): give up
        const stopS = c.kerbs!.stop[i]!;
        V.back[i] = c.kerbs!.room(i);
        if (V.s[i]! > stopS + 2) {
          c.parking!.release(pk);
          V.park[i] = -1;
          V.back[i] = 0;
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
        // (nobody drives onto a film set or into a race: also from a short link they stop at its end)
        else if (c.closed.bare[nx]) cs = endStop(L.length[l]!, V.s[i]!);
      } else if (cs === Infinity && nx >= 0 && L.length[nx]! < NEXT_BACK_M && !isUnitKind(V.kind[i]!)) {
        const n2 = V.next2[i]!;
        if (n2 >= 0 && c.closed.bare[n2] && c.closed.closedAtStart(n2) && !c.closed.caughtIn(l, V.s[i]!))
          cs = endStop(L.length[l]!, V.s[i]!);
      }
      if (cs - V.s[i]! < gap) {
        gap = Math.max(cs - V.s[i]!, 0);
        vl = 0;
        why = WHY_CLOSED;
        ws = -1;
      }
      // short of tram rails that cross the street here
      if (c.tracks && c.tracks.has[l] && !V.blue[i] && !V.over[i]) {
        const T = c.tracks;
        const at = T.stopAt(w, c, i, l, r1 < laneEnd ? o[r1]! : -1, this.t);
        if (at - V.s[i]! < gap) {
          gap = Math.max(at - V.s[i]!, 0);
          vl = 0;
          why = T.tram ? WHY_TRANSIT : WHY_BOX;
          ws = T.by;
        }
      }
      // ... and short of a zebra it would come to stand on
      if (c.exits && c.exits.has[l] && !V.blue[i] && !V.over[i]) {
        const at = c.exits.stopAt(c, i, l, r1 < laneEnd ? o[r1]! : -1);
        if (at - V.s[i]! < gap) {
          gap = Math.max(at - V.s[i]!, 0);
          vl = 0;
          why = WHY_BOX;
          ws = roomBy.slot;
        }
      }
      // ... and before one somebody walks over
      if (c.exits && !V.blue[i] && !V.over[i] && !half) {
        const Z = c.exits.people;
        const d = Z.stopAt(w, c, i, l) - V.s[i]! + IDM.s0;
        if (d < gap) {
          gap = d;
          vl = 0;
          why = WHY_PERSON;
          ws = Z.by;
          if (v < 0.5) V.wait[i] = V.wait[i]! + dt;
          // (waited long: the next people let it through, crossing-wait.ts)
          if (V.wait[i]! > PRESS_AFTER_S) {
            w.agents.press[V.slot[i]!] = w.tick;
            w.agents.pressGen[V.slot[i]!] = 1;
          }
        }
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
      // (slower towards a roundabout: its curve is tight)
      if (nx >= 0 && L.round[nx]! >= 0 && !V.blue[i]) v0 = Math.min(v0, easeInto(L, nx, toEnd));
      let acc = idmAccel(v, v0, gap, vl);
      // (in a roundabout: one that comes in close ahead at much the same speed is let get away, not braked for hard)
      if (acc < -EASY_B && (L.round[l]! >= 0 || (nx >= 0 && L.round[nx]! >= 0)))
        acc = Math.max(acc, -EASY_B - Math.max(v - vl, 0) ** 2 / (2 * Math.max(gap - 1, 0.2)));
      integrateInto(v, acc, dt, this.dvds);
      V.v[i] = v + this.dvds[0]!;
      V.s[i] = V.s[i]! + this.dvds[1]!;
      V.stopT[i] = V.v[i]! < 0.3 ? V.stopT[i]! + dt : 0;
      // waiting before its stop line (a leader, a light, a person): its movement is not under way, and
      // a reservation held meanwhile kept the crossing flows standing for a car that was not coming
      if (leadToStop > 0.5 && V.v[i]! < 1 && gap < HELD_GAP_M && !c.row.reacting(i, this.t))
        c.row.giveBack(c.J.cluster[L.to[l]!]!, i);
      if (V.v[i]! > 0.5) V.wait[i] = Math.min(V.wait[i]!, MAX_WAIT_S - 1) * 0.98;
      else if (gap === Infinity) V.wait[i] = V.wait[i]! + dt;
      if (V.s[i]! >= len) advance(c, w, this, i);
    }
    this.t += dt0;
  }
}
