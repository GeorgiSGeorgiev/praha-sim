// Roundabouts (M9 round 1, traffic step 4b), after the Czech rules: traffic in the ring goes on, whoever comes gives
// way to it (a give-way sign at every entry), indicators only on the way out. Which streets make up a ring is in the
// map data (ACC_ROUND). Each entry is a junction of its own (junctions.ts), its gaps are judged by right-of-way.ts;
// here is what concerns the ring as a whole: how fast one drives round it, and whether there is room for one more.
import { ACC_ROUND, type NetworkData } from '../data/network';
import type { Links } from './links';
import type { Vehicles } from './vehicles';

export interface Ring {
  readonly links: readonly number[];
  /** Once round (m). */
  readonly metres: number;
  /** ... of which tram rails cross so many, where nobody may stand (track-crossings.ts). */
  rails: number;
  /** Lanes all the way round. */
  readonly lanes: number;
}

/** Drivers take a curve at up to this sideways acceleration (m/s²), and a tiny ring at this speed (m/s). */
const SIDE_A = 2.2;
const LEAST_V = 3.5;
/** Slowing for the ring on the way to it (m/s²). */
const EASE_B = 1.5;
/** Of the ring's length at most this share is filled: beyond it, it could lock. */
const FILL = 0.75;
/** Room before each vehicle in it (m). */
const BETWEEN_M = 2;
/** Where the one ahead is counts as it will be when the one asking has got there (s): one that drives, one that creeps. */
const ON_S = 4;
const SOON_S = 1.5;
const MOVES_V = 1;

type Net = Pick<NetworkData, 'access'>;
type Graph = Pick<
  Links,
  'n' | 'valid' | 'from' | 'to' | 'length' | 'lanes' | 'speed' | 'inStart' | 'inList' | 'outStart' | 'outList'
>;

/** The rings; per link which one it belongs to (-1 none). The links' speeds become what the curve allows. */
export function findRings(net: Net, L: Graph): { rings: Ring[]; round: Int16Array } {
  const round = new Int16Array(L.n).fill(-1);
  const rings: Ring[] = [];
  const acc = net.access;
  if (!acc) return { rings, round };
  const is = (l: number): boolean => L.valid[l] === 1 && (acc[l >> 1]! & ACC_ROUND) !== 0 && !L.valid[l ^ 1];
  for (let l0 = 0; l0 < L.n; l0++) {
    if (round[l0]! >= 0 || !is(l0)) continue;
    // once round: from each link the next of the ring, until it closes
    const links = [l0];
    for (let l = l0; links.length < 64;) {
      let next = -1;
      for (let k = L.outStart[L.to[l]!]!; k < L.outStart[L.to[l]! + 1]!; k++)
        if (is(L.outList[k]!)) next = L.outList[k]!;
      if (next < 0 || next === l0) break;
      links.push((l = next));
    }
    if (L.to[links[links.length - 1]!] !== L.from[l0]) continue; // (cut off by the edge of the area, or open)
    let metres = 0;
    let lanes = 9;
    for (const l of links) {
      metres += L.length[l]!;
      lanes = Math.min(lanes, L.lanes[l]!);
      round[l] = rings.length;
    }
    const v = Math.max(LEAST_V, Math.sqrt((SIDE_A * metres) / (2 * Math.PI)));
    for (const l of links) L.speed[l] = Math.min(L.speed[l]!, v);
    rings.push({ links, metres, rails: 0, lanes });
  }
  return { rings, round };
}

/** The way on round the ring from its link l (-1: l is in none). */
export function onRound(L: Links, l: number): number {
  if (L.round[l]! < 0) return -1;
  for (let k = L.outStart[L.to[l]!]!; k < L.outStart[L.to[l]! + 1]!; k++)
    if (L.round[L.outList[k]!]! >= 0) return L.outList[k]!;
  return -1;
}

/** Link l leads into a ring by n. */
export function entersRing(L: Links, l: number, n: number): boolean {
  return n >= 0 && L.round[n]! >= 0 && L.round[l]! < 0;
}

