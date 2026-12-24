// Where a link runs: points, headings and lane offsets along it, and the level it lies on (split out of
// links.ts, which builds the links and passes these on).
import { EDGE_TUNNEL, type NetworkData } from '../data/network';
import type { Links } from './links';

export const LANE_W = 3.2;

/** True if the link runs in a tunnel (agents on it are drawn only in the x-ray view). */
export function linkTunnel(net: NetworkData, l: number): boolean {
  return (net.edgeFlags[l >> 1]! & EDGE_TUNNEL) !== 0;
}

/** Vertex flags (pack/sim_heights.py): on a bridge deck, under COVER_M of ground (pack/under.py). */
export const VF_DECK = 1;
export const VF_UNDER = 2;
/** On a deck high over the ground under it (pack/sim_heights.py V_HIGH). */
export const VF_HIGH = 16;
/** A street's own height beside an edge (pack/lane_level.py): no deck's end. */
export const VF_LEVEL = 32;

/**
 * The level (agents.ts LEVEL_*) of segment `i` (linkPoint's out[4]) of link l: underground where both
 * its vertices are (a tunnel's vertices near a mouth are not: the vehicle is still in the cutting; a
 * service road's are behind the ramp into a car park, pipeline pack/garages.py), else the surface.
 */
export function segLevel(net: NetworkData, l: number, i: number): number {
  const e = l >> 1;
  const a = net.vertStart[e]!;
  const p = a + Math.min(Math.max(i | 0, 0), Math.max(net.vertStart[e + 1]! - 2 - a, 0));
  const f = net.vflags[p]! & net.vflags[p + 1]!;
  return f & VF_UNDER ? 1 : 0;
}

/** 1 where both vertices of segment `i` of link l are on a high deck (VF_HIGH), else 0. */
export function segHigh(net: NetworkData, l: number, i: number): number {
  const e = l >> 1;
  const a = net.vertStart[e]!;
  const p = a + Math.min(Math.max(i | 0, 0), Math.max(net.vertStart[e + 1]! - 2 - a, 0));
  return net.vflags[p]! & net.vflags[p + 1]! & VF_HIGH ? 1 : 0;
}

/**
 * Output of linkPoint: x, y (NaN = drape), z, heading, segment index (cursor for the next call); with
 * room for a sixth, on a draped piece beside a deck the height of that deck's end, else NaN (nearDeck).
 */
export const POINT_LEN = 5;
export const NEAR_LEN = 6;
/** This far (m) from the last vertex with a height a draped point still knows it. */
const NEAR_DECK_M = 14;

/**
 * The height to give an agent (0: on the ground, protocol FLAG_DRAPE). A point whose way has a height at
 * one end only, as a turn off a bridge onto the embankment, lies on the ground, but where the ground drops
 * away beside the bridgehead it keeps the deck's height: cars fell onto the quay under Palackého most
 * (user 2026-12-24). The renderer, which knows the ground, chooses (agents/on-ground.ts).
 */
export function heightOf(pt: Float64Array): number {
  const y = pt[1]!;
  if (y === y) return y;
  const near = pt[5]!;
  return near === near ? near : 0;
}

/**
 * Point at distance s along link l, `lat` metres right of the centreline (lane offset). `hint` is
 * the edge segment index from the last call (vehicles move steadily, so the search is short).
 */
