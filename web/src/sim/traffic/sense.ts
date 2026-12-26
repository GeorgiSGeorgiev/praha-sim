// What a vehicle senses ahead of it: the bodies in its way, from the obstacle hash (every other tick).
import { PRESS_AFTER_S } from '../agents';
import { INC_COLLISION, INC_PERSON } from '../incidents';
import { isPedKind } from '../kinds';
import type { SimWorld } from '../world';
import { IDM } from './idm';
import type { Links } from './links';
import type { TurnPath } from './path';
import { atBend, swept, sweptAhead } from './swept-sense';
import {
  WHY_PERSON,
  WHY_TRANSIT,
  WHY_CAR,
  WHY_CROSSER,
  WHY_AHEAD,
  LONG_LEN_M,
  LONG_GAP_M,
  type Vehicles,
} from './vehicles';

/**
 * Beyond this from the camera (m) vehicles hidden from view do not sense obstacles (a far, unseen car
 * is not worth the lookups). Every car in view senses, however far: unsensed ones far down a long
 * view drove into the rear of trams and trolleybuses in their lane (~30 a minute faded out in view).
 * (700 m until 2026-12-23: a third of the unseen cars ran at the full rate for nobody.)
 */
const SENSE_NEAR_M = 300;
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
  return w.window.shown(x, z);
}

/** A tram section within this lateral offset (m) and heading cosine of a car is in its lane, going its way. */
const SAME_LANE_M = 1.8;
/** A car within this gap (m) of a body, still moving faster than TOUCH_MPS towards it, has hit it. */
const TOUCH_M = 0.05;
const TOUCH_MPS = 0.5;
/** Collisions recorded by cars (traffic stats). */
export const collisions = { n: 0 };
const SAME_DIR_COS = 0.9;

/** Cars a vehicle follows by their drawn bodies (sameDir cosine): within ±60° of its heading. */
const CAR_SAME_DIR = 0.5;
/** Range for those (m): the time headway's worth of road ahead, plus this. */
const CAR_RANGE_M = 3;
/** A tram's "you are in my way" (AgentPool.nudge) holds this many ticks. */
const NUDGE_TICKS = 20;
/** Who has stood this long (s) looks half as often: every 4th tick. */
const STOOD_S = 1;
/** Any car body (also one crossing) this close ahead stops a vehicle (m), however long it waits. */
const CLOSE_M = 6;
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
 * cars that block each other in a ring are resolved by traffic/jams.ts.
 */
export function senseAhead(
  w: SimWorld,
  V: Vehicles,
  L: Links | null = null,
  path: TurnPath | null = null,
): void {
  const pos = w.agents.pos;
  if (bySlot.length < w.agents.capacity) bySlot = new Int32Array(w.agents.capacity);
  bySlot.fill(-1);
  for (let j = 0; j < V.n; j++) if (V.alive[j] && V.slot[j]! >= 0) bySlot[V.slot[j]!] = j;
  // half the vehicles each tick: the gap is carried forward by the distance driven (obsS)
  for (let i = w.tick & 1; i < V.n; i += 2) {
    if (!V.alive[i]) continue;
    if (V.blue[i] || V.esc[i] || V.man[i]) continue; // (a unit on a call, a car getting out of a trap: ways.ts)
    // (standing for a while: every other one of those looks)
    if (V.stopT[i]! > STOOD_S && V.v[i] === 0 && ((i + w.tick) >> 1) & 1 && !V.far[i]) continue;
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
        askMore(w, slot, f, fx, fz, h, range, lvl);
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
    const bend = L && path && atBend(V, L, i);
    V.close[i] = 0;
    let car: number;
    if (bend) {
      // (at a junction: along its own curve, whatever stands there)
      car = sweptAhead(w, V, L, path, i, nudged ? 1 : 3);
      w.obstacles.found = swept.found;
    } else {
      car = w.obstacles.ahead(fx, fz, h, carRange, 0.8, 1, CAR_SAME_DIR, slot, -1, -1, lvl);
      car = skipBehind(w, V, i, car, fx, fz, h, carRange, CAR_SAME_DIR, slot, lvl);
    }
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
    let cross = Infinity;
    if (!bend) {
      cross = w.obstacles.ahead(fx, fz, h, CAR_BUBBLE_M, 0.8, nudged ? 1 : 3, -2, slot, -1, -1, lvl);
      cross = skipBehind(w, V, i, cross, fx, fz, h, CAR_BUBBLE_M, -2, slot, lvl);
    }
    if (cross < obs) {
      blk = w.obstacles.found;
      obs = cross;
      obsV = 0;
      why = WHY_CROSSER;
      oslot = blk;
    }
    // ... and even a nudged car stops short of a tram or bus body right in front of it: clearing the
    // tram's way through its body was driving into it (a tram standing across a junction, nosed into
    // by car after car). If the tram waits for it in turn, the ring is broken (traffic/jams.ts).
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
    // (in the street too the last step is checked where something is near, place.ts)
    if (!bend && obs < CLOSE_M) V.close[i] = 1;
    V.obsWhy[i] = why;
    V.obsSlot[i] = oslot;
    V.blk[i] = blk;
    V.obs[i] = obs;
    V.obsV[i] = obsV;
    V.obsS[i] = V.s[i]!;
  }
}

/** The next two people behind person `f` in the way of agent `slot` are asked for room with that one. */
function askMore(
  w: SimWorld,
  slot: number,
  f: number,
  fx: number,
  fz: number,
  h: number,
  range: number,
  lvl: number,
): void {
  const O = w.obstacles;
  let g = -1;
  for (let k = 0; k < 2; k++) {
    if (O.ahead(fx, fz, h, Math.min(range, 6), 0.9, 4, -2, slot, f, g, lvl) === Infinity) break;
    g = O.found;
    w.agents.nudge[g] = w.tick;
    w.agents.nudgeBy[g] = slot;
  }
  O.found = f;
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
