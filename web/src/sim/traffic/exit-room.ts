// Junctions and zebras stay clear (M9 round 1, traffic step 5). A car goes into a junction only if it can stand behind
// it with its whole length: beyond the crossing street, and beyond the zebra at the way out. What others have been
// granted into the same lane counts as taken already. (The old check wanted room from the middle of the junction on,
// so the last one stood with its tail across the crossing street.) And in a queue one stops before a zebra in the
// street unless there is room behind it; a few drivers misjudge that.
import type { NetworkData } from '../data/network';
import type { PedData } from '../data/peds';
import { WALK } from '../data/peds';
import { crossedLinks } from './cross-links';
import { boxBlock } from './entry';
import { nature } from './grants';
import { IDM } from './idm';
import type { Junctions } from './junctions';
import type { Links } from './links';
import { targetLane } from './merge';
import type { Move } from './moves';
import type { StepCtx } from './stepper';
import { ZebraPeople } from './zebra-people';

/** Half of a zebra's width along the street (m), and how far before it one stops. */
const ZEBRA_HALF_M = 2.2;
const BEFORE_M = 0.6;
/** A junction this near a zebra (m): people who go round a car there keep out of it. */
const SIDE_M = 20;
/** A zebra that begins this near the junction a car comes from belongs to the way out of it (m). */
const EXIT_M = 7;
/** The way out of a junction ends at most this far on (m), and where nothing is known this far. */
const EXIT_MOST_M = 14;
const EXIT_LEAST_M = 4;
/** Somebody ahead faster than this (m/s) drives on for so many seconds, if there is room. */
const MOVES_V = 1;
const ON_S = 4;
/** Somebody slower than this (m/s) in the middle of a junction is in the way. */
const STANDS_V = 2;
/** Share of drivers who misjudge the room behind a zebra. */
const MISJUDGE = 0.06;
/** Settled while braking for it takes this much (m/s²), and a little before (m). */
const SETTLE_B = 1.8;
const SETTLE_M = 5;

/**
 * Where the rear of vehicle j, the last in its lane, will be when somebody who sets off for the place behind it gets
 * there (m along its link): one on the move drives on, but no further than up to the one before it, or to its stop line.
 */
export function rearSoon(c: StepCtx, j: number): number {
  const { V, L } = c;
  const rear = V.s[j]! - V.len[j]!;
  const v = V.v[j]!;
  if (v < MOVES_V) return rear;
  const l = V.link[j]!;
  const r = V.rank[j]! + 1;
  const k = r < V.live ? V.order[r]! : -1;
  const ahead =
    k >= 0 && V.link[k] === l && V.lane[k] === V.lane[j]
      ? V.s[k]! - V.len[k]! - IDM.s0
      : L.length[l]! - (c.J.isJunction[L.to[l]!] ? c.J.stopBack[l]! : 0);
  return rear + Math.min(v * ON_S, Math.max(ahead - V.s[j]!, 0));
}

/** How far along link l there is room for vehicle i: to the one ahead, j, or (-1: it is the first) to the last on the next. */
export function roomAlong(c: StepCtx, i: number, l: number, j: number): number {
  const { V, L } = c;
  let off = 0;
  roomBy.slot = -1;
  if (j < 0) {
    const n = V.next[i]!;
    if (n < 0) return Infinity;
    const nk = L.laneBase[n]! + targetLane(c.net, L, c.J, l, n, V.lane[i]!);
    if (V.laneEnd[nk]! === V.laneStart[nk]!) return Infinity;
    j = V.order[V.laneStart[nk]!]!;
    if (V.link[j] !== n) return Infinity;
    off = L.length[l]!;
  }
  roomBy.slot = V.slot[j]!;
  return off + rearSoon(c, j);
}
/** The agent slot of whom `roomAlong` found last (-1 nobody). */
export const roomBy = { slot: -1 };

export class ExitRoom {
  /** 1: a zebra crosses the link, away from its ends. */
  readonly has: Uint8Array;
  /** Per link: from where on a car that came through the junction stands clear of it (m). */
  private readonly out: Float32Array;
  private readonly zebras = new Map<number, [from: number, to: number][]>();
  count = 0;
  /** Per walkway: on which side of a zebra a junction is near (world.ts zebraSide). */
  readonly side: Int8Array;
  /** ... and the people on them. */
  readonly people: ZebraPeople;

