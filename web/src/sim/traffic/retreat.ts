// Backing out of someone's way (bug 3, 2026-12-25): along the line the vehicle came in on (trail.ts), no further
// than it must, with those behind it backing first. Trams never back up, nor does anyone into a parked car.
import { KIND_LOOK, KIND } from '../kinds';
import { overlap } from '../obb';
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import type { Bodies } from './bodies';
import { halfLen, halfWid, Plan, POINTS } from './drive-plan';
import type { Links } from './links';
import { MEMORY, turnAngle } from './loops';
import type { TurnPath } from './path';
import { CRUMB, type Trail } from './trail';
import type { Vehicles } from './vehicles';

/** Room left beside the one that is let past (m). */
export const CLEAR_M = 0.3;
/** Room it keeps behind it (m). */
const REAR_M = 0.25;
/** At most this many vehicles back up for one jam. */
export const CREW = 8;
const TRAILER = KIND_LOOK[KIND.trailer]!;
export const TRAILER_HALF = TRAILER.length / 2;
export const TRAILER_HALF_W = TRAILER.width / 2;
/** Past its trail it is taken straight back along its lane, in steps of this (m). */
const SYNTH_M = 1;
/** ... swinging back into it over this many metres per metre beside it. */
const SWING = 5;

/** A body at (x, z, h), wider by m, comes into the way `p` of a body hl × hw. */
export function inWay(
  p: Plan,
  phl: number,
  phw: number,
  x: number,
  z: number,
  h: number,
  hl: number,
  hw: number,
  m: number,
): boolean {
  const far = phl + phw + hl + hw + m;
  for (let q = 0; q < p.n; q++) {
    const dx = p.x[q]! - x;
    const dz = p.z[q]! - z;
    if (
      dx * dx + dz * dz < far * far &&
      overlap(x, z, h, hl + m, hw + m, p.x[q]!, p.z[q]!, p.h[q]!, phl, phw)
    )
      return true;
    if (p.trailer) {
      const l = TRAILER.length / 2;
      const b = TRAILER.width / 2;
      if (overlap(x, z, h, hl + m, hw + m, p.tx[q]!, p.tz[q]!, p.th[q]!, l, b)) return true;
    }
  }
  return false;
}

const pt = new Float64Array(5);

