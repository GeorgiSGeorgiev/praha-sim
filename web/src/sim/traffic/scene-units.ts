// The units of a scene (traffic/scenes.ts): how each plans its way in, fades in at its stand where the
// scene is seen, and the motion of a raised ladder (split out of scenes.ts).
import type { NetworkData } from '../data/network';
import type { Dispatch } from '../emergency/dispatch';
import { KIND, laneLength } from '../kinds';
import {
  FLAG_LADDER_LOWERING,
  FLAG_LADDER_RAISING,
  FLAG_SOURCE,
  LADDER_LOWER_S,
  LADDER_RAISE_S,
} from '../protocol';
import type { SimWorld } from '../world';
import { linkPoint, type Links } from './links';
import type { Router, Routes } from './routes';
import type { Scene, Site, Unit } from './scene-types';
import { STANDS_M, standLat, standOn } from './stands';
import { senses } from './sense';
import type { Vehicles } from './vehicles';
import { carLane0, type TrafficWindow } from './window';

/** Units start from a hidden link about this far from the scene. */
const ENTRY_MIN_M = 250;
const ENTRY_MAX_M = 700;
/** A unit gets through the streets at about this speed (m/s; measured), for when to send it. */
const UNIT_SPEED = 4.5;
/** Streets are not empty: a trip takes this much longer than on free roads (measured in the simulation). */
export const TRAFFIC_FACTOR = 2;
/** A unit's vehicle appears this far along the first link of its route (longer than any unit). */
export const SPAWN_S_M = 12;

/** A unit entering from a hidden link tries this much further back each time its spot is taken (m). */
const SEND_BACK_M = 15;
const SEEN_BACK_M = 45;

/** What the unit functions need of the scenes. */
export interface UnitCtx {
  readonly net: NetworkData;
  readonly L: Links;
  readonly router: Router;
  readonly dispatch: Dispatch;
  readonly pt: Float64Array;
  makeRoom: ((w: SimWorld) => boolean) | null;
  /** Removes a vehicle. */
  drop: ((i: number, fade: boolean) => void) | null;
  readonly routes: Routes;
  unitsSent: number;
}

/** Plans the unit's way in: a hidden link towards its base, routed to the scene, and when to send it. */
export function planUnit(c: UnitCtx, w: SimWorld, sc: Site, u: Unit, t: number): void {
  u.planned = true;
  const L = c.L;
  // (its own post: it used to be the first police station or tow pound of the list, whichever came)
  const base = u.post;
  const bx = base ? base.x : sc.x;
  const bz = base ? base.z : sc.z + 1;
  // a post on the sensed streets: the unit leaves from its door when its turnout is over
  if (base && c.dispatch.onNetwork(base) && senses(w, base.x, base.z) && !w.window.farOutside(bx, bz)) {
    const a = u.fromLink;
    u.route = a < 0 ? null : a === sc.l ? Int32Array.of(sc.l) : c.router.path(a, sc.l);
    if (u.route) {
      u.startS = u.fromS;
      u.startSeen = !w.window.hidden(bx, bz);
      u.sendAt = Math.max(t, u.due - u.travel * TRAFFIC_FACTOR);
      return;
    }
  }
  let best = -1;
  let bestD = Infinity;
  for (let l = 0; l < L.n; l++) {
    if (!L.valid[l] || L.cls[l]! > 7 || L.length[l]! < SPAWN_S_M + 5) continue;
    // where its vehicle would appear: never in view
    linkPoint(c.net, L, l, SPAWN_S_M, L.offset0[l]!, 0, c.pt);
    const x = c.pt[0]!;
    const z = c.pt[2]!;
    const d = Math.hypot(x - sc.x, z - sc.z);
    if (d < ENTRY_MIN_M || d > ENTRY_MAX_M || !w.window.hidden(x, z)) continue;
    // heading towards the scene (one leading away drove out of the area and round the block)
    const tn = L.to[l]!;
    if (Math.hypot(c.net.nodeX[tn]! - sc.x, c.net.nodeZ[tn]! - sc.z) > d) continue;
    const db = Math.hypot(x - bx, z - bz);
    if (db < bestD) {
      bestD = db;
      best = l;
    }
  }
  u.route = best >= 0 ? c.router.path(best, sc.l) : null;
  if (!u.route) return;
  let len = 0;
  for (let k = 0; k < u.route.length - 1; k++) len += L.length[u.route[k]!]!;
  // sent so it arrives when a unit from the base would (now, when that time has passed)
  u.sendAt = Math.max(t, u.due - len / UNIT_SPEED);
}

