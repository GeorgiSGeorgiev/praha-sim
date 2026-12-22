// Micro-simulated vehicles: structure-of-arrays state, and the per-tick ordering by lane and
// position that gives each vehicle its leader (counting sort by lane, insertion sort by s).
import { PRESS_AFTER_S } from '../agents';
import { INC_COLLISION, INC_PERSON } from '../incidents';
import { isPedKind } from '../kinds';
import { ZONE_OUTSIDE } from '../lod-window';
import type { SimWorld } from '../world';
import { IDM } from './idm';
import type { Links } from './links';
/**
 * Beyond this from the camera (m) vehicles hidden from view do not sense obstacles (a far, unseen car
 * is not worth the lookups). Every car in view senses, however far: unsensed ones far down a long
 * view drove into the rear of trams and trolleybuses in their lane (~30 a minute faded out in view).
 */
const SENSE_NEAR_M = 700;
const SENSE_NEAR2 = SENSE_NEAR_M * SENSE_NEAR_M;
/** A car this close behind one that asks people for room asks too (m), while that ask is this new (ticks). */
const FOLLOW_PRESS_M = 12;
const FOLLOW_PRESS_TICKS = 10;

/** Whether a vehicle at (x, z) senses what is ahead (senseAhead): near the camera or in view. */
export function senses(w: SimWorld, x: number, z: number): boolean {
  const ex = x - w.window.camX;
  const ez = z - w.window.camZ;
  if (ex * ex + ez * ez <= SENSE_NEAR2) return true;
  // beyond the buffer (not dropped yet) is out of view too
  return w.window.zone(x, z) !== ZONE_OUTSIDE && !w.window.hidden(x, z);
}

/** A tram section within this lateral offset (m) and heading cosine of a car is in its lane, going its way. */
const SAME_LANE_M = 1.8;
/** A car within this gap (m) of a body, still moving faster than TOUCH_MPS towards it, has hit it. */
const TOUCH_M = 0.05;
const TOUCH_MPS = 0.5;
/** Collisions recorded by cars (traffic stats). */
export const collisions = { n: 0 };
const SAME_DIR_COS = 0.9;

/** Why a vehicle is held (Vehicles.why): free road, or the nearest limit on its gap. */
export const WHY_FREE = 0;
export const WHY_LEADER = 1;
export const WHY_SIGNAL = 2;
export const WHY_YIELD = 3;
export const WHY_RIGHT = 4;
export const WHY_JUNCTION = 5;
export const WHY_BOX = 6;
export const WHY_MERGE = 7;
export const WHY_PERSON = 8;
export const WHY_TRANSIT = 9;
export const WHY_CAR = 10;
export const WHY_CROSSER = 11;
export const WHY_AHEAD = 12;
export const WHY_PARK = 13;
export const WHY_NEXT = 14;
/** Held at a scene: crashed, pulled over, a police car or tow truck on site (traffic/scenes.ts). */
export const WHY_HOLD = 15;
/** Stopped short of a closed stretch of its link (traffic/closed.ts). */
export const WHY_CLOSED = 16;

/** Vehicles.rule bits: assessed; a speeding driver; one who runs a fresh red; ran one (stepper). */
/**
 * Behind a vehicle longer than LONG_LEN_M (a lorry, a bus, a tram) a car keeps LONG_GAP_M more: a long
 * rigid body on a turn cuts the inside of the curve, so its rear corner lies up to half a metre nearer
 * than the distance along the lane, and cars turning after one nosed into its back (user 2026-12-18).
 */
export const LONG_LEN_M = 7;
export const LONG_GAP_M = 1;
export const RULE_SEEN = 1;
export const RULE_SPEEDER = 2;
export const RULE_RUNNER = 4;
export const RULE_RAN = 8;

