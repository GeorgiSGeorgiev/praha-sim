// Turn choice at the end of a link (split out of traffic/window.ts).
import type { NetworkData } from '../data/network';
import type { Demand } from './demand';
import { type Junctions, linkDir } from './junctions';
import type { Links } from './links';
import type { Loops } from './loops';

/** chooseNext's answer for "leave the network here" (vehicles keep -1 for "not chosen yet"). */
export const SINK = -2;

/** A turn sharper than this (cosine of the angle between the ways in and out: 150°) doubles back. */
const DOUBLE_BACK_COS = -0.866;
/**
 * From a street, a service road counts this share of its flow: nobody cuts through a hotel's forecourt or
 * a passage (user 2026-12-22, by Těšnov: cars and lorries went round and round through a building there).
 */
const SERVICE = 9;
const SERVICE_SHARE = 0.06;
/** A way through a junction that hardly anybody goes on from keeps this share (it may be the only one). */
const LEAST_ON = 0.005;
/** So many links inside a junction are looked through. */
const DEEP = 3;

/** The share of its flow a turn from l onto m counts with, by what kind of road it is. */
function roadShare(L: Links, l: number, m: number): number {
  return L.cls[m] === SERVICE && L.cls[l] !== SERVICE ? SERVICE_SHARE : 1;
}

const a = new Float64Array(2);
const b = new Float64Array(2);

/** Turning from link l onto m doubles back the way it came: a U-turn, forbidden at most Prague junctions. */
export function doublesBack(net: NetworkData, l: number, m: number): boolean {
  if (m === (l ^ 1)) return true;
  linkDir(net, l, true, a);
  linkDir(net, m, false, b);
  return a[0]! * b[0]! + a[1]! * b[1]! < DOUBLE_BACK_COS;
}

/** m goes back the way `from` came, or round the corner to where it began. */
function leadsBack(net: NetworkData, L: Links, from: number, m: number): boolean {
  return L.to[m] === L.from[from] || doublesBack(net, from, m);
}

/** Some way on from the end of `at` (through the junction's inner links) does not double back on `from`. */
export function goesOn(net: NetworkData, L: Links, J: Junctions, from: number, at: number): boolean {
  return shareOn(net, L, J, null, 0, from, at) > 0;
}

/**
 * The share of the traffic at the end of `at`, inside a junction, that goes on from there rather than back the way
 * `from` came: straight back, or round to where it drove in. (Half of those who came from the west to Na Příkopě
 * took a short link that nearly all use the other way, turned by 145 degrees and stood there: M9 round 1.)
 */
function shareOn(
  net: NetworkData,
  L: Links,
  J: Junctions,
  demand: Demand | null,
  hour: number,
  from: number,
  at: number,
  depth = DEEP,
): number {
  const node = L.to[at]!;
  if (node === L.to[from] && (at !== from || depth < DEEP)) return 0;
  let all = 0;
  let on = 0;
  for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
    const m = L.outList[k]!;
    if (m === (at ^ 1)) continue;
    const wgt = demand ? demand.turnWeight(m, hour) * roadShare(L, from, m) : 1;
    all += wgt;
    if (m === (from ^ 1) || wgt <= 0) continue;
    if (!J.internal(m)) on += leadsBack(net, L, from, m) ? 0 : wgt;
    else on += depth <= 0 ? wgt : wgt * shareOn(net, L, J, demand, hour, from, m, depth - 1);
  }
  return all > 0 ? on / all : 0;
}

/** What turn l → m counts at the hour: the flow of m, of its kind of road, and of those that go on from it. */
function weight(
  net: NetworkData,
  L: Links,
  J: Junctions | null,
  demand: Demand,
  hour: number,
  l: number,
  m: number,
  from: number,
  loops: Loops | null,
): number {
  const w = demand.turnWeight(m, hour) * roadShare(L, l, m) * (loops ? loops.share(m) : 1);
  if (!J || w <= 0 || !J.internal(m)) return w;
  return w * Math.max(LEAST_ON, shareOn(net, L, J, demand, hour, from >= 0 ? from : l, m));
}

/**
 * Going from l onto m doubles back, at this node or through the junction as a whole: `from` is the link
 * the vehicle came into it by (-1: l itself). A junction of two carriageways is several nodes, and a turn
 * back made of two left turns over the short link between them was seen at neither (user 2026-12-22).
 */
export function turnsBack(
  net: NetworkData,
  L: Links,
  J: Junctions | null,
  l: number,
  m: number,
  from: number,
): boolean {
  if (doublesBack(net, l, m)) return true;
  if (!J) return false;
  const e = from >= 0 ? from : l;
  return J.internal(m) ? !goesOn(net, L, J, e, m) : leadsBack(net, L, e, m);
}

/**
 * The next link at the end of l among those whose access bits miss `fb`, weighted by the hour's turn
 * flows; dead ends only when there is no other way on; SINK when there is none (window.ts chooseNext).
 */
/** Where a choice takes its chance from: the world, or a driver of their own mind (Mind). */
export interface Chance {
  rng: { next(): number };
}

/**
 * What driver `id` thinks at the end of link l: always the same there, so where a car will go can be told in
 * advance (profile.ts), while over all cars the streets get the shares they should.
 */
export class Mind implements Chance {
  readonly rng = this;
  private a = 0;

  at(id: number, l: number): this {
    this.a = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(l + 1, 0xc2b2ae35);
    return this;
  }

  next(): number {
    this.a = (this.a + 0x6d2b79f5) | 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

export function pickTurn(
  w: Chance,
  net: NetworkData,
  L: Links,
  demand: Demand,
  dead: Uint8Array,
  l: number,
  hour: number,
  fb: number,
  from = -1,
  J: Junctions | null = null,
  back = false,
  /** What its driver remembers of the way so far (loops.ts). */
  loops: Loops | null = null,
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
    if (!back && turnsBack(net, L, J, l, m, from)) {
      skipped = true;
      continue;
    }
    const wgt = weight(net, L, J, demand, hour, l, m, from, loops);
    total += wgt;
    if (!dead[m]) {
      open += wgt;
      openN++;
    }
  }
  if (skipped && open <= 0) return pickTurn(w, net, L, demand, dead, l, hour, fb, from, J, true, loops);
  // the only weighted ways on are closed (closures, scenes), but others are open: one of those, evenly
  // (cars drove into a closed street because the streets around it carried no flow at this hour)
  if (open <= 0 && openN > 0 && total > 0) {
    let r = Math.floor(w.rng.next() * openN);
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (l ^ 1) || (fb && acc![m >> 1]! & fb) || dead[m]) continue;
      if (!back && turnsBack(net, L, J, l, m, from)) continue;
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
    if (!back && turnsBack(net, L, J, l, m, from)) continue;
    r -= weight(net, L, J, demand, hour, l, m, from, loops);
    if (r <= 0) return m;
  }
  return SINK;
}
