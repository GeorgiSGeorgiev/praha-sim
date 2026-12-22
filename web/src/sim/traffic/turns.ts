// Turn choice at the end of a link (split out of traffic/window.ts).
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import type { Demand } from './demand';
import { linkDir } from './junctions';
import type { Links } from './links';

/** chooseNext's answer for "leave the network here" (vehicles keep -1 for "not chosen yet"). */
export const SINK = -2;

/** A turn sharper than this (cosine of the angle between the ways in and out: 150°) doubles back. */
const DOUBLE_BACK_COS = -0.866;
const a = new Float64Array(2);
const b = new Float64Array(2);

/** Turning from link l onto m doubles back the way it came: a U-turn, forbidden at most Prague junctions. */
export function doublesBack(net: NetworkData, l: number, m: number): boolean {
  if (m === (l ^ 1)) return true;
  linkDir(net, l, true, a);
  linkDir(net, m, false, b);
  return a[0]! * b[0]! + a[1]! * b[1]! < DOUBLE_BACK_COS;
}

/**
 * The next link at the end of l among those whose access bits miss `fb`, weighted by the hour's turn
 * flows; dead ends only when there is no other way on; SINK when there is none (window.ts chooseNext).
 */
export function pickTurn(
  w: SimWorld,
  net: NetworkData,
  L: Links,
  demand: Demand,
  dead: Uint8Array,
  l: number,
  hour: number,
  fb: number,
  back = false,
): number {
  const acc = net.access;
  const node = L.to[l]!;
  // streets that end in a dead end are taken only when there is no other way on: cars drove into
  // them and stood at the end with a queue behind (user 2026-12-09)
  let total = 0;
  let open = 0;
  let openN = 0;
  let skipped = false;
  for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
    const m = L.outList[k]!;
    if (m === (l ^ 1) || (fb && acc![m >> 1]! & fb)) continue;
    // a street that doubles back (the other carriageway, a hairpin) only when nothing else goes on
    if (!back && doublesBack(net, l, m)) {
      skipped = true;
      continue;
    }
    const wgt = demand.turnWeight(m, hour);
    total += wgt;
    if (!dead[m]) {
      open += wgt;
      openN++;
    }
  }
  if (skipped && open <= 0) return pickTurn(w, net, L, demand, dead, l, hour, fb, true);
  // the only weighted ways on are closed (closures, scenes), but others are open: one of those, evenly
  // (cars drove into a closed street because the streets around it carried no flow at this hour)
  if (open <= 0 && openN > 0 && total > 0) {
    let r = Math.floor(w.rng.next() * openN);
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (l ^ 1) || (fb && acc![m >> 1]! & fb) || dead[m]) continue;
      if (!back && doublesBack(net, l, m)) continue;
      if (r-- === 0) return m;
    }
  }
  if (total <= 0) {
    // dead end: the vehicle leaves there (a garage, a yard, a car park). Before 2026-12-03 bigger
    // roads turned back on the spot, which looked like cars reversing (user item 7).
    return SINK;
  }
  const skipDead = open > 0;
  let r = w.rng.next() * (skipDead ? open : total);
  for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
    const m = L.outList[k]!;
    if (m === (l ^ 1) || (skipDead && dead[m]) || (fb && acc![m >> 1]! & fb)) continue;
    if (!back && doublesBack(net, l, m)) continue;
    r -= demand.turnWeight(m, hour);
    if (r <= 0) return m;
  }
  return SINK;
}