export class Vehicles {
  readonly cap: number;
  /** High-water mark of used indices. */
  n = 0;
  live = 0;
  readonly alive: Uint8Array;
  readonly slot: Int32Array;
  readonly kind: Uint8Array;
  readonly link: Int32Array;
  readonly lane: Uint8Array;
  readonly s: Float32Array;
  readonly v: Float32Array;
  readonly len: Float32Array;
  /** Desired speed as a share of the limit (drivers differ). */
  readonly v0f: Float32Array;
  /** Current lateral offset (m right of the centreline); eases to the lane centre. */
  readonly lat: Float32Array;
  /** Its lateral offset on the link it came from (`prev`), where its turn curve starts (path.ts). */
  readonly latIn: Float32Array;
  readonly heading: Float32Array;
  readonly next: Int32Array;
  /** The link after `next` when `next` runs inside a junction (chosen early for the box check), or -1. */
  readonly next2: Int32Array;
  /** The link it came from while it is still in the turn curve after a node (path.ts), else -1. */
  readonly prev: Int32Array;
  /** Clear distance to the obstacle ahead (transit, people) found at the start of the tick, and s then. */
  readonly obs: Float32Array;
  readonly obsS: Float32Array;
  /** Speed of that obstacle along this vehicle's heading (m/s; 0 for people, transit and crossers). */
  readonly obsV: Float32Array;
  /** Agent slot of the car that obstacle is, or -1 (deadlock detection, traffic/deadlock.ts). */
  readonly blk: Int32Array;
  readonly hint: Int32Array;
  /** What limits the vehicle this substep (WHY_*), for the tools' "why is it standing" probe. */
  readonly why: Uint8Array;
  /** What the sensed obstacle is (WHY_PERSON … WHY_CROSSER). */
  readonly obsWhy: Uint8Array;
  /** Agent slot of whatever limits it (WHY_*), or -1 (a light, a junction; tools). */
  readonly whySlot: Int32Array;
  /** Agent slot of the sensed obstacle (any kind), or -1 (tools). */
  readonly obsSlot: Int32Array;
  /** Seconds standing still (below 0.3 m/s), whatever holds it (deadlock rings). */
  readonly stopT: Float32Array;
  /** Seconds waiting (stopped at a junction, or stuck). */
  readonly wait: Float32Array;
  /** Parking space reserved by a car about to park (parking.ts), or -1. */
  readonly park: Int32Array;
  /** Stop with the front at this s on the current link (scenes.ts); Infinity: none. */
  readonly hold: Float32Array;
  /** 1: the window keeps it even outside the buffer or stuck (a lorry with a violation pending). */
  readonly keep: Uint8Array;
  /** 1 while it steps sideways from a standstill into the next lane, round a held vehicle (stepper.ts). */
  readonly sidestep: Uint8Array;
  /** 1: on an emergency call with blue lights (priority driving, corridor.ts). */
  readonly blue: Uint8Array;
  /** 1: a blue-light vehicle passing what stands in its lane (overtake.ts). */
  readonly over: Uint8Array;
  /** Tick it was last told to make way for a blue-light vehicle (corridor.ts), and its sideways offset then (m). */
  readonly asideT: Uint32Array;
  readonly shift: Float32Array;
  /** Driver behaviour bits RULE_* (violations.ts); 0 until assessed. */
  readonly rule: Uint8Array;
  /**
   * Hidden and beyond sensing range when last placed (place.ts): stepped and placed every `farRate`th
   * tick (on the ticks matching its index), with that many times the step. Nobody sees it and it
   * senses nothing.
   */
  readonly far: Uint8Array;
  /** 1, 2 or 4 (a power of two): set per tick so that a far car's step stays ≤ FAR_STEP_MAX_S. */
  farRate = 2;
  /** A vehicle was added since the last sort (it is in no lane order yet; removals leave dead entries). */
  added = false;
  /** Reservations of removed vehicles, for the parking system to release. */
  readonly cancelled: Int32Array;
  cancelledN = 0;
  private readonly free: Int32Array;
  private freeTop = 0;
  // ordering
  order: Int32Array;
  laneStart: Int32Array;
  /** Index of each vehicle in `order`. */
  readonly rank: Int32Array;