/** Writes the line vehicle i came in on into `out`, newest first: its trail, then straight back along its lane. */
export function wayBack(
  w: SimWorld,
  net: NetworkData,
  V: Vehicles,
  L: Links,
  path: TurnPath,
  T: Trail,
  i: number,
  out: Plan,
): void {
  const slot = V.slot[i]!;
  const P = w.agents.pos;
  const t = w.agents.tow[slot]!;
  out.n = 0;
  out.back = true;
  out.trailer = t >= 0;
  out.met = -1;
  const add = (x: number, z: number, h: number, link: number, s: number): number => {
    const e = out.n;
    const d = e ? out.d[e - 1]! + Math.hypot(x - out.x[e - 1]!, z - out.z[e - 1]!) : 0;
    if (e && d - out.d[e - 1]! < 0.4) return -1;
    out.n++;
    out.x[e] = x;
    out.z[e] = z;
    // (headings run on without a turn round between two points)
    out.h[e] = e ? out.h[e - 1]! + Math.atan2(Math.sin(h - out.h[e - 1]!), Math.cos(h - out.h[e - 1]!)) : h;
    out.d[e] = d;
    out.link[e] = link;
    out.s[e] = s;
    return e;
  };
  let e = add(P[slot * 4]!, P[slot * 4 + 2]!, P[slot * 4 + 3]!, V.link[i]!, V.s[i]!);
  out.lane[e] = V.lane[i]!;
  out.lat[e] = V.lat[i]!;
  out.latIn[e] = V.latIn[i]!;
  out.prev[e] = V.prev[i]!;
  out.ent[e] = V.ent[i]!;
  if (t >= 0) {
    out.tx[e] = P[t * 4]!;
    out.tz[e] = P[t * 4 + 2]!;
    out.th[e] = P[t * 4 + 3]!;
  }
  for (let b = 0; b < T.count(i) && out.n < POINTS; b++) {
    const c = T.at(i, b);
    const f = c * CRUMB;
    e = add(T.f[f]!, T.f[f + 1]!, T.f[f + 2]!, T.k[c * 4]!, T.f[f + 3]!);
    if (e < 0) continue;
    out.lane[e] = T.k[c * 4 + 1]!;
    out.prev[e] = T.k[c * 4 + 2]!;
    out.ent[e] = T.k[c * 4 + 3]!;
    out.lat[e] = T.f[f + 4]!;
    out.latIn[e] = T.f[f + 5]!;
    if (t >= 0) {
      out.tx[e] = T.f[f + 6]!;
      out.tz[e] = T.f[f + 7]!;
      out.th[e] = T.f[f + 8]!;
    }
  }
  if (t >= 0) return; // (a lorry with a trailer: only where it has been)
  // straight back along its lane, as far beside the line as it stands
  e = out.n - 1;
  const l = out.link[e]!;
  const lat = out.lat[e]!;
  const back = V.len[i]! / 2;
  const s0 = out.s[e]!;
  path.point(l, s0 - back, lat, out.lane[e]!, out.latIn[e]!, 0, out.prev[e]!, -1, pt);
  const ex = out.x[e]! - pt[0]!;
  const ez = out.z[e]! - pt[2]!;
  const eh = Math.atan2(Math.sin(out.h[e]! - pt[3]!), Math.cos(out.h[e]! - pt[3]!));
  const off = Math.hypot(ex, ez);
  if (Math.abs(eh) > 0.3 || off > 3) return;
  const lane = out.lane[e]!;
  const ent = out.ent[e]!;
  let prev = out.prev[e]!;
  let latIn = out.latIn[e]!;
  let floor = 2 * back + 0.5;
  if (prev < 0) {
    // ... and over the junction into the street it must have come from
    prev = cameFrom(net, V, L, i, l);
    if (prev >= 0) latIn = path.laneLat(prev, Math.min(lane, L.lanes[prev]! - 1), L.length[prev]!);
  }
  if (prev >= 0) floor -= L.length[prev]!;
  for (let s = s0 - SYNTH_M; s > floor && out.n < POINTS; s -= SYNTH_M) {
    path.point(l, s - back, lat, lane, latIn, 0, prev, -1, pt);
    const over = s < 0;
    // (it stood beside its line there, just out of a parking space or changing lane: it swings back onto it)
    const t = Math.min(1, (s0 - s) / (SWING * off + 1));
    const f = 1 - t * t * (3 - 2 * t);
    const right = -ex * Math.sin(pt[3]!) + ez * Math.cos(pt[3]!);
    const h = pt[3]! + eh * f + Math.atan((right * 6 * t * (1 - t)) / (SWING * off + 1));
    e = add(pt[0]! + ex * f, pt[2]! + ez * f, h, over ? prev : l, over ? s + L.length[prev]! : s);
    if (e < 0) continue;
    out.lane[e] = over ? Math.min(lane, L.lanes[prev]! - 1) : lane;
    out.lat[e] = over ? latIn : lat;
    out.latIn[e] = over ? 0 : latIn;
    out.prev[e] = over || s - back > path.turnOut(l) ? -1 : prev;
    out.ent[e] = over ? -1 : ent;
  }
}

/** The link vehicle i drove before link l: the last street it remembers, else the straightest. */
function cameFrom(net: NetworkData, V: Vehicles, L: Links, i: number, l: number): number {
  const n = L.from[l]!;
  const last = V.been[i * MEMORY + ((V.beenAt[i]! + MEMORY - 1) % MEMORY)]!;
  let best = -1;
  let turn = 1.2;
  for (let k = L.inStart[n]!; k < L.inStart[n + 1]!; k++) {
    const m = L.inList[k]!;
    if (m === (l ^ 1) || !L.valid[m]) continue;
    if (m >> 1 === last) return m;
    const a = Math.abs(turnAngle(net, m, l));
    if (a < turn) {
      turn = a;
      best = m;
    }
  }
  return best;
}

