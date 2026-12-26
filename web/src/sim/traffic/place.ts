// Vehicle placement each tick (split out of traffic/index.ts): the drawn point on the lane or junction
// curve, eased lane changes, parking arrivals, leaving when far outside or stuck, and the agent's level.
import { INC_COLLISION } from '../incidents';
import { FLAG_BLINK_L, FLAG_BLINK_R, FLAG_DRAPE, FLAG_SOURCE, FLAG_UNDERGROUND } from '../protocol';
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { BACKING } from './impact';
import { LEVEL_UNDER } from '../agents';
import { heightOf, segHigh, segLevel } from './links';
import { steerHeading, type TurnPath } from './path';
import type { ClosedLinks } from './closed';
import { halfLen, halfWid } from './drive-plan';
import type { EntryState } from './advance';
import type { Jams } from './jams';
import type { StepCtx } from './stepper';
import type { Trail } from './trail';
import { gatherUnits, intoUnit } from './unit-guard';
import { EASE_M } from './kerb-park';
import type { Parking } from './parking';
import { senses } from './sense';
import { SWING, SWING_CAR } from './ways';
import { RULE_DRUNK, WHY_CAR, WHY_TRANSIT, type Vehicles } from './vehicles';
import type { TrafficWindow } from './window';
import { isSlowKind, isUnitKind, KIND, KIND_LOOK } from '../kinds';

/** An articulated lorry's tractor: its middle is this far behind its front (the lane length is the whole combination). */
const TRACTOR_HALF = KIND_LOOK[KIND.tractor]!.length / 2;

/** A standing vehicle that lies where it is drawn is placed anew only every so many of its turns (a power of two). */
const REST_TURNS = 4;
/** A car a tram or bus has run onto drives on out of it; one still inside after this long (s) dissolves. */
const INSIDE_S = 15;
const LANE_SHIFT_MPS = 1.6;
/** What stops a vehicle at the last moment (m/s²). */
const HARD_BRAKE = 8;
/** How far a driver who has been drinking weaves off the middle of the lane (m), at tick t. */
const weaveAt = (t: number, i: number): number => 0.3 * Math.sin(0.085 * t + i) + 0.15 * Math.sin(0.031 * t);
/** A car is inside a transit body that reaches this far (m) into its own (less is a graze: they touch). */
const INSIDE_M = 0.6;

/**
 * The last cars found inside a tram or bus (tools: `simQuery('inside')`): [cause 0 new 1 the transit moved
 * 2 the car sensed 3 the car on a stale gap, x, z, kind, transit kind, along, across the transit body from
 * its middle (m), the angle between them (°), car v, its why, link, s].
 */
export const insideRows: number[][] = [];

export interface PlaceCtx {
  net: NetworkData;
  veh: Vehicles;
  path: TurnPath;
  parking: Parking | null;
  win: TrafficWindow;
  closed: ClosedLinks;
  pt: Float64Array;
  jams: Jams;
  trail: Trail;
  step: StepCtx;
  st: EntryState;
  /** Per vehicle: seconds inside a tram or bus. */
  inside: Float32Array;
  counters: {
    despawnOutside: number;
    insideTransit: number;
    insideFar: number;
    insideNew: number;
    insideByTransit: number;
    insideByCarSensed: number;
    insideByCarStale: number;
    stoppedShort: number;
    farPlaced: number;
    heldBack: number;
  };
  remove(w: SimWorld, i: number, fade: boolean): void;
}

function noteInside(w: SimWorld, V: Vehicles, i: number, pt: Float64Array, cause: number): void {
  const t = w.obstacles.found;
  if (t < 0) return;
  const P = w.agents.pos;
  const th = P[t * 4 + 3]!;
  const dx = pt[0]! - P[t * 4]!;
  const dz = pt[2]! - P[t * 4 + 2]!;
  const r = (v: number): number => Math.round(v * 10) / 10;
  if (insideRows.length >= 64) insideRows.shift();
  insideRows.push([
    cause,
    r(pt[0]!),
    r(pt[2]!),
    V.kind[i]!,
    w.agents.kind[t]!,
    r(dx * Math.cos(th) + dz * Math.sin(th)),
    r(-dx * Math.sin(th) + dz * Math.cos(th)),
    Math.round((Math.acos(Math.cos(pt[3]! - th)) * 180) / Math.PI),
    r(V.v[i]!),
    V.why[i]!,
    V.link[i]!,
    r(V.s[i]!),
  ]);
}