/** Spawns unit u standing at its stand on the scene's link (fading in); nothing when there is no room. */
export function standIn(
  c: UnitCtx,
  w: SimWorld,
  V: Vehicles,
  win: TrafficWindow,
  owner: number,
  sc: Site,
  mates: readonly Unit[],
  u: Unit,
): void {
  const l = sc.l;
  if (l < 0) return;
  const len = laneLength(u.kind);
  const at = standOn(w, c.net, c.L, V, sc, mates, u, l, len);
  if (Number.isNaN(at)) return;
  if (V.added) V.sort(c.L);
  let spot = -1;
  let on = l;
  // its own stand; with a queue standing there, the nearest free one on either side of the street (the
  // engines of a fire on a busy street never appeared at all, M6b)
  if (at >= len && freeStand(c, w, V, win, l, at, len)) spot = at;
  for (let r = 0; r < 2 && spot < 0; r++) {
    on = r ? l ^ 1 : l;
    if (!c.L.valid[on]) continue;
    const mid = r ? c.L.length[on]! - sc.s : sc.s;
    for (let k = 0; k < STANDS_M.length && spot < 0; k++) {
      const s = mid + STANDS_M[k]!;
      if (s >= len && s <= c.L.length[on]! - 2 && freeStand(c, w, V, win, on, s, len)) {
        spot = s;
        u.stand = STANDS_M[k]!;
      }
    }
  }
  if (spot < 0) return;
  const lane = carLane0(c.net, c.L, on);
  let vi = win.spawnAt(w, V, owner, u.kind, on, lane, spot, 0, FLAG_SOURCE);
  if (vi < 0 && c.makeRoom?.(w)) vi = win.spawnAt(w, V, owner, u.kind, on, lane, spot, 0, FLAG_SOURCE);
  if (vi < 0) return;
  u.vi = vi;
  u.slot = V.slot[vi]!;
  V.hold[vi] = V.s[vi]!;
  V.standLat[vi] = V.lat[vi] = standLat(c.L, sc, on);
  V.v[vi] = 0;
  V.blue[vi] = 0;
  V.keep[vi] = 1;
}

/** Room for a unit's body with its front at s in the first car lane of link l: no car, no tram there. */
function freeStand(
  c: UnitCtx,
  w: SimWorld,
  V: Vehicles,
  win: TrafficWindow,
  l: number,
  s: number,
  len: number,
): boolean {
  if (!win.roomAt(V, l, carLane0(c.net, c.L, l), s, len, len)) return false;
  return offTrams(c, w, l, s, len, 6);
}

/** No tram on or coming onto a body of `len` with its front at s, or within `gap` ahead of it. */
export function offTrams(c: UnitCtx, w: SimWorld, l: number, s: number, len: number, gap: number): boolean {
  // (put onto a tram standing or passing there it dissolved again at once: insideTransit)
  linkPoint(c.net, c.L, l, s - len, 0, 0, c.pt);
  const need = len + gap;
  return w.obstacles.ahead(c.pt[0]!, c.pt[2]!, c.pt[3]!, need, 1.6, 2, -2, -1, -1, -1) >= need;
}

/**
 * The motion of the raised ladders at a call (agent flags, FLAG_LADDER_*): going up over
 * LADDER_RAISE_S from arrival, down over LADDER_LOWER_S once the call is over. False while one is
 * still coming down.
 */
