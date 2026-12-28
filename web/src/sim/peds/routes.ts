// The way each person walks to their goal: the shortest over the walkways (A*), each street a little longer or
// shorter per person, so they spread over the streets. Steering by eye alone (always the next street that
// points at the goal) sent people round and round a triangle of footpaths with a house before the goal, or up
// and down a dead end (user 2026-12-24: "pedestrians walk back and forth in cycles").
import { WALK, type PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import { hash01 } from './crossing-wait';
import type { Walkers } from './walkers';

/** Links kept per person; planned again from there. */
const KEPT = 24;
/** Nodes looked at per plan, and plans per tick (the others steer by eye to the next corner). */
const LOOK = 2500;
const PLANS = 8;
/** A street counts up to this much longer for one person than for another; a road crossed (m). */
const TASTE = 0.45;
const CROSS_M = 12;

export class PedRoutes {
  private readonly links: Int32Array;
  private readonly at: Uint8Array;
  private readonly n: Uint8Array;
  /** The goal edge a route leads to (+1; 0 none). */
  private readonly goal: Int32Array;
  private readonly g: Float32Array;
  private readonly via: Int32Array;
  private readonly seen: Uint32Array;
  private gen = 0;
  private readonly heapN: Int32Array;
  private readonly heapF: Float32Array;
  private size = 0;
  private tick = -1;
  private plans = 0;

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
    /** People per edge: 0 where nobody walks now (closed). */
    private readonly dens: Float32Array,
    cap: number,
  ) {
    const N = d.net.nodeX.length;
    this.links = new Int32Array(cap * KEPT);
    this.at = new Uint8Array(cap);
    this.n = new Uint8Array(cap);
    this.goal = new Int32Array(cap);
    this.g = new Float32Array(N);
    this.via = new Int32Array(N);
    this.seen = new Uint32Array(N);
    this.heapN = new Int32Array(LOOK * 6);
    this.heapF = new Float32Array(LOOK * 6);
  }

  forget(i: number): void {
    this.goal[i] = 0;
  }

  /** The next link of person i at the end of l, or -1 (steer by eye). */
  next(P: Walkers, i: number, l: number, id: number, tick: number): number {
    const L = this.L;
    if (this.goal[i] === P.goalEdge[i]! + 1 && this.at[i]! < this.n[i]!) {
      const m = this.links[i * KEPT + this.at[i]!]!;
      if (L.from[m] === L.to[l] && this.dens[m >> 1]! > 0 && m !== (l ^ 1)) {
        this.at[i]!++;
        return m;
      }
    }
    if (tick !== this.tick) {
      this.tick = tick;
      this.plans = 0;
    }
    if (this.plans >= PLANS) return -1;
    this.plans++;
    if (!this.plan(P, i, l, id)) return -1;
    this.at[i] = 1;
    return this.links[i * KEPT]!;
  }

  /**
   * All links person i has before them after the one they are on, to their goal: what they have planned, and
   * from its end the way they will plan there (the same, as each keeps their taste). Changes nothing.
   */
  ahead(P: Walkers, i: number, id: number): number[] {
    const out: number[] = [];
    if (P.next[i]! >= 0) out.push(P.next[i]!);
    if (this.goal[i] === P.goalEdge[i]! + 1)
      for (let k = this.at[i]!; k < this.n[i]!; k++) out.push(this.links[i * KEPT + k]!);
    const last = out.length ? out[out.length - 1]! : P.link[i]!;
    if (last >> 1 !== P.goalEdge[i]) this.plan(P, i, last, id, out);
    return out;
  }

  /** Plans person i's way from the end of link l; with `all` it only adds the whole way to that list. `back`: they may
   * turn round there. */
  private plan(P: Walkers, i: number, l: number, id: number, all?: number[], back = false): boolean {
    const { L, dens, g, via, seen } = this;
    const net = this.d.net;
    const goal = P.goalEdge[i]!;
    if (!all) this.goal[i] = 0;
    if (goal < 0) return false;
    const [ga, gb] = [L.from[2 * goal]!, L.to[2 * goal]!];
    const gx = (net.nodeX[ga]! + net.nodeX[gb]!) / 2;
    const gz = (net.nodeZ[ga]! + net.nodeZ[gb]!) / 2;
    const slack = L.length[2 * goal]! / 2;
    const gen = ++this.gen;
    this.size = 0;
    const start = L.to[l]!;
    g[start] = 0;
    via[start] = -1;
    seen[start] = gen;
    this.push(start, 0);
    let near = -1;
    let nearD = Infinity;
    let end = -1;
    for (let k = 0; k < LOOK && this.size; k++) {
      const node = this.pop();
      if (node === ga || node === gb) {
        end = node;
        break;
      }
      const h = Math.hypot(net.nodeX[node]! - gx, net.nodeZ[node]! - gz);
      if (node !== start && h < nearD) {
        nearD = h;
        near = node;
      }
      for (let q = L.outStart[node]!; q < L.outStart[node + 1]!; q++) {
        const m = L.outList[q]!;
        const e = m >> 1;
        if (!dens[e] || (node === start && m === (l ^ 1) && !back)) continue;
        const to = L.to[m]!;
        const c =
          g[node]! +
          L.length[m]! * (1 + TASTE * hash01(id, e)) +
          (net.edgeCls[e] === WALK.crossing ? CROSS_M : 0);
        if (seen[to] === gen && g[to]! <= c) continue;
        seen[to] = gen;
        g[to] = c;
        via[to] = m;
        const f = c + Math.max(0, Math.hypot(net.nodeX[to]! - gx, net.nodeZ[to]! - gz) - slack);
        this.push(to, f);
      }
    }
    // (a street with a blind end: they turn round there, and do not take its end for where they wanted to go)
    if (end < 0 && !this.size && !back && L.valid[l ^ 1] && dens[l >> 1])
      return this.plan(P, i, l, id, all, true);
    let last = -1;
    if (end >= 0) {
      const m = 2 * goal + (end === ga ? 0 : 1);
      // (they come from that street: it lies the other way, as at a dead end)
      if (via[end] !== (m ^ 1) && !(end === start && m === (l ^ 1)) && L.valid[m]) last = m;
    } else {
      if (near < 0) return false;
      // cannot be reached: as near to it as one gets, and there is their goal
      end = near;
      if (!all) {
        P.goalEdge[i] = via[near]! >> 1;
        P.goalSpot[i] = -1;
        // (each stops at another place: dozens stood on one point, 2026-12-28)
        P.goalS[i] = L.length[via[near]!]! * hash01(id, via[near]!);
      }
    }
    let len = last >= 0 ? 1 : 0;
    for (let node = end; via[node]! >= 0; node = L.from[via[node]!]!) len++;
    if (!len) return false;
    if (all) {
      const from = all.length;
      if (last >= 0) all.push(last);
      for (let node = end; via[node]! >= 0; node = L.from[via[node]!]!) all.push(via[node]!);
      all.push(...all.splice(from).reverse());
      return true;
    }
    let at = len;
    if (last >= 0 && --at < KEPT) this.links[i * KEPT + at] = last;
    for (let node = end; via[node]! >= 0; node = L.from[via[node]!]!)
      if (--at < KEPT) this.links[i * KEPT + at] = via[node]!;
    this.n[i] = Math.min(len, KEPT);
    this.at[i] = 0;
    this.goal[i] = P.goalEdge[i]! + 1;
    return true;
  }

  private push(node: number, f: number): void {
    const { heapN: N, heapF: F } = this;
    if (this.size >= N.length) return;
    let k = this.size++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (F[p]! <= f) break;
      N[k] = N[p]!;
      F[k] = F[p]!;
      k = p;
    }
    N[k] = node;
    F[k] = f;
  }

  private pop(): number {
    const { heapN: N, heapF: F } = this;
    const top = N[0]!;
    const n = --this.size;
    const node = N[n]!;
    const f = F[n]!;
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= n) break;
      if (c + 1 < n && F[c + 1]! < F[c]!) c++;
      if (F[c]! >= f) break;
      N[k] = N[c]!;
      F[k] = F[c]!;
      k = c;
    }
    N[k] = node;
    F[k] = f;
    return top;
  }
}
