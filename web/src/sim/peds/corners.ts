// Round a corner in one go. The walkways of a street lie beside its line: on the inside of a corner the one
// ends past the corner and the next begins before it, and people walked up to the end, back to the beginning
// and on again (user 2026-12-24: "back and forth"). They leave the one and take up the next where the two meet.
import { WALK, type PedData } from '../data/peds';
import { linkPoint, type Links } from '../traffic/links';
import { zebraLat } from './crossing-wait';
import type { Walkers } from './walkers';

/** At most this much is cut off either walkway (m); a street that goes nearly straight on needs none. */
export const CORNER_M = 12;
const BEND = 0.25;
const SHARE = 0.92;

const a = new Float64Array(5);
const b = new Float64Array(5);

function lat(d: PedData, P: Walkers, i: number, e: number, sign: number): number {
  const w = d.width[e]!;
  return d.side[e]! * sign + (d.net.edgeCls[e] === WALK.crossing ? zebraLat(P.off[i]!, w) : P.off[i]! * w);
}

/** Person i goes from link l to n, on side `sign` there: how much of both they leave out (P.cutA, P.cutB). */
export function corner(
  d: PedData,
  L: Links,
  P: Walkers,
  i: number,
  l: number,
  n: number,
  sign: number,
): void {
  P.cutOf[i] = l + 1;
  P.cutTo[i] = n;
  P.cutA[i] = 0;
  P.cutB[i] = 0;
  linkPoint(d.net, L, l, L.length[l]!, lat(d, P, i, l >> 1, P.sign[i]!), 0, a);
  linkPoint(d.net, L, n, 0, lat(d, P, i, n >> 1, sign), 0, b);
  const [cA, sA, cB, sB] = [Math.cos(a[3]!), Math.sin(a[3]!), Math.cos(b[3]!), Math.sin(b[3]!)];
  const cross = cA * sB - sA * cB;
  if (Math.abs(cross) < BEND) return;
  const dx = b[0]! - a[0]!;
  const dz = b[2]! - a[2]!;
  const t = (dx * sB - dz * cB) / cross;
  const u = (dx * sA - dz * cA) / cross;
  if (t < 0) P.cutA[i] = Math.min(-t, CORNER_M, L.length[l]! * SHARE);
  if (u > 0) P.cutB[i] = Math.min(u, CORNER_M, L.length[n]! * SHARE);
}