/** (Math.hypot guards against overflow and is several times slower.) */
const dist = (dx: number, dz: number): number => Math.sqrt(dx * dx + dz * dz);

export function placeVehicles(c: PlaceCtx, w: SimWorld): void {
  const net = c.net;
  const V = c.veh;
  const pt = c.pt;
  const path = c.path;
  // (while the camera stands every other one of the ticks they are stepped in: they drive 11 m in the meantime at most,
  // the guard band is 20 m)
  const rate = V.farRate === 4 && w.window.still ? 8 : V.farRate;
  const rm = rate - 1;
  const odd = w.tick & rm;
  gatherUnits(V);
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i]) continue;
    // turning round at a closure: drawn on its U (closed.ts)
    if (c.closed.turnT[i]! >= 0) {
      c.closed.place(w, V, i);
      V.rest[i] = NaN;
      continue;
    }
    // out of a jam along a plan (jams.ts), or standing by until the other is past
    if (V.man[i]) {
      c.jams.move(w, c.st, i, w.dt, pose);
      planned(c, w, i);
      V.rest[i] = NaN;
      continue;
    }
    // hidden and beyond sensing: every farRate-th tick, that many times the step (nothing sees it, it senses nothing;
    // the guard band and the predicted view clear the flag before it can be seen)
    const far = V.far[i]!;
    if (far && (i & rm) !== odd) continue;
    if (far) c.counters.farPlaced++;
    // it stands where it was drawn: looked at again every few ticks (a third of the traffic stands at any time)
    if (V.rest[i] === V.s[i]! && resting(V, i)) {
      const o = V.slot[i]! * 4;
      if (((far ? Math.floor(w.tick / rate) : w.tick) + (i >> 2)) & (REST_TURNS - 1)) {
        if (far) V.far[i] = senses(w, w.agents.pos[o]!, w.agents.pos[o + 2]!) ? 0 : 1;
        w.agents.vel[V.slot[i]!] = 0;
        continue;
      }
    }
    V.rest[i] = NaN;
    const dt = far ? w.dt * rate : w.dt;
    const ease = Math.min(1, dt * 8);
    const l = V.link[i]!;
    const pk = V.park[i]!;
    const kerbs = pk >= 0 ? c.step.kerbs! : null;
    const toStop = kerbs ? kerbs.stop[i]! - V.s[i]! : Infinity;
    // (one that backs in stays in its lane until then)
    const toSpace = kerbs && !kerbs.back[i] ? toStop : Infinity;
    // (moved aside for a blue-light vehicle, or one driving along the corridor: corridor.ts)
    const shifted = V.blue[i] || V.over[i] || (V.asideT[i] !== 0 && w.tick - V.asideT[i]! <= 1);
    const stands = V.standLat[i]!;
    const target =
      !Number.isNaN(stands) && !V.blue[i]
        ? stands
        : toSpace < EASE_M
          ? c.parking!.kerbLat(l)
          : path.laneLat(l, V.lane[i]!, V.s[i]!) +
            (shifted ? V.shift[i]! : 0) +
            (isSlowKind(V.kind[i]!) && c.win.two ? c.win.two.offset(l, V.lane[i]!, c.parking) : 0);
    // (somebody who has been drinking weaves in their lane)
    const weave = V.rule[i]! & RULE_DRUNK && !shifted && toStop === Infinity ? weaveAt(w.tick, i) : 0;
    const dl = target + weave - V.lat[i]!;
    // a lane change moves sideways only while driving (at most 1 m across per 3.5 m along, a gentle
    // S): it used to slide at 1.6 m/s whatever the speed, so a queued car drifted sideways into the
    // next lane standing still. Easing into a kerb space may creep (parallel parking).
    const adv = V.v[i]! * dt;
    // (and a car stepping round a held vehicle edges across from a standstill, stepper.ts; a unit with
    // blue lights swings out as it drives, from further back: ways.ts)
    const creep =
      toSpace < EASE_M
        ? 0.3 * dt
        : !V.blue[i] && !V.esc[i] && (V.sidestep[i] || V.asideT[i] || !Number.isNaN(stands))
          ? 0.5 * dt
          : 0;
    if (V.sidestep[i] && Math.abs(dl) < 0.05) V.sidestep[i] = 0;
    if (V.asideT[i] && !shifted && Math.abs(dl) < 0.05) V.asideT[i] = 0;
    const maxShift =
      V.blue[i] || V.esc[i]
        ? adv * (V.esc[i] ? SWING_CAR : SWING)
        : Math.min(LANE_SHIFT_MPS * Math.max(dt, 0.1), adv / 3.5 + creep);
    const shift = Math.max(-maxShift, Math.min(maxShift, dl));
    V.lat[i] = V.lat[i]! + shift;
    // s is the vehicle's front; the agent (and the drawn model, and senseAhead) is its middle. It used
    // to be placed at s, so every vehicle was drawn half a length ahead of where the simulation had it:
    // over the stop line into the junction while waiting, and into the one in front in a queue's turn
    const tractor = V.kind[i] === KIND.tractor;
    const mid = V.s[i]! - (tractor ? TRACTOR_HALF : V.len[i]! / 2);
    if (V.prev[i]! >= 0 && mid > path.turnOut(l)) V.prev[i] = -1;
    path.point(
      l,
      mid,
      V.lat[i]!,
      V.lane[i]!,
      V.latIn[i]!,
      V.hint[i]!,
      V.prev[i]!,
      V.next[i]!,
      pt,
      V.latNext[i]!,
    );
    V.hint[i] = pt[4]!;
    if (w.window.farOutside(pt[0]!, pt[2]!) && !V.keep[i]) {
      c.counters.despawnOutside++;
      c.remove(w, i, false);
      continue;
    }
    // inside a tram, bus or train (seeded there before the transit vehicle was known, or one ran onto
    // it): it dissolves; no car may share a body with one (user 2026-12-09)
    const ih = pt[3]!;
    const ilen = tractor ? 2 * TRACTOR_HALF : V.len[i]!;
    const ihw = KIND_LOOK[V.kind[i]!]!.width / 2 - INSIDE_M;
    const ilvl = segLevel(net, l, pt[4]!);
    if (
      w.obstacles.transitAround(pt[0]!, pt[2]!) &&
      w.obstacles.insideTransit(pt[0]!, pt[2]!, ih, ilen / 2 - INSIDE_M, ihw, V.slot[i]!, ilvl)
    ) {
      // a far car out of view does not sense (vehicles.ts senses): running into a tram there is an
      // artefact of that, not a collision; it leaves unseen and nothing is logged
      if (!senses(w, pt[0]!, pt[2]!)) {
        c.counters.insideFar++;
        c.remove(w, i, false);
        continue;
      }
      let cause = 0;
      // who moved into whom: the car's agent still stands where it was drawn last tick. Inside the
      // same body there too: the tram, bus or train arrived on it; not placed yet: seeded inside it;
      // else the car drove in (on a tick its senseAhead ran, or on one that carried the last gap on)
      const hit = w.obstacles.found;
      const so = V.slot[i]! * 4;
      const ox = w.agents.pos[so]!;
      const oz = w.agents.pos[so + 2]!;
      if (ox === 0 && oz === 0) c.counters.insideNew++;
      else {
        const oh = V.heading[i]!;
        const was = w.obstacles.insideTransit(ox, oz, oh, ilen / 2 - INSIDE_M, ihw, V.slot[i]!, ilvl);
        if (was) {
          c.counters.insideByTransit++;
          cause = 1;
        } else if ((i & 1) === (w.tick & 1)) {
          c.counters.insideByCarSensed++;
          cause = 2;
        } else {
          c.counters.insideByCarStale++;
          cause = 3;
        }
        w.obstacles.found = hit;
      }
      if (cause === 1 && (c.inside[i] = c.inside[i]! + dt) < INSIDE_S) {
        // it was run onto: drawn on below, it drives on out of it
        if (c.inside[i] === dt) noteInside(w, V, i, pt, cause);
      } else if (cause >= 2) {
        // it would drive into it: it stops where it is (it used to dissolve there, user 2026-12-23)
        V.s[i] = Math.max(V.s[i]! - adv, 0);
        V.lat[i] = V.lat[i]! - shift;
        V.v[i] = 0;
        // (it waits for that one: jams.ts follows who waits for whom)
        V.why[i] = WHY_TRANSIT;
        V.whySlot[i] = hit;
        c.counters.stoppedShort++;
        continue;
      } else {
        c.counters.insideTransit++;
        noteInside(w, V, i, pt, cause);
        w.incidents.record(
          w.agents,
          w.tick,
          w.time,
          INC_COLLISION,
          V.slot[i]!,
          w.obstacles.found,
          pt[0]!,
          pt[2]!,
        );
        c.remove(w, i, !w.window.hidden(pt[0]!, pt[2]!));
        continue;
      }
    } else c.inside[i] = 0;
    const slot = V.slot[i]!;
    // drawn like a car moves: forwards along its body, never backwards, and sideways only a little
    // (at most 1 m per 5 m driven). The path can step back or across where it switches between a
    // link and a junction curve, a lane index changes at a node or a lane line folds at a sharp bend;
    // the drawn point follows such a step only as the vehicle drives on (it used to jump, slide or
    // reverse). A step of more than 6 m (a placement) is taken as it is.
    const o = slot * 4;
    const px = w.agents.pos[o]!;
    const pz = w.agents.pos[o + 2]!;
    const placed = px !== 0 || pz !== 0;
    if (placed) {
      const ddx = pt[0]! - px;
      const ddz = pt[2]! - pz;
      if (ddx * ddx + ddz * ddz < 36) {
        const hx = Math.cos(V.heading[i]!);
        const hz = Math.sin(V.heading[i]!);
        // (only a tow truck backs up, scene-crash.ts)
        let along = Math.max(V.crash[i] === BACKING ? -1 : 0, ddx * hx + ddz * hz);
        // (round a hairpin its way soon leads back beside it: it drives its own, wider turn until it faces that way.
        // It stood there until the path was 6 m off, and jumped. Ahead of a path that runs its way it slows down,
        // for the same reason, and does not stand)
        if (along < adv && !V.crash[i])
          along = Math.cos(pt[3]! - V.heading[i]!) < 0.8 ? adv : Math.max(along, adv / 2);
        const on = Math.abs(along);
        // (standing, not at all: 4 mm a tick took a waiting car a metre sideways into a tram in half a minute)
        const most = on * (V.blue[i] ? 0.4 : 0.2) + Math.min(0.004, on);
        const side = Math.max(-most, Math.min(most, ddz * hx - ddx * hz));
        pt[0] = px + hx * along - hz * side;
        pt[2] = pz + hz * along + hx * side;
      }
    }
    // heading: the path's tangent, turned towards a lane change, at most as fast as the distance
    // actually moved allows (steerHeading)
    const moved = placed ? dist(pt[0]! - px, pt[2]! - pz) : adv;
    V.heading[i] = steerHeading(V.heading[i]!, pt[3]!, shift, Math.min(moved, adv + 0.5), ease);
    // never into a unit's body (unit-guard.ts): straight on without the step across, or not at all
    if (placed && (V.over[i] || isUnitKind(V.kind[i]!)) && intoUnit(w, V, i, pt[0]!, pt[2]!, V.heading[i]!)) {
      const h = w.agents.pos[o + 3]!;
      const x = px + Math.cos(h) * moved;
      const z = pz + Math.sin(h) * moved;
      V.lat[i] = V.lat[i]! - shift;
      V.heading[i] = h;
      if (moved > 0.01 && Math.abs(shift) > 1e-3 && !intoUnit(w, V, i, x, z, h)) {
        pt[0] = x;
        pt[2] = z;
      } else {
        V.s[i] = Math.max(V.s[i]! - adv, 0);
        V.v[i] = 0;
        continue;
      }
    }
    // nor into any other body where paths meet: two that set off at once each saw the other's old place
    const by =
      placed && !far && V.close[i] && moved > 1e-4 && !V.crash[i] && !c.inside[i]
        ? into(w, V, i, pt[0]!, pt[2]!, V.heading[i]!, px, pz, w.agents.pos[o + 3]!)
        : -1;
    if (by >= 0) {
      // (it waits for that one: jams.ts follows who waits for whom)
      V.why[i] = WHY_CAR;
      V.whySlot[i] = by;
      V.heading[i] = w.agents.pos[o + 3]!;
      V.lat[i] = V.lat[i]! - shift;
      V.s[i] = Math.max(V.s[i]! - adv, 0);
      V.v[i] = Math.max(0, V.v[i]! - HARD_BRAKE * dt);
      w.agents.vel[slot] = V.v[i]!;
      c.counters.heldBack++;
      continue;
    }
    stamp(c, w, i, pt[0]!, pt[2]!, V.heading[i]!);
    w.agents.vel[slot] = V.v[i]!;
    // before its space and stopped: from here it is steered in (same agent, then a parked car)
    if (kerbs && toStop < 1.5 && V.v[i]! < 0.3) {
      kerbs.arrive(w, i, dt);
      if (!V.alive[i]) continue;
    }
    if (tractor) c.win.hitches?.follow(w, slot);
    c.trail.record(w, V, c.step.L, i, pt[0]!, pt[2]!, V.heading[i]!);
    V.far[i] = senses(w, pt[0]!, pt[2]!) ? 0 : 1;
    if (placed && moved < 1e-4 && Math.abs(dl) < 1e-3 && resting(V, i) && !c.inside[i]) V.rest[i] = V.s[i]!;
  }
}