  constructor(cap: number, laneKeys: number) {
    this.cap = cap;
    this.alive = new Uint8Array(cap);
    this.slot = new Int32Array(cap).fill(-1);
    this.kind = new Uint8Array(cap);
    this.link = new Int32Array(cap);
    this.lane = new Uint8Array(cap);
    this.s = new Float32Array(cap);
    this.v = new Float32Array(cap);
    this.len = new Float32Array(cap);
    this.obsV = new Float32Array(cap);
    this.blk = new Int32Array(cap).fill(-1);
    this.v0f = new Float32Array(cap);
    this.lat = new Float32Array(cap);
    this.latIn = new Float32Array(cap);
    this.heading = new Float32Array(cap);
    this.next = new Int32Array(cap).fill(-1);
    this.next2 = new Int32Array(cap).fill(-1);
    this.prev = new Int32Array(cap).fill(-1);
    this.obs = new Float32Array(cap).fill(Infinity);
    this.obsS = new Float32Array(cap);
    this.hint = new Int32Array(cap);
    this.why = new Uint8Array(cap);
    this.obsWhy = new Uint8Array(cap);
    this.obsSlot = new Int32Array(cap).fill(-1);
    this.whySlot = new Int32Array(cap).fill(-1);
    this.wait = new Float32Array(cap);
    this.stopT = new Float32Array(cap);
    this.park = new Int32Array(cap).fill(-1);
    this.hold = new Float32Array(cap).fill(Infinity);
    this.keep = new Uint8Array(cap);
    this.sidestep = new Uint8Array(cap);
    this.blue = new Uint8Array(cap);
    this.over = new Uint8Array(cap);
    this.asideT = new Uint32Array(cap);
    this.shift = new Float32Array(cap);
    this.rule = new Uint8Array(cap);
    this.far = new Uint8Array(cap);
    this.cancelled = new Int32Array(cap);
    this.free = new Int32Array(cap);
    this.order = new Int32Array(cap);
    this.rank = new Int32Array(cap);
    this.laneStart = new Int32Array(laneKeys + 1);
  }

  add(): number {
    let i: number;
    if (this.freeTop > 0) i = this.free[--this.freeTop]!;
    else if (this.n < this.cap) i = this.n++;
    else return -1;
    this.alive[i] = 1;
    this.next[i] = -1;
    this.next2[i] = -1;
    this.prev[i] = -1;
    this.obs[i] = Infinity;
    this.blk[i] = -1;
    this.wait[i] = 0;
    this.stopT[i] = 0;
    this.hint[i] = 0;
    this.park[i] = -1;
    this.hold[i] = Infinity;
    this.keep[i] = 0;
    this.sidestep[i] = 0;
    this.blue[i] = 0;
    this.over[i] = 0;
    this.asideT[i] = 0;
    this.shift[i] = 0;
    this.rule[i] = 0;
    this.far[i] = 0;
    this.added = true;
    this.live++;
    return i;
  }

  remove(i: number): void {
    if (!this.alive[i]) return;
    this.alive[i] = 0;
    this.slot[i] = -1;
    if (this.park[i]! >= 0) {
      this.cancelled[this.cancelledN++] = this.park[i]!;
      this.park[i] = -1;
    }
    this.free[this.freeTop++] = i;
    this.live--;
  }

