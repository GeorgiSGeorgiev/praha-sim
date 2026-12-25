// A crash scene's own steps (split out of scenes.ts): where its police car and tow trucks stand, how a
// truck gets there when the street behind the crash is full, and one wreck after the other being loaded.
import { KIND, laneLength } from '../kinds';
import { FLAG_SOURCE } from '../protocol';
import type { SimWorld } from '../world';
import { nearestWreck, towStand, type Loads } from './load';
import { BACKING } from './impact';
import type { Links } from './links';
import type { Scene, Unit } from './scene-types';
import { driveOff, type EndCtx } from './scene-end';
import { offTrams, type UnitCtx } from './scene-units';
import type { Vehicles } from './vehicles';
import { carLane0, type TrafficWindow } from './window';

/** The police car stands this far behind the hindmost wreck's front (m), or further when that is taken. */
const POLICE_BEHIND_M = 14;
const POLICE_TRY_M = [0, 6, 12] as const;
/** The police record the crash (s; short, to be watched; an estimate). */
export const SECURE_S = 40;
/** A truck backing up to a wreck: from this far ahead of it (m), at this speed (m/s). */
const BACK_M = 22;
const BACK_V = 1.6;
const GAP_M = 1.6;
/** Beside the wreck, or this much on or back (m): within the arm's reach. */
const BESIDE_M = [0, 3, -3, 5] as const;
/** A unit this late (s) comes another way: the one stuck out of view, and the one stuck in view. */
const LATE_S = 30;
const VERY_LATE_S = 60;
/** ... at a call (a fire): so late, and not MARK_M further in that long; queues before that dissolve by themselves. */
const CALL_LATE_S = 120;
const CALL_STILL_S = 60;
const MARK_M = 25;

/** Where unit u stops when it is on link l (its front, m along it), or NaN: not there. */
export function crashStand(V: Vehicles, L: Links, sc: Scene, u: Unit, l: number): number {
  if (u.kind === KIND.tow) return l === (u.site ?? sc).l ? towStand(V, L, sc, l) : NaN;
  return l === sc.l ? Math.max(sc.s - POLICE_BEHIND_M, V.len[u.vi]! + 1) : NaN;
}

/** The last unit of the scene comes from the streets nearby when its post is too far for `by` (agent s). */
export function patrol(sc: Scene, by: number): void {
  const u = sc.units[sc.units.length - 1]!;
  // (on a one-way street it comes from the free side ahead: crashIn)
  if (u.kind === KIND.tow && !u.site) u.planned = true;
  if (u.due <= by) return;
  u.due = by;
  u.post = null;
}

/** Unit u is late and stuck: true when its vehicle should be given up for one that comes another way. */
export function stuckOnWay(w: SimWorld, V: Vehicles, u: Unit, t: number): boolean {
  if (!Number.isNaN(u.arrived) || t < u.due + LATE_S) return false;
  const o = u.slot * 4;
  if (w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!)) return true;
  return t > u.due + VERY_LATE_S && V.stopT[u.vi]! > 15;
}

/**
 * The same for a unit on its way to a call: two engines that met at a corner stood there for good, more than
 * STUCK_FAR_S reaches from the fire, and it burned on for ever (e2e fire test, 2026-12-25: 3 fires in 20).
 */
export function stuckOnCall(w: SimWorld, u: Unit, t: number): boolean {
  if (!Number.isNaN(u.arrived)) return false;
  const x = w.agents.pos[u.slot * 4]!;
  const z = w.agents.pos[u.slot * 4 + 2]!;
  // (by the way it makes: one that creeps on a metre now and then never stands long)
  const m = u.mark;
  if (!m || Math.hypot(m[0] - x, m[1] - z) > MARK_M) u.mark = [x, z, t];
  else return t > u.due + CALL_LATE_S && t > m[2] + CALL_STILL_S;
  return false;
}

/**
 * Unit u, due and without a vehicle, comes where there is room: the police behind the crash or across from
 * it; a tow truck beside the wreck on the other side of the street, or, on a one-way street or with a queue
 * there, backing up to the front one from the free road ahead. True once it is there or on its way there.
 */