export function linkPoint(
  net: NetworkData,
  links: Links,
  l: number,
  s: number,
  lat: number,
  hint: number,
  out: Float64Array,
): void {
  const e = l >> 1;
  const rev = (l & 1) === 1;
  const a = net.vertStart[e]!;
  const segs = net.vertStart[e + 1]! - 1 - a;
  const vd = links.vd;
  const t = rev ? links.length[l]! - s : s; // distance from the edge's first vertex
  let i = Math.min(Math.max(hint | 0, 0), segs - 1);
  // a few steps from the hint (a moving vehicle is on the same or the next segment), else a binary
  // search: a random point (spawn tries) walked long edges from their first vertex
  for (let k = 0; k < 3 && i < segs - 1 && vd[a + i + 1]! < t; k++) i++;
  for (let k = 0; k < 3 && i > 0 && vd[a + i]! > t; k++) i--;
  if ((i < segs - 1 && vd[a + i + 1]! < t) || (i > 0 && vd[a + i]! > t)) {
    // the last segment whose start is at or before t
    let lo = 0;
    let hi = segs - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (vd[a + mid]! <= t) lo = mid;
      else hi = mid - 1;
    }
    i = lo;
  }
  const p = a + i;
  const len = vd[p + 1]! - vd[p]!;
  const f = len > 0 ? Math.min(Math.max((t - vd[p]!) / len, 0), 1) : 0;
  // Edge order throughout; travelling the edge backwards puts the lane on its left (−lat).
  const le = rev ? -lat : lat;
  const last = a + segs;
  // corners are rounded: within CORNER_M of an inner vertex the point follows a quadratic curve from
  // the lane line before the vertex, through its mitred corner, to the line after it, so the heading
  // turns smoothly instead of snapping at the vertex (a car's body pointed one way while it moved the
  // other until its heading caught up: it crabbed sideways at every bend)
  let k = -1;
  let r = 0;
  if (p > a && t - vd[p]! < CORNER_M) {
    k = p;
    r = Math.min(CORNER_M, len / 2, (vd[p]! - vd[p - 1]!) / 2);
    if (t - vd[p]! >= r) k = -1;
  }
  if (k < 0 && p + 1 < last && vd[p + 1]! - t < CORNER_M) {
    k = p + 1;
    r = Math.min(CORNER_M, len / 2, (vd[p + 2]! - vd[p + 1]!) / 2);
    if (vd[p + 1]! - t >= r) k = -1;
  }
  if (k >= 0 && r > 0.05) {
    lanePoint(net, links, k - 1, vd[k]! - r, le, c0);
    lanePoint(net, links, k, vd[k]! + r, le, c2);
    // the corner: the mitred vertex (the end mitre of the segment before it)
    const cx = net.vx[k]! + links.me[2 * (k - 1)]! * le;
    const cz = net.vz[k]! + links.me[2 * (k - 1) + 1]! * le;
    const u = Math.min(Math.max((t - (vd[k]! - r)) / (2 * r), 0), 1);
    const v = 1 - u;
    out[0] = v * v * c0[0]! + 2 * u * v * cx + u * u * c2[0]!;
    out[2] = v * v * c0[1]! + 2 * u * v * cz + u * u * c2[1]!;
    let hx = v * (cx - c0[0]!) + u * (c2[0]! - cx);
    let hz = v * (cz - c0[1]!) + u * (c2[1]! - cz);
    if (hx * hx + hz * hz < 1e-9) {
      hx = net.vx[p + 1]! - net.vx[p]!;
      hz = net.vz[p + 1]! - net.vz[p]!;
    }
    out[3] = rev ? Math.atan2(-hz, -hx) : Math.atan2(hz, hx);
  } else {
    lanePoint(net, links, p, t, le, c0);
    out[0] = c0[0]!;
    out[2] = c0[1]!;
    out[3] = rev ? links.hb[p]! : links.hf[p]!;
  }
  const y0 = net.vy[p]!;
  const y1 = net.vy[p + 1]!;
  out[1] = Number.isNaN(y0) || Number.isNaN(y1) ? NaN : y0 + (y1 - y0) * f;
  out[4] = i;
  if (out.length < NEAR_LEN) return;
  // (a tunnel's height is no use on the surface before it, nor a hill street's own farther down the hill)
  const near = !Number.isNaN(y0) ? p : !Number.isNaN(y1) ? p + 1 : -1;
  out[5] =
    near >= 0 && !(net.vflags[near]! & (VF_UNDER | VF_LEVEL)) && Math.abs(t - vd[near]!) < NEAR_DECK_M
      ? net.vy[near]!
      : NaN;
}