  /** Order all live vehicles by lane key, then by s ascending (back to front). */
  sort(links: Links): void {
    const ls = this.laneStart;
    ls.fill(0);
    for (let i = 0; i < this.n; i++) {
      if (this.alive[i]) ls[links.laneBase[this.link[i]!]! + this.lane[i]! + 1]!++;
    }
    for (let k = 0; k + 1 < ls.length; k++) ls[k + 1]! += ls[k]!;
    // fill using rank as a temporary cursor per lane: reuse `rank` after
    const cursor = this.rank;
    for (let i = 0; i < this.n; i++) {
      if (!this.alive[i]) continue;
      const key = links.laneBase[this.link[i]!]! + this.lane[i]!;
      // place at the end of the lane's filled part: count placed so far is tracked in laneStart shift
      cursor[i] = key;
    }
    const fill = this.fillPos(ls.length);
    fill.set(ls);
    for (let i = 0; i < this.n; i++) {
      if (!this.alive[i]) continue;
      this.order[fill[cursor[i]!]!++] = i;
    }
    // insertion sort by s inside each lane (nearly sorted from the last tick)
    const o = this.order;
    const s = this.s;
    const total = ls[ls.length - 1]!;
    for (let a = 1; a < total; a++) {
      const x = o[a]!;
      const key = links.laneBase[this.link[x]!]! + this.lane[x]!;
      const lo = ls[key]!;
      let b = a - 1;
      while (b >= lo && s[o[b]!]! > s[x]!) {
        o[b + 1] = o[b]!;
        b--;
      }
      o[b + 1] = x;
    }
    for (let a = 0; a < total; a++) this.rank[o[a]!] = a;
    this.added = false;
  }

  private fillBuf = new Int32Array(0);
  private fillPos(n: number): Int32Array {
    if (this.fillBuf.length < n) this.fillBuf = new Int32Array(n);
    return this.fillBuf;
  }
}

/** Cars a vehicle follows by their drawn bodies (sameDir cosine): within ±60° of its heading. */
const CAR_SAME_DIR = 0.5;
/** Range for those (m): the time headway's worth of road ahead, plus this. */
const CAR_RANGE_M = 3;
/** A tram's "you are in my way" (AgentPool.nudge) holds this many ticks. */
const NUDGE_TICKS = 20;
/** Any car body (also one crossing) this close ahead stops a vehicle (m), however long it waits. */
const CAR_BUBBLE_M = 2.5;
/** A nudged car still stops short of a tram or bus body in front of it, seen this far beyond its braking distance (m). */
const NUDGED_STOP_M = 1.2;

/** Per agent slot: the traffic vehicle index in it, or -1 (rebuilt each sensing tick). */
let bySlot = new Int32Array(0);

/**
 * Every other tick (alternating halves): the clear distance to whatever is ahead of each vehicle by
 * its drawn body, from the obstacle hash on its own level: a tram, bus or person in its lane, a tram
 * or bus crossing the lane, and (since 2026-12-04) other cars. The lane-and-link leader (IDM) misses a
 * car on another link, which used to be driven through: two cars from one lane splitting onto two
 * links that only part after some metres, a car merging from a side road, a car crossing the box. A
 * car ahead within ±60° is followed at its speed; any car body right in front (a crosser) stops the
 * vehicle. Nothing is ever driven through (user 2026-12-09: the fail-safes that ignored people after
 * 8 s and crossing cars after 12 s are gone): a person in the way is asked to step aside (nudge), and
 * cars that block each other in a ring are resolved by traffic/deadlock.ts.
 */
