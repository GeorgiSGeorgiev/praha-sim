// Micro-simulated vehicles: structure-of-arrays state, and the per-tick ordering by lane and
// position that gives each vehicle its leader (counting sort by lane, insertion sort by s).
import { MEMORY } from './loops';
import type { Links } from './links';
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
/** No room in the roundabout ahead (roundabouts.ts). */
export const WHY_FULL = 18;
/** The zip rule of a jammed roundabout: it lets one in, or it is about to be let in (roundabouts.ts). */
export const WHY_ZIP = 19;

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
/** Driven by somebody who has been drinking (at night). */
export const RULE_DRUNK = 16;

export class Vehicles {
  readonly cap: number;
  /** High-water mark of used indices. */
  n = 0;
  live = 0;
  readonly alive: Uint8Array;
  readonly slot: Int32Array;
  readonly kind: Uint8Array;
  readonly link: Int32Array;
  /** Where it came into the scene (x, z), for its card (profile.ts). */
  readonly born: Float32Array;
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
  /** The offset it takes on `next` (a unit on a call, ways.ts), NaN: its lane there. */
  readonly latNext: Float32Array;
  readonly heading: Float32Array;
  readonly next: Int32Array;
  /** The link after `next` when `next` runs inside a junction (chosen early for the box check), or -1. */
  readonly next2: Int32Array;
  /** ... and the one after that (through a junction of several nodes), -1 while not chosen. */
  readonly next3: Int32Array;
  /** The lane whose arrows it last checked on this link (control.ts), 255 none. */
  readonly asked: Uint8Array;
  /** On a link inside a junction or behind its stop line: the link it came into it by, else -1. */
  readonly ent: Int32Array;
  /** The link it came from while it is still in the turn curve after a node (path.ts), else -1. */
  readonly prev: Int32Array;
  /** Clear distance to the obstacle ahead (transit, people) found at the start of the tick, and s then. */
  readonly obs: Float32Array;
  readonly obsS: Float32Array;
  /** Speed of that obstacle along this vehicle's heading (m/s; 0 for people, transit and crossers). */
  readonly obsV: Float32Array;
  /** Agent slot of the car that obstacle is, or -1 (deadlock detection, traffic/jams.ts). */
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
  /** Where across the street it stands at a scene (stands.ts), NaN: in its lane. */
  readonly standLat: Float32Array;
  /** The last streets driven (edges, a ring of MEMORY per vehicle), where the next goes, and the angle turned (loops.ts). */
  readonly been: Int32Array;
  readonly beenAt: Uint8Array;
  readonly turned: Float32Array;
  /** In a crash (impact.ts): 1 on its way into it, 2 hit in front, 3 hit at the back, 4 a tow truck backing up to it; 0 not. */
  readonly crash: Uint8Array;
  /** 1: the window keeps it even outside the buffer or stuck (a lorry with a violation pending). */
  readonly keep: Uint8Array;
  /** 1 while it steps sideways from a standstill into the next lane, round a held vehicle (stepper.ts). */
  readonly sidestep: Uint8Array;
  /** 1: on an emergency call with blue lights (priority driving, corridor.ts). */
  readonly blue: Uint8Array;
  /** 1: a blue-light vehicle passing what stands in its lane (overtake.ts). */
  readonly over: Uint8Array;
  /** 1: an ordinary car on its way out of a trap, on a line of its own (escape.ts). */
  readonly esc: Uint8Array;
  /** Driven by a plan while a jam is cleared (jams.ts): 1 on its way, 2 standing until the other is past; 0 not. */
  readonly man: Uint8Array;
  /** Metres it still backs up (those driving up behind it stop short of that). */
  readonly back: Float32Array;
  /** Bodies near it where paths meet, as last sensed (swept-sense.ts). */
  readonly close: Uint8Array;
  /** Tick it was last told to make way for a blue-light vehicle (corridor.ts), and its sideways offset then (m). */
  readonly asideT: Uint32Array;
  readonly shift: Float32Array;
  /** Tick it was last told to drive on out of a unit's way, at a red light too (corridor.ts). */
  readonly flushT: Uint32Array;
  /** Driver behaviour bits RULE_* (violations.ts); 0 until assessed. */
  readonly rule: Uint8Array;
  /**
   * Hidden and beyond sensing range when last placed (place.ts): stepped and placed every `farRate`th
   * tick (on the ticks matching its index), with that many times the step. Nobody sees it and it
   * senses nothing.
   */
  readonly far: Uint8Array;
  /** Where along its link it was drawn standing, with nothing left to ease (place.ts); NaN: it is under way. */
  readonly rest: Float32Array;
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
  /** Per lane key: where its vehicles begin and end in `order`; the lanes of a link lie one after the other. */
  laneStart: Int32Array;
  laneEnd: Int32Array;
  /** The links with a vehicle on them at the last sort, and per link whether it is one. */
  private readonly usedLinks: Int32Array;
  private usedN = 0;
  private used = new Uint8Array(0);
  /** Index of each vehicle in `order`. */
  readonly rank: Int32Array;

