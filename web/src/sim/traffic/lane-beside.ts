// Where the car lane that runs against a heading lies beside a point: the bus lines keep clear of it
// (transit/bus-line.ts), which drove into it wherever their shape lay off the street's own line.
import type { NetworkData } from '../data/network';
import { GRID, LANE_W, type Links } from './links';

/** Within this of a link's ends its lanes bend into the junction (m). */
const END_M = 9;
const AGAINST_COS = -0.9;
/** Looked for this far to both sides (m). */
const FAR_M = 6;

/** How far right of a vehicle at (x, z) heading h the middle of the nearest car lane against it lies (m); NaN: none. */
export function laneAgainst(net: NetworkData, L: Links, x: number, z: number, h: number): number {
  const [hx, hz] = [Math.cos(h), Math.sin(h)];
  const [c0, c1] = [Math.floor((x - L.minX - FAR_M) / GRID), Math.floor((x - L.minX + FAR_M) / GRID)];
  const [r0, r1] = [Math.floor((z - L.minZ - FAR_M) / GRID), Math.floor((z - L.minZ + FAR_M) / GRID)];
  let best = NaN;
  for (let rr = Math.max(0, r0); rr <= Math.min(L.rows - 1, r1); rr++)
    for (let cc = Math.max(0, c0); cc <= Math.min(L.cols - 1, c1); cc++) {
      const cell = rr * L.cols + cc;
      for (let k = L.gridStart[cell]!; k < L.gridStart[cell + 1]!; k++) {
        const l = L.gridList[k]!;
        if (!L.valid[l]) continue;
        const e = l >> 1;
        const [a, b] = [net.vertStart[e]!, net.vertStart[e + 1]!];
        const way = l & 1 ? -1 : 1;
        const wide = FAR_M + (L.offset0[l]! > 0 ? L.offset0[l]! : 0) + L.lanes[l]! * LANE_W;
        for (let v = a; v < b - 1; v++) {
          const ax = net.vx[v]!;
          const az = net.vz[v]!;
          const bx = net.vx[v + 1]!;
          const bz = net.vz[v + 1]!;
          const sx = bx - ax;
          const sz = bz - az;
          if (way * (sx * hx + sz * hz) >= 0) continue;
          if ((ax < bx ? ax : bx) > x + wide || (ax > bx ? ax : bx) < x - wide) continue;
          if ((az < bz ? az : bz) > z + wide || (az > bz ? az : bz) < z - wide) continue;
          const len = Math.sqrt(sx * sx + sz * sz) || 1;
          if ((way * (sx * hx + sz * hz)) / len > AGAINST_COS) continue;
          const [ex, ez] = [x - ax, z - az];
          const u = (ex * sx + ez * sz) / len;
          if (u < 0 || u > len) continue;
          let from = u;
          for (let q = a; q < v; q++)
            from += Math.hypot(net.vx[q + 1]! - net.vx[q]!, net.vz[q + 1]! - net.vz[q]!);
          if (from < END_M || from > net.length[e]! - END_M) continue;
          // how far right of the street's line, as the lane runs, the point lies
          const at = (way * (sx * ez - sz * ex)) / len;
          for (let n = 0; n < L.lanes[l]!; n++) {
            // (right of the lane's heading is left of the vehicle's)
            const right = at - (L.offset0[l]! + n * LANE_W);
            if (!(Math.abs(right) >= Math.abs(best)) && Math.abs(right) < FAR_M) best = right;
          }
        }
      }
    }
  return best;
}