  constructor(
    net: NetworkData,
    private readonly L: Links,
    J: Junctions,
    p: PedData | null,
  ) {
    this.has = new Uint8Array(L.n);
    this.people = new ZebraPeople(net, L);
    this.out = new Float32Array(L.n);
    this.side = new Int8Array(p?.net.edgeCls.length ?? 0);
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l] || !J.isJunction[L.from[l]!]) continue;
      // (where those who come the other way wait, or what is usual)
      const back = L.valid[l ^ 1] ? J.stopBack[l ^ 1]! : 0;
      this.out[l] = Math.min(Math.max(back, EXIT_LEAST_M), EXIT_MOST_M);
    }
    if (!p) return;
    const n = p.net;
    for (let e = 0; e < n.edgeCls.length; e++) {
      if (n.edgeCls[e] !== WALK.crossing) continue;
      const a = n.vertStart[e]!;
      const b = n.vertStart[e + 1]! - 1;
      if (Number.isFinite(n.vy[a]!)) continue; // on a deck or in an underpass
      const [ax, az] = [n.vx[a]!, n.vz[a]!];
      const [dx, dz] = [n.vx[b]! - ax, n.vz[b]! - az];
      crossedLinks(net, L, ax, az, ax + dx, az + dz, (l, s, sin) => {
        const node = s < L.length[l]! / 2 ? L.from[l]! : L.to[l]!;
        if (J.isJunction[node] && Math.min(s, L.length[l]! - s) < SIDE_M)
          this.side[e] = (net.nodeZ[node]! - az) * dx - (net.nodeX[node]! - ax) * dz > 0 ? 1 : -1;
        this.people.add(l, s, sin, e, ax, az, dx, dz);
        if (!L.valid[l] || J.internal(l) || L.round[l]! >= 0) return;
        const from = s - ZEBRA_HALF_M / sin;
        const to = s + ZEBRA_HALF_M / sin;
        if (J.isJunction[L.from[l]!] && from < EXIT_M) {
          this.out[l] = Math.min(Math.max(this.out[l]!, to), EXIT_MOST_M);
          return;
        }
        // (behind its stop line: it waits there, keep-clear.ts)
        const len = L.length[l]!;
        if (from < 1 || (J.isJunction[L.to[l]!] && s > len - J.stopBack[l]!)) return;
        this.add(l, from - BEFORE_M, Math.min(to, len));
      });
    }
  }

  /** A zebra lies on link l between s0 and s1 (m along it). */
  zebraIn(l: number, s0: number, s1: number): boolean {
    if (this.has[l]) for (const [from, to] of this.zebras.get(l)!) if (from < s1 && to > s0) return true;
    return false;
  }

  private add(l: number, from: number, to: number): void {
    const z = this.zebras.get(l) ?? this.zebras.set(l, []).get(l)!;
    z.push([from, to]);
    z.sort((a, b) => a[0] - b[0]);
    this.has[l] = 1;
    this.count++;
  }

  /** Where vehicle i on link l, behind j (-1 nobody on it), stops short of a zebra it would stand on (m along l), or Infinity. */
  stopAt(c: StepCtx, i: number, l: number, j: number): number {
    const { V } = c;
    const s = V.s[i]!;
    const v = V.v[i]!;
    for (const [from, to] of this.zebras.get(l)!) {
      const d = from - s;
      if (d < -0.3) continue; // (its front is past the line)
      if (d > (v * v) / (2 * SETTLE_B) + SETTLE_M || d < (v * v) / (2 * IDM.bMax) - 0.3) return Infinity;
      if (misjudges(c, i)) return Infinity;
      return roomAlong(c, i, l, j) - IDM.s0 - V.len[i]! < to ? from : Infinity;
    }
    return Infinity;
  }

  /**
   * Vehicle i, on approach l, has room behind the junction (cluster k) to stand there after going way m. `asks`: it has
   * no grant yet, so what others were granted into that lane counts. Else `boxBlock` is who takes the room.
   */
  clear(c: StepCtx, i: number, l: number, m: Move, k: number, asks: boolean): boolean {
    const { V, L } = c;
    const n = m.chain.length;
    let lane = V.lane[i]!;
    let from = l;
    let link = l;
    for (let q = 0; q < n; q++) {
      link = m.chain[q]!;
      lane = targetLane(c.net, L, c.J, from, link, lane);
      from = link;
      if (q === n - 1) break;
      const key = L.laneBase[link]! + lane;
      if (V.laneEnd[key]! === V.laneStart[key]!) continue;
      const j = V.order[V.laneStart[key]!]!;
      if (V.link[j] !== link || V.v[j]! >= STANDS_V) continue;
      boxBlock.slot = V.slot[j]!;
      return false;
    }
    const need = V.len[i]! + IDM.s0;
    const key = L.laneBase[link]! + lane;
    const some = V.laneEnd[key]! > V.laneStart[key]!;
    const j = some ? V.order[V.laneStart[key]!]! : -1;
    const taken = asks ? c.row.promised(k, i, m) : 0;
    let room = L.length[link]!;
    if (j >= 0 && V.link[j] === link) {
      room = rearSoon(c, j);
      boxBlock.slot = V.slot[j]!;
    } else if (taken === 0) return true;
    else room += need; // (the end of it is open)
    // (a street too short to stand clear in: from its start, as good as it goes)
    const out = misjudges(c, i) ? 0 : Math.min(this.out[link]!, Math.max(L.length[link]! - need, 0));
    return room - taken - need >= out;
  }
}

function misjudges(c: StepCtx, i: number): boolean {
  return nature(c.V.slot[i]! * 13 + 5) < MISJUDGE;
}