  constructor(cap: number, laneKeys: number) {
    this.cap = cap;
    this.alive = new Uint8Array(cap);
    this.slot = new Int32Array(cap).fill(-1);
    this.kind = new Uint8Array(cap);
    this.born = new Float32Array(2 * cap);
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
    this.latNext = new Float32Array(cap).fill(NaN);
    this.heading = new Float32Array(cap);
    this.next = new Int32Array(cap).fill(-1);
    this.next2 = new Int32Array(cap).fill(-1);
    this.next3 = new Int32Array(cap).fill(-1);
    this.ent = new Int32Array(cap).fill(-1);
    this.asked = new Uint8Array(cap).fill(255);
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
    this.standLat = new Float32Array(cap).fill(NaN);
    this.been = new Int32Array(cap * MEMORY).fill(-1);
    this.beenAt = new Uint8Array(cap);
    this.turned = new Float32Array(cap);
    this.keep = new Uint8Array(cap);
    this.sidestep = new Uint8Array(cap);
    this.blue = new Uint8Array(cap);
    this.over = new Uint8Array(cap);
    this.esc = new Uint8Array(cap);
    this.crash = new Uint8Array(cap);
    this.man = new Uint8Array(cap);
    this.back = new Float32Array(cap);
    this.close = new Uint8Array(cap);
    this.asideT = new Uint32Array(cap);
    this.shift = new Float32Array(cap);
    this.flushT = new Uint32Array(cap);
    this.rule = new Uint8Array(cap);
    this.far = new Uint8Array(cap);
    this.rest = new Float32Array(cap).fill(NaN);
    this.cancelled = new Int32Array(cap);
    this.free = new Int32Array(cap);
    this.order = new Int32Array(cap);
    this.rank = new Int32Array(cap);
    this.laneStart = new Int32Array(laneKeys);
    this.laneEnd = new Int32Array(laneKeys);
    this.usedLinks = new Int32Array(cap);
  }

  add(): number {
    let i: number;
    if (this.freeTop > 0) i = this.free[--this.freeTop]!;
    else if (this.n < this.cap) i = this.n++;
    else return -1;
    this.alive[i] = 1;
    this.next[i] = -1;
    this.next2[i] = -1;
    this.next3[i] = -1;
    this.ent[i] = -1;
    this.asked[i] = 255;
    this.prev[i] = -1;
    this.obs[i] = Infinity;
    this.blk[i] = -1;
    this.wait[i] = 0;
    this.stopT[i] = 0;
    this.hint[i] = 0;
    this.park[i] = -1;
    this.latNext[i] = NaN;
    this.hold[i] = Infinity;
    this.standLat[i] = NaN;
    this.been.fill(-1, i * MEMORY, (i + 1) * MEMORY);
    this.turned[i] = 0;
    this.crash[i] = 0;
    this.man[i] = 0;
    this.back[i] = 0;
    this.close[i] = 0;
    this.keep[i] = 0;
    this.sidestep[i] = 0;
    this.blue[i] = 0;
    this.over[i] = 0;
    this.esc[i] = 0;
    this.asideT[i] = 0;
    this.shift[i] = 0;
    this.flushT[i] = 0;
    this.rule[i] = 0;
    this.far[i] = 0;
    this.rest[i] = NaN;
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
    // (only the lanes in use are touched: the city has a hundred times as many)
    const ls = this.laneStart;
    const le = this.laneEnd;
    const { usedLinks } = this;
    if (this.used.length < links.n) this.used = new Uint8Array(links.n);
    const used = this.used;
    for (let k = 0; k < this.usedN; k++) {
      const l = usedLinks[k]!;
      used[l] = 0;
      for (let q = links.laneBase[l]!, end = q + links.lanes[l]!; q < end; q++) ls[q] = le[q] = 0;
    }
    this.usedN = 0;
    // `rank` holds each vehicle's lane key until the order is known, laneEnd how many each lane has
    const cursor = this.rank;
    for (let i = 0; i < this.n; i++) {
      if (!this.alive[i]) continue;
      const l = this.link[i]!;
      const key = links.laneBase[l]! + Math.min(this.lane[i]!, links.lanes[l]! - 1);
      cursor[i] = key;
      le[key] = le[key]! + 1;
      if (used[l]) continue;
      used[l] = 1;
      usedLinks[this.usedN++] = l;
    }
    let total = 0;
    for (let k = 0; k < this.usedN; k++) {
      const l = usedLinks[k]!;
      for (let q = links.laneBase[l]!, end = q + links.lanes[l]!; q < end; q++) {
        const n = le[q]!;
        ls[q] = le[q] = total;
        total += n;
      }
    }
    for (let i = 0; i < this.n; i++) {
      if (!this.alive[i]) continue;
      const key = cursor[i]!;
      this.order[le[key]!] = i;
      le[key] = le[key]! + 1;
    }
    // insertion sort by s inside each lane (nearly sorted from the last tick)
    const o = this.order;
    const s = this.s;
    for (let a = 1; a < total; a++) {
      const x = o[a]!;
      const lo = ls[cursor[x]!]!;
      const sx = s[x]!;
      let b = a - 1;
      while (b >= lo && s[o[b]!]! > sx) {
        o[b + 1] = o[b]!;
        b--;
      }
      o[b + 1] = x;
    }
    for (let a = 0; a < total; a++) this.rank[o[a]!] = a;
    this.added = false;
  }
}