/** The vehicles that back up for one jam, and their plans. */
export class Crew {
  n = 0;
  readonly i = new Int32Array(CREW);
  /** Whose way each clears: an index in here, -1 the way of the one let past. */
  readonly of = new Int32Array(CREW);
  readonly plan: Plan[] = Array.from({ length: CREW }, () => new Plan());

  /** Metres they back up in all. */
  get metres(): number {
    let m = 0;
    for (let q = 0; q < this.n; q++) m += this.plan[q]!.length;
    return m;
  }
}

export interface RetreatCtx {
  net: NetworkData;
  w: SimWorld;
  V: Vehicles;
  L: Links;
  path: TurnPath;
  trail: Trail;
  B: Bodies;
  bySlot: Int32Array;
  /** Vehicle i may be moved by a plan. */
  able: (i: number) => boolean;
}

/**
 * Vehicle y backs out of the way `way` of a body whl × whw, with whoever stands behind it backing out of its own;
 * false if there is no room to (`crew` holds who and how far). `not`: a vehicle that must not be asked to (the
 * one let past).
 */
export function retreat(
  c: RetreatCtx,
  y: number,
  way: Plan,
  whl: number,
  whw: number,
  not: number,
  crew: Crew,
): boolean {
  const { w, V, B } = c;
  crew.n = 1;
  crew.i[0] = y;
  crew.of[0] = -1;
  for (let q = 0; q < crew.n; q++) {
    const i = crew.i[q]!;
    const p = crew.plan[q]!;
    wayBack(w, c.net, V, c.L, c.path, c.trail, i, p);
    const hl = halfLen(V, i);
    const hw = halfWid(V, i);
    B.leave(w, V.slot[i]!, 1);
    // out of the way of the one let past, and each behind out of the way of the one before it
    const a = crew.of[q]!;
    const [of, ol, ow] =
      a >= 0 ? [crew.plan[a]!, halfLen(V, crew.i[a]!), halfWid(V, crew.i[a]!)] : [way, whl, whw];
    let end = -1;
    for (let e = 0; e < p.n; e++) {
      const x = p.x[e]!;
      const z = p.z[e]!;
      const h = p.h[e]!;
      if (e > 0) {
        for (;;) {
          let b = B.clash(x, z, h, hl, hw, REAR_M, p.x[0]!, p.z[0]!, p.h[0]!);
          if (b < 0 && p.trailer) {
            const [l, m] = [TRAILER.length / 2, TRAILER.width / 2];
            b = B.clash(p.tx[e]!, p.tz[e]!, p.th[e]!, l, m, REAR_M, p.tx[0]!, p.tz[0]!, p.th[0]!);
          }
          if (b < 0) break;
          // someone stands behind it: they back up first, if they can
          const f = B.parked[b] ? -1 : c.bySlot[B.slot[b]!]!;
          if (f < 0 || f === not || crew.n >= CREW || !c.able(f)) return false;
          crew.of[crew.n] = q;
          crew.i[crew.n++] = f;
          B.leave(w, V.slot[f]!, 1);
        }
      }
      if (inWay(of, ol, ow, x, z, h, hl, hw, q ? REAR_M : CLEAR_M)) continue;
      if (p.trailer) {
        const [l, m] = [TRAILER.length / 2, TRAILER.width / 2];
        if (inWay(of, ol, ow, p.tx[e]!, p.tz[e]!, p.th[e]!, l, m, CLEAR_M)) continue;
      }
      if (q && inWay(way, whl, whw, x, z, h, hl, hw, CLEAR_M)) continue;
      end = e;
      break;
    }
    if (end < 0) return false;
    p.n = end + 1;
  }
  return true;
}