export function crashIn(
  c: UnitCtx,
  w: SimWorld,
  V: Vehicles,
  win: TrafficWindow,
  owner: number,
  sc: Scene,
  u: Unit,
): boolean {
  const L = c.L;
  const len = laneLength(u.kind);
  const r = sc.l ^ 1;
  if (V.added) V.sort(L);
  if (u.kind !== KIND.tow) {
    for (const more of POLICE_TRY_M)
      if (put(c, w, V, win, owner, u, sc.l, sc.s - POLICE_BEHIND_M - more, len)) return true;
    return L.valid[r] === 1 && put(c, w, V, win, owner, u, r, L.length[r]! - sc.s, len);
  }
  // one truck after the other: the one before has left the street (it could not get out past this one)
  for (const q of sc.units) {
    if (q === u || q.kind !== KIND.tow || q.vi < 0 || !V.alive[q.vi] || V.slot[q.vi] !== q.slot) continue;
    if (!q.gone || V.link[q.vi]! >> 1 === sc.l >> 1) return false;
  }
  if (L.valid[r]) {
    const s = towStand(V, L, sc, r);
    for (const d of BESIDE_M) if (put(c, w, V, win, owner, u, r, s + d, len)) return true;
  }
  let front = 0;
  for (const i of sc.vis) if (V.alive[i] && V.link[i] === sc.l) front = Math.max(front, V.s[i]!);
  const stand = front + GAP_M + len;
  const end = L.length[sc.l]! - 0.5;
  if (stand > end || !put(c, w, V, win, owner, u, sc.l, Math.min(stand + BACK_M, end), len)) return false;
  u.backTo = stand;
  V.crash[u.vi] = BACKING;
  return true;
}

function put(
  c: UnitCtx,
  w: SimWorld,
  V: Vehicles,
  win: TrafficWindow,
  owner: number,
  u: Unit,
  l: number,
  s: number,
  len: number,
): boolean {
  if (s < len || s > c.L.length[l]! || !offTrams(c, w, l, s, len, 1)) return false;
  const lane = carLane0(c.net, c.L, l);
  // a metre clear of the bodies in the lane
  const key = c.L.laneBase[l]! + lane;
  for (let r = V.laneStart[key]!; r < V.laneStart[key + 1]!; r++) {
    const j = V.order[r]!;
    if (V.alive[j] && V.s[j]! > s - len - 1 && V.s[j]! - V.len[j]! < s + 1) return false;
  }
  let vi = win.spawnAt(w, V, owner, u.kind, l, lane, s, 0, FLAG_SOURCE);
  if (vi < 0 && c.makeRoom?.(w)) vi = win.spawnAt(w, V, owner, u.kind, l, lane, s, 0, FLAG_SOURCE);
  if (vi < 0) return false;
  u.vi = vi;
  u.slot = V.slot[vi]!;
  V.hold[vi] = V.s[vi]!;
  V.v[vi] = 0;
  V.blue[vi] = 0;
  V.keep[vi] = 1;
  return true;
}

/** Truck u backs up to the wreck; true while it does. */
export function backing(V: Vehicles, u: Unit, dt: number): boolean {
  if (u.backTo === undefined) return false;
  const s = Math.max(V.s[u.vi]! - BACK_V * dt, u.backTo);
  V.s[u.vi] = V.hold[u.vi] = s;
  if (s > u.backTo) return true;
  u.backTo = undefined;
  V.crash[u.vi] = 0;
  return false;
}

/** Police, then truck after truck; true when both cars are gone and the last truck drives off. */
export function stepCrash(c: EndCtx, w: SimWorld, V: Vehicles, sc: Scene, loads: Loads, t: number): boolean {
  if (!sc.secured && sc.units[0]!.arrived + SECURE_S <= t) sc.secured = true;
  let busy = sc.vis.length > 0;
  for (const u of sc.units) {
    if (u.kind !== KIND.tow) continue;
    // (one lifts at a time, though both may have come side by side)
    const lifting = sc.units.some((o) => o.loadT !== undefined && t < o.loadT + loads.takes);
    if (sc.secured && u.loadT === undefined && u.arrived <= t && sc.vis.length && !lifting) {
      const k = nearestWreck(w, sc, u);
      u.loadT = t;
      loads.take(w, V, sc, u, k);
    }
    if (u.loadT === undefined) {
      // nothing left for it (a car was lost): it turns back
      if (!sc.vis.length) driveOff(c, w, V, u);
    } else if (t < u.loadT + loads.takes) busy = true;
    else driveOff(c, w, V, u);
  }
  if (!busy) sc.done = t;
  return !busy;
}