/** Vehicle i stands, with nothing under way that moves it aside. */
function resting(V: Vehicles, i: number): boolean {
  return (
    V.v[i] === 0 &&
    V.park[i]! < 0 &&
    !V.crash[i] &&
    !V.blue[i] &&
    !V.over[i] &&
    !V.asideT[i] &&
    !V.sidestep[i] &&
    !V.esc[i] &&
    V.kind[i] !== KIND.tractor &&
    Number.isNaN(V.standLat[i]!)
  );
}

const pose = new Float64Array(3);

/** The vehicle that i's step to (x, z), heading h, leads into, deeper than it is from (px, pz, ph): its slot, or -1. */
function into(
  w: SimWorld,
  V: Vehicles,
  i: number,
  x: number,
  z: number,
  h: number,
  px: number,
  pz: number,
  ph: number,
): number {
  const s = V.slot[i]!;
  const A = w.agents;
  const [hl, hw] = [halfLen(V, i), halfWid(V, i)];
  return w.obstacles.nearer(x, z, h, hl, hw, 0.05, 3, s, A.tow[s]!, px, pz, ph, A.level[s]!);
}

/** Vehicle i's agent at (x, z), heading h: its height, level and flags are those of its street at c.pt. */
function stamp(c: PlaceCtx, w: SimWorld, i: number, x: number, z: number, h: number): void {
  const { net, veh: V, pt } = c;
  const l = V.link[i]!;
  const slot = V.slot[i]!;
  const drape = Number.isNaN(pt[1]!);
  w.agents.set(slot, x, heightOf(pt), z, h);
  // the source fade and the turn signals (blink.ts) carry over
  const keep = w.agents.flags[slot]! & (FLAG_SOURCE | FLAG_BLINK_L | FLAG_BLINK_R);
  // underground only where both vertices of the segment are (pack/under.py): a vehicle in a
  // tunnel's open cutting is drawn on the surface (it used to vanish there, user 2026-12-09)
  const lvl = segLevel(net, l, pt[4]!);
  w.agents.level[slot] = lvl;
  w.agents.high[slot] = segHigh(net, l, pt[4]!);
  w.agents.flags[slot] = keep | (drape ? FLAG_DRAPE : 0) | (lvl === LEVEL_UNDER ? FLAG_UNDERGROUND : 0);
}

/** A vehicle driven by a plan is drawn where the plan has it. */
function planned(c: PlaceCtx, w: SimWorld, i: number): void {
  const V = c.veh;
  const half = V.kind[i] === KIND.tractor ? TRACTOR_HALF : V.len[i]! / 2;
  const mid = V.s[i]! - half;
  const [lane, next] = [V.lane[i]!, V.next[i]!];
  c.path.point(V.link[i]!, mid, V.lat[i]!, lane, V.latIn[i]!, 0, V.prev[i]!, next, c.pt);
  V.hint[i] = c.pt[4]!;
  V.heading[i] = pose[2]!;
  stamp(c, w, i, pose[0]!, pose[1]!, pose[2]!);
  if (V.kind[i] === KIND.tractor) c.jams.trailer(w, i, c.win.hitches);
  if (V.man[i] === 1 && V.back[i] === 0) c.trail.record(w, V, c.step.L, i, pose[0]!, pose[1]!, pose[2]!);
}