/**
 * Where linkPoint puts the point, for cheap tests (window zones): x in out[0], z in out[2], on the
 * mitred lane line without the corner curve (which keeps within a metre of it near vertices), no
 * heading or height.
 */
export function linkXZ(
  net: NetworkData,
  links: Links,
  l: number,
  s: number,
  lat: number,
  out: Float64Array,
): void {
  const e = l >> 1;
  const a = net.vertStart[e]!;
  const segs = net.vertStart[e + 1]! - 1 - a;
  const vd = links.vd;
  const t = (l & 1) === 1 ? links.length[l]! - s : s;
  let lo = 0;
  let hi = segs - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (vd[a + mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  lanePoint(net, links, a + lo, t, (l & 1) === 1 ? -lat : lat, c0);
  out[0] = c0[0]!;
  out[2] = c0[1]!;
}

/** Corners of a link's polyline are rounded over this far either side of the vertex (m). */
const CORNER_M = 3;
const c0 = new Float64Array(2);
const c2 = new Float64Array(2);

/** Unit right normal of segment q → q + 1 (edge order). */
export function segNormal(net: NetworkData, q: number, out: Float64Array): void {
  const dx = net.vx[q + 1]! - net.vx[q]!;
  const dz = net.vz[q + 1]! - net.vz[q]!;
  const d = Math.hypot(dx, dz) || 1;
  out[0] = -dz / d;
  out[1] = dx / d;
}

/**
 * The lane line `le` metres right of the edge's centreline (edge order) at distance t, on segment
 * q → q + 1: the centreline offset with mitred corners, each vertex moved along the bisector of its
 * two segments' normals (links.ms / links.me) and a point between two vertices interpolating their
 * offsets. It used to be offset by its own segment's normal, so an off-centre lane jumped sideways
 * (outer side) or backwards (inner side) at every vertex. Out: x, z.
 */
function lanePoint(
  net: NetworkData,
  links: Links,
  q: number,
  t: number,
  le: number,
  out: Float64Array,
): void {
  const vd = links.vd;
  const len = vd[q + 1]! - vd[q]!;
  const f = len > 0 ? Math.min(Math.max((t - vd[q]!) / len, 0), 1) : 0;
  const dx = net.vx[q + 1]! - net.vx[q]!;
  const dz = net.vz[q + 1]! - net.vz[q]!;
  const sx = net.vx[q]! + links.ms[2 * q]! * le;
  const sz = net.vz[q]! + links.ms[2 * q + 1]! * le;
  const tx = net.vx[q + 1]! + links.me[2 * q]! * le;
  const tz = net.vz[q + 1]! + links.me[2 * q + 1]! * le;
  if ((tx - sx) * dx + (tz - sz) * dz > 0) {
    out[0] = sx + (tx - sx) * f;
    out[1] = sz + (tz - sz) * f;
  } else {
    // the inner side of a bend tighter than the offset: the lane line folds back on itself here, so
    // the point stays put (at the fold's middle) instead of running backwards
    out[0] = (sx + tx) / 2;
    out[1] = (sz + tz) / 2;
  }
}

/**
 * Offset direction at a vertex for a lane `lat` = 1 to the right (edge order): the mitre of the
 * travelled segment's unit normal (nx, nz) and the normal of the neighbouring segment o → o + 1
 * (o = -1: none, an end of the edge, which keeps the normal). Very sharp corners are capped (the mitre
 * grows as 1 / cos(half angle)).
 */
export function mitre(net: NetworkData, o: number, nx: number, nz: number, out: Float64Array): void {
  out[0] = nx;
  out[1] = nz;
  if (o < 0) return;
  const ddx = net.vx[o + 1]! - net.vx[o]!;
  const ddz = net.vz[o + 1]! - net.vz[o]!;
  const d = Math.hypot(ddx, ddz);
  if (d < 1e-6) return;
  const ox = -ddz / d;
  const oz = ddx / d;
  const den = Math.max(1 + nx * ox + nz * oz, 0.5);
  out[0] = (nx + ox) / den;
  out[1] = (nz + oz) / den;
}