export function senseAhead(w: SimWorld, V: Vehicles): void {
  const pos = w.agents.pos;
  if (bySlot.length < w.agents.capacity) bySlot = new Int32Array(w.agents.capacity);
  bySlot.fill(-1);
  for (let j = 0; j < V.n; j++) if (V.alive[j] && V.slot[j]! >= 0) bySlot[V.slot[j]!] = j;
  // half the vehicles each tick: the gap is carried forward by the distance driven (obsS)
  for (let i = w.tick & 1; i < V.n; i += 2) {
    if (!V.alive[i]) continue;
    const slot = V.slot[i]!;
    // far (placed out of sensing range, place.ts) or out of it now
    if (V.far[i] || !senses(w, pos[slot * 4]!, pos[slot * 4 + 2]!)) {
      V.obs[i] = Infinity;
      V.blk[i] = -1;
      continue;
    }
    const h = V.heading[i]!;
    const half = V.len[i]! / 2;
    const fx = pos[slot * 4]! + Math.cos(h) * half;
    const fz = pos[slot * 4 + 2]! + Math.sin(h) * half;
    const range = Math.min(40, 6 + V.v[i]! * 2.5);
    const lvl = w.agents.level[slot]!;
    const nudge = w.agents.nudge[slot]!;
    const nudged = nudge !== 0 && w.tick - nudge <= NUDGE_TICKS;
    // a tram waiting for this car (it nudged it): the car stops waiting for trams and buses across its
    // way and clears theirs; each waiting for the other held both (user 2026-12-09). One ahead in its
    // own lane still stops it (it ignored every tram and drove into the rear of the next one)
    // Oncoming ones too where their body reaches into the car's own width: a tram on a tight curve
    // swings over the next lane, and cars drove into it (Národní třída / Spálená, user 2026-12-09)
    let obs = w.obstacles.ahead(fx, fz, h, range, 0.9, 6, -2, slot, -1, -1, lvl);
    // a tram or bus section beside the car or across its front, not ahead of it (its middle is behind
    // the car's front): the car drives on out of its way rather than wait beside it. A car that had
    // pulled up alongside a turning tram waited for it while the tram waited for it, holding both and
    // the queues behind them for minutes (Národní divadlo, user 2026-12-09).
    {
      let s1 = -1;
      let s2 = -1;
      for (let k = 0; k < 2; k++) {
        const t = w.obstacles.found;
        if (t < 0 || obs === Infinity || isPedKind(w.agents.kind[t]!)) break;
        // ... but never one in its own lane going its way: it drove on into a tram's body (user
        // 2026-12-09, Národní třída)
        const across = (pos[t * 4 + 2]! - fz) * Math.cos(h) - (pos[t * 4]! - fx) * Math.sin(h);
        const sameDir = Math.cos(pos[t * 4 + 3]! - h) > SAME_DIR_COS;
        if (Math.abs(across) < SAME_LANE_M && sameDir) break;
        const behind = (pos[t * 4]! - fx) * Math.cos(h) + (pos[t * 4 + 2]! - fz) * Math.sin(h) <= 0;
        if (!behind && !(nudged && !sameDir)) break;
        if (k === 0) s1 = t;
        else s2 = t;
        obs = w.obstacles.ahead(fx, fz, h, range, 0.9, 6, -2, slot, s1, s2, lvl);
      }
    }
    // a person in the way steps aside (peds/make-room.ts) rather than being driven through
    const f = w.obstacles.found;
    const person = f >= 0 && obs < range && isPedKind(w.agents.kind[f]!);
    if (person) {
      w.agents.nudge[f] = w.tick;
      w.agents.nudgeBy[f] = slot;
      // waited long behind people (a steady stream over a zebra): the next ones let it through
      if (V.wait[i]! > PRESS_AFTER_S) {
        w.agents.press[slot] = w.tick;
        w.agents.pressGen[slot] = 1;
      }
    }
    let why = person ? WHY_PERSON : WHY_AHEAD;
    let oslot = obs < range ? f : -1;
    // a tram crossing the lane: it cannot steer round the car, so the car gives way, unless the tram
    // is waiting for this car (it stands on the track): then the car drives on and clears it
    if (!nudged) {
      const tr = w.obstacles.crossingTransit(fx, fz, h, Math.min(range, 25), 1.0, slot, lvl);
      if (tr < obs) {
        obs = tr;
        why = WHY_TRANSIT;
        oslot = w.obstacles.found;
      }
    }
    let obsV = 0;
    let blk = -1;
    const carRange = Math.min(range, CAR_RANGE_M + V.v[i]! * 1.3);
    let car = w.obstacles.ahead(fx, fz, h, carRange, 0.8, 1, CAR_SAME_DIR, slot, -1, -1, lvl);
    car = skipBehind(w, V, i, car, fx, fz, h, carRange, CAR_SAME_DIR, slot, lvl);
    if (car < obs) {
      blk = w.obstacles.found;
      const j = bySlot[blk]!;
      obs = car;
      obsV = j >= 0 ? V.v[j]! * Math.max(0, Math.cos(V.heading[j]! - h)) : 0;
      why = WHY_CAR;
      oslot = blk;
      // close behind a car that asked people for room: it asks too (once: its own follower does not),
      // so a busy zebra lets two cars through between the people's turns (M6b, choice A)
      const P = w.agents;
      if (car < FOLLOW_PRESS_M && P.pressGen[blk] === 1 && w.tick - P.press[blk]! <= FOLLOW_PRESS_TICKS) {
        P.press[slot] = w.tick;
        P.pressGen[slot] = 2;
      }
    }
    // ... a tram or bus too, unless it waits for this car: a car nosed into the corner of a tram
    // standing across its way, which crossingTransit (its middle and ends) missed (user 2026-12-09)
    let cross = w.obstacles.ahead(fx, fz, h, CAR_BUBBLE_M, 0.8, nudged ? 1 : 3, -2, slot, -1, -1, lvl);
    cross = skipBehind(w, V, i, cross, fx, fz, h, CAR_BUBBLE_M, -2, slot, lvl);
    if (cross < obs) {
      blk = w.obstacles.found;
      obs = cross;
      obsV = 0;
      why = WHY_CROSSER;
      oslot = blk;
    }
    // ... and even a nudged car stops short of a tram or bus body right in front of it: clearing the
    // tram's way through its body was driving into it (a tram standing across a junction, nosed into
    // by car after car). If the tram waits for it in turn, the ring is broken (traffic/deadlock.ts).
    if (nudged) {
      const v = V.v[i]!;
      const reach = Math.min(range, NUDGED_STOP_M + IDM.s0 + (v * v) / (2 * IDM.b));
      const body = w.obstacles.ahead(fx, fz, h, reach, 0.8, 2, -2, slot, -1, -1, lvl);
      if (body < obs) {
        obs = body;
        obsV = 0;
        why = WHY_TRANSIT;
        oslot = w.obstacles.found;
      }
    }
    // driving into a body it touches: a collision (incidents.ts, for the police later)
    if (obs < TOUCH_M && oslot >= 0 && V.v[i]! > TOUCH_MPS) {
      const type = why === WHY_PERSON ? INC_PERSON : INC_COLLISION;
      if (w.incidents.record(w.agents, w.tick, w.time, type, slot, oslot, fx, fz)) collisions.n++;
    }
    // ... and the same margin behind a long body going its way (LONG_GAP_M)
    if (
      oslot >= 0 &&
      why !== WHY_PERSON &&
      2 * w.obstacles.half[oslot]! > LONG_LEN_M &&
      Math.cos(pos[oslot * 4 + 3]! - h) > 0.5
    )
      obs = Math.max(0, obs - LONG_GAP_M);
    V.obsWhy[i] = why;
    V.obsSlot[i] = oslot;
    V.blk[i] = blk;
    V.obs[i] = obs;
    V.obsV[i] = obsV;
    V.obsS[i] = V.s[i]!;
  }
}

/**
 * A car body found ahead that is behind vehicle i in the road network is not waited for, and the next
 * one is looked for instead: one about to turn onto i's link (its turn curve can draw it over the link's
 * start, beside or ahead of i), or one behind i in its own lane. Each waiting for the other was a
 * deadlock (user 2026-12-09). Returns the clear distance to the car body that counts (`found` set).
 */
function skipBehind(
  w: SimWorld,
  V: Vehicles,
  i: number,
  d: number,
  fx: number,
  fz: number,
  h: number,
  range: number,
  sameDir: number,
  slot: number,
  lvl: number,
): number {
  let s1 = -1;
  for (let k = 0; k < 2 && d < Infinity; k++) {
    const f = w.obstacles.found;
    const j = f >= 0 ? bySlot[f]! : -1;
    if (j < 0) return d;
    const toMine = V.next[j] === V.link[i] && V.link[j] !== V.link[i];
    const behind = V.link[j] === V.link[i] && V.lane[j] === V.lane[i] && V.s[j]! < V.s[i]!;
    if (!toMine && !behind) return d;
    if (k === 0) s1 = f;
    d = w.obstacles.ahead(fx, fz, h, range, 0.8, 1, sameDir, slot, s1, f, lvl);
  }
  return d;
}
