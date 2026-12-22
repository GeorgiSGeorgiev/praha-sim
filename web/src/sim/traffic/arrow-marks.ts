// Where the lane arrows are painted: in each lane that has some (movements.ts), before the stop line and
// once more further back on a longer approach. Rows for the renderer: [ax, az, bx, bz, deck height or
// null on the ground, arrow bits], a the tail and b the tip.
import type { NetworkData } from '../data/network';
import type { Junctions } from './junctions';
import { LANE_W, linkPoint, type Links } from './links';
import type { Movements } from './movements';

/** An arrow's length (m), and how far before the stop line the tips lie (m). */
const LENGTH_M = 5;
const BEFORE_M = [5, 28];

export function arrowMarks(net: NetworkData, L: Links, J: Junctions, M: Movements): (number | null)[][] {
  const out: (number | null)[][] = [];
  const a = new Float64Array(5);
  const b = new Float64Array(5);
  for (let l = 0; l < L.n; l++) {
    if (!L.valid[l] || !M.arrows[l]) continue;
    for (const before of BEFORE_M) {
      const s = L.length[l]! - J.stopBack[l]! - before;
      if (s < LENGTH_M + 1) break;
      for (let k = 0; k < L.lanes[l]!; k++) {
        const bits = (M.arrows[l]! >> (3 * k)) & 7;
        if (!bits) continue;
        const lat = L.offset0[l]! + k * LANE_W;
        linkPoint(net, L, l, s - LENGTH_M, lat, 0, a);
        linkPoint(net, L, l, s, lat, 0, b);
        const y = Number.isNaN(a[1]) || Number.isNaN(b[1]) ? null : (a[1]! + b[1]!) / 2;
        out.push([a[0]!, a[2]!, b[0]!, b[2]!, y, bits]);
      }
    }
  }
  return out;
}
