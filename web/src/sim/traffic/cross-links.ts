// Car links a line on the ground crosses (a pedestrian crossing, set-up only): which roads a signalled
// crossing must hold, and where a stop line lies before a zebra.
import type { NetworkData } from '../data/network';
import { GRID, type Links } from './links';

/** A link running within about 20° of the line runs along it: not crossed. */
const SIN_MIN = 0.34;

/**
 * Calls cb(l, s, sin) for every valid link the segment a → b crosses: s metres from the link's start,
 * sin of the angle between them.
 */
export function crossedLinks(
  net: NetworkData,
  L: Links,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cb: (l: number, s: number, sin: number) => void,
): void {
  const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - L.minX) / GRID));
  const c1 = Math.min(L.cols - 1, Math.floor((Math.max(ax, bx) - L.minX) / GRID));
  const r0 = Math.max(0, Math.floor((Math.min(az, bz) - L.minZ) / GRID));
  const r1 = Math.min(L.rows - 1, Math.floor((Math.max(az, bz) - L.minZ) / GRID));
  const rx = bx - ax;
  const rz = bz - az;
  const rl = Math.hypot(rx, rz) || 1;
  const done: number[] = [];
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      const cell = r * L.cols + c;
      for (let k = L.gridStart[cell]!; k < L.gridStart[cell + 1]!; k++) {
        const e = L.gridList[k]! >> 1;
        if (done.includes(e)) continue;
        done.push(e);
        for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]! - 1; v++) {
          const px = net.vx[v]!;
          const pz = net.vz[v]!;
          const sx = net.vx[v + 1]! - px;
          const sz = net.vz[v + 1]! - pz;
          const den = rx * sz - rz * sx;
          const sin = Math.abs(den) / (rl * (Math.hypot(sx, sz) || 1));
          if (sin < SIN_MIN) continue;
          const t = ((px - ax) * sz - (pz - az) * sx) / den;
          const u = ((px - ax) * rz - (pz - az) * rx) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          const s = L.vd[v]! + u * Math.hypot(sx, sz);
          const len = L.length[2 * e] || L.length[2 * e + 1]!;
          if (L.valid[2 * e]) cb(2 * e, s, sin);
          if (L.valid[2 * e + 1]) cb(2 * e + 1, len - s, sin);
          break;
        }
      }
    }
}
