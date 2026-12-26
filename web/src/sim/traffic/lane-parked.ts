// Parking spaces that lie in a lane of another street (M9): a side street meeting its neighbour at a flat angle, a
// dual carriageway drawn close together. The kerb of one is the lane of the other there, so nobody parks on it (a
// parked car stood 1.6 m deep in the traffic at (873, -3357) for the whole run).
import type { NetworkData } from '../data/network';
import { heightOf, LANE_W, linkPoint } from './link-geometry';
import type { Links } from './links';
import type { Parking } from './parking';

const CELL_M = 8;
/** Every lane is looked at each so many metres. */
const STEP_M = 2;
/** From the middle of a parked car: a lane's middle line this near means its cars touch it (m). */
const NEAR_LONG = 2.7;
const NEAR_SIDE = 1.6;
/** On another level (m): a street above or below. */
const LEVEL_M = 3;

/** Marks in `bad` the spaces (x, z, y, heading; edge[k] its own street) a lane of another street runs over. */
function inLanes(
  net: NetworkData,
  L: Links,
  at: ArrayLike<number>,
  edge: ArrayLike<number>,
  bad: Uint8Array,
): void {
  const key = (i: number, j: number): number => (i + 32768) * 65536 + (j + 32768);
  const cells = new Map<number, number[]>();
  for (let k = 0; k < edge.length; k++) {
    const [i, j] = [Math.floor(at[4 * k]! / CELL_M), Math.floor(at[4 * k + 1]! / CELL_M)];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const list = cells.get(key(i + di, j + dj));
        if (list) list.push(k);
        else cells.set(key(i + di, j + dj), [k]);
      }
  }
  const pt = new Float64Array(6);
  for (let l = 0; l < L.n; l++) {
    if (!L.valid[l]) continue;
    for (let lane = 0; lane < L.lanes[l]!; lane++) {
      const lat = L.offset0[l]! + lane * LANE_W;
      for (let s = 0; s <= L.length[l]!; s += STEP_M) {
        linkPoint(net, L, l, s, lat, 0, pt);
        const list = cells.get(key(Math.floor(pt[0]! / CELL_M), Math.floor(pt[2]! / CELL_M)));
        if (!list) continue;
        for (const k of list) {
          if (bad[k] || edge[k] === l >> 1) continue;
          const dx = pt[0]! - at[4 * k]!;
          const dz = pt[2]! - at[4 * k + 1]!;
          const h = at[4 * k + 3]!;
          if (Math.abs(dx * Math.cos(h) + dz * Math.sin(h)) > NEAR_LONG) continue;
          if (Math.abs(dz * Math.cos(h) - dx * Math.sin(h)) > NEAR_SIDE) continue;
          if (Math.abs(heightOf(pt) - at[4 * k + 2]!) > LEVEL_M) continue;
          bad[k] = 1;
        }
      }
    }
  }
}

/** Takes the spaces that lie in another street's lane out of use; how many. */
export function clearLanes(net: NetworkData, L: Links, parking: Parking): number {
  const at: number[] = [];
  const edge: number[] = [];
  parking.takeOut(null, (x, z, h, y, l) => {
    at.push(x, z, y, h);
    edge.push(l >> 1);
    return false;
  });
  const bad = new Uint8Array(edge.length);
  inLanes(net, L, at, edge, bad);
  let k = 0;
  return parking.takeOut(null, () => bad[k++] === 1);
}