export function ladders(w: SimWorld, V: Vehicles, sc: Scene, t: number): boolean {
  let down = true;
  for (const u of sc.units) {
    if (u.vi < 0 || !V.alive[u.vi] || V.slot[u.vi] !== u.slot || V.kind[u.vi] !== KIND.ladderUp) continue;
    const lowering = sc.lowerAt !== undefined && t - sc.lowerAt < LADDER_LOWER_S;
    if (lowering) down = false;
    const raising = !lowering && sc.lowerAt === undefined && t - (u.raiseT ?? u.arrived) < LADDER_RAISE_S;
    const F = w.agents.flags;
    F[u.slot] =
      (F[u.slot]! & ~(FLAG_LADDER_RAISING | FLAG_LADDER_LOWERING)) |
      (raising ? FLAG_LADDER_RAISING : 0) |
      (lowering ? FLAG_LADDER_LOWERING : 0);
  }
  return down;
}

/** Vehicle i is drawn as another kind of the same size (a ladder truck raising its ladder). */
export function setKind(w: SimWorld, V: Vehicles, i: number, kind: number): void {
  V.kind[i] = kind;
  w.agents.kind[V.slot[i]!] = kind;
}

/** Ordinary cars standing where a unit sets off, out of view, are taken away (silently: nobody sees it). */
function clearStart(
  c: UnitCtx,
  w: SimWorld,
  V: Vehicles,
  l: number,
  lane: number,
  s: number,
  len: number,
): void {
  const key = c.L.laneBase[l]! + lane;
  for (let q = V.laneStart[key]!; q < V.laneStart[key + 1]!; q++) {
    const j = V.order[q]!;
    if (!V.alive[j] || V.keep[j] || V.link[j] !== l) continue;
    if (Math.abs(V.s[j]! - s) > len + 10) continue; // (roomAt's need)
    const o = V.slot[j]! * 4;
    if (w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!)) c.drop?.(j, false);
  }
}

/** Spawns the unit's vehicle at the start of its route; false when the lane has no room yet. */
export function sendUnit(
  c: UnitCtx,
  w: SimWorld,
  V: Vehicles,
  win: TrafficWindow,
  owner: number,
  u: Unit,
): boolean {
  const l = u.route![0]!;
  const L = c.L;
  const lane = carLane0(c.net, L, l);
  const len = laneLength(u.kind);
  let s = Math.min(Math.max(u.startS, len), L.length[l]!);
  // further back along its first link when that spot is queued (a station door by a junction: the
  // cars waiting there kept a police car in until it was due, and it arrived unseen); out of a
  // door it fades in at most SEEN_BACK_M from it
  const s0 = s;
  // (two units leaving one station in the same tick: the first is not in the lane order yet, and they
  // set off inside each other)
  if (V.added) V.sort(L);
  while (!win.roomAt(V, l, lane, s, len, 8)) {
    if (s - SEND_BACK_M < len || (u.startSeen && s0 - s + SEND_BACK_M > SEEN_BACK_M)) {
      if (u.blue && !u.startSeen) clearStart(c, w, V, l, lane, s0, len);
      return false;
    }
    s -= SEND_BACK_M;
  }
  // out of its station's door (fading in where it can be seen), or in from a hidden link
  let vi = win.spawnAt(w, V, owner, u.kind, l, lane, s, u.startSeen ? 0 : 6, u.startSeen ? FLAG_SOURCE : 0);
  // a full pool never keeps a unit in: an ordinary car out of view makes room (traffic/index.ts)
  const vj =
    vi < 0 && c.makeRoom?.(w)
      ? win.spawnAt(w, V, owner, u.kind, l, lane, s, u.startSeen ? 0 : 6, u.startSeen ? FLAG_SOURCE : 0)
      : vi;
  if (vj < 0) return false;
  vi = vj;
  u.vi = vi;
  u.slot = V.slot[vi]!;
  V.v0f[vi] = 1.2;
  V.blue[vi] = u.blue ? 1 : 0;
  V.keep[vi] = 1; // on a call: the window never drops it at its edge (cleared when it drives on)
  c.routes.set(u.slot, u.route);
  win.routes = c.routes;
  c.unitsSent++;
  return true;
}