/** How fast a car drives `d` metres before the ring link n (m/s). */
export function easeInto(L: Links, n: number, d: number): number {
  return Math.sqrt(L.speed[n]! ** 2 + 2 * EASE_B * Math.max(d, 0));
}

/** Who waited this long (s) at a crawling roundabout asks to be let in; an ask not repeated in ASKED_S is over. */
const ZIP_WAIT_S = 6;
const ASKED_S = 1;
/** Who waited this long (s) is let in also where the ring runs well: no entry waits for ever beside a stream of cars. */
export const LONG_WAIT_S = 30;
/** The ring is slow below this share of its speed; one in it lets another in when it comes slower than that and can stop gently. */
export const ZIP_SLOW = 0.75;
/** Fuller than this, nobody is let in on top: the ring first has to empty by its ways out. */
export const ZIP_FILL = 0.45;

/**
 * The zip rule, for each entry by its junction: one at the entry that has waited asks, the next one in the ring that
 * crawls or stands holds back for it, and then the ring goes on before the next one asks.
 */
export class Zip {
  private readonly who: Int32Array;
  private readonly at: Float64Array;
  private readonly ringDue: Uint8Array;

  constructor(junctions: number) {
    this.who = new Int32Array(junctions).fill(-1);
    this.at = new Float64Array(junctions).fill(-ASKED_S);
    this.ringDue = new Uint8Array(junctions);
  }

  /** Vehicle i, first at an entry of junction c for `waited` seconds, asks. True: it is its turn. */
  ask(c: number, i: number, waited: number, t: number): boolean {
    if (waited < ZIP_WAIT_S || this.ringDue[c]) return false;
    if (this.who[c] !== i && t - this.at[c]! < ASKED_S) return false;
    this.who[c] = i;
    this.at[c] = t;
    return true;
  }

  /** Whom the ring lets in at junction c now (-1 nobody). */
  letIn(c: number, t: number): number {
    return t - this.at[c]! < ASKED_S ? this.who[c]! : -1;
  }

  /** One drove into (`onto` the ring from outside) or on past junction c. */
  passed(c: number, came: boolean): void {
    this.ringDue[c] = came ? 1 : 0;
    if (came) this.at[c] = -ASKED_S;
  }
}

/** The vehicle last found to leave no room (index, -1 none), and how full the ring would be with the one asking. */
export let fullBy = -1;
export let fill = 0;

/**
 * There is room in the ring for vehicle i, coming in by link n in `lane`: its whole length behind whoever stands or
 * creeps ahead of it, and the ring as a whole does not fill up
 * (`inside`: it is in it already).
 */
export function roomInRing(
  L: Links,
  V: Vehicles,
  i: number,
  n: number,
  lane: number,
  inside = false,
): boolean {
  const ring = L.rings[L.round[n]!]!;
  const need = V.len[i]! + BETWEEN_M;
  fullBy = -1;
  let used = need;
  for (const l of ring.links)
    for (let r = V.laneStart[L.laneBase[l]!]!; r < V.laneStart[L.laneBase[l]! + L.lanes[l]!]!; r++)
      used += V.len[V.order[r]!]! + BETWEEN_M;
  fill = used / ((ring.metres - ring.rails) * ring.lanes);
  if (!inside && used > need && fill > FILL) return false;
  let room = 0;
  for (let l = n; room < need;) {
    const key = L.laneBase[l]! + Math.min(lane, L.lanes[l]! - 1);
    if (V.laneStart[key + 1]! > V.laneStart[key]!) {
      const j = V.order[V.laneStart[key]!]!;
      if (
        V.link[j] === l &&
        room + V.s[j]! - V.len[j]! + V.v[j]! * (V.v[j]! < MOVES_V ? SOON_S : ON_S) < need
      ) {
        fullBy = j;
        return false;
      }
      break;
    }
    room += L.length[l]!;
    l = onRound(L, l);
    if (l < 0 || l === n) break;
  }
  return true;
}
