// Routes for vehicles that drive somewhere (M5: police, tow trucks, ambulances): the quickest way
// over the links by free-flow time, and a per-agent route that chooseNext follows instead of the
// turn flows (window.ts). Planned once per dispatch (a Dijkstra over the links with a binary heap,
// a few ms on the pilot), never per tick.
import type { NetworkData } from '../data/network';
import type { Links } from './links';

export class Router {
  private readonly dist: Float64Array;
  private readonly from: Int32Array;
  private readonly heap: Int32Array;
  private readonly hkey: Float64Array;
  private readonly stamp: Uint32Array;
  private gen = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
  ) {
    const n = L.n;
    this.dist = new Float64Array(n);
    this.from = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    // a link is pushed again each time it gets quicker: at most its in-degree times
    this.heap = new Int32Array(4 * n + 16);
    this.hkey = new Float64Array(4 * n + 16);
  }

  /**
   * Links from `a` to `b` (both included), quickest by free-flow time; `avoid` bits of the edge
   * access flags (freight.ts) are kept out unless there is no other way. Null when unreachable.
   */
  path(a: number, b: number, avoid = 0): Int32Array | null {
    return (
      this.run(a, b, avoid, true) ??
      (avoid ? this.run(a, b, 0, true) : null) ??
      (this.shut ? this.run(a, b, 0, false) : null)
    );
  }

  /**
   * The window's link bits (window.ts `dead`): links with a closed stretch (bit 4, traffic/closed.ts)
   * are kept out of routes, except as the route's own end, unless there is no other way.
   */
  shut: Uint8Array | null = null;

  private run(a: number, b: number, avoid: number, keepShut: boolean): Int32Array | null {
    const L = this.L;
    const acc = avoid ? this.net.access : undefined;
    const shut = keepShut ? this.shut : null;
    const g = ++this.gen;
    const { dist, from, stamp, heap, hkey } = this;
    let hn = 0;
    const push = (l: number, d: number): void => {
      if (hn >= heap.length) return;
      let k = hn++;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (hkey[p]! <= d) break;
        heap[k] = heap[p]!;
        hkey[k] = hkey[p]!;
        k = p;
      }
      heap[k] = l;
      hkey[k] = d;
    };
    const pop = (): number => {
      const top = heap[0]!;
      const l = heap[--hn]!;
      const d = hkey[hn]!;
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= hn) break;
        if (c + 1 < hn && hkey[c + 1]! < hkey[c]!) c++;
        if (hkey[c]! >= d) break;
        heap[k] = heap[c]!;
        hkey[k] = hkey[c]!;
        k = c;
      }
      heap[k] = l;
      hkey[k] = d;
      return top;
    };
    stamp[a] = g;
    dist[a] = 0;
    from[a] = -1;
    push(a, 0);
    while (hn > 0) {
      const d0 = hkey[0]!;
      const l = pop();
      if (d0 > dist[l]!) continue;
      if (l === b) break;
      const node = L.to[l]!;
      for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
        const m = L.outList[k]!;
        if (m === (l ^ 1) || !L.valid[m] || (acc && acc[m >> 1]! & avoid)) continue;
        if (shut && m !== b && shut[m]! & 4) continue;
        const d = d0 + L.length[m]! / Math.max(L.speed[m]!, 2);
        if (stamp[m] === g && dist[m]! <= d) continue;
        stamp[m] = g;
        dist[m] = d;
        from[m] = l;
        push(m, d);
      }
    }
    if (stamp[b] !== g) return null;
    let n = 1;
    for (let l = b; from[l]! >= 0; l = from[l]!) n++;
    const out = new Int32Array(n);
    for (let l = b, k = n - 1; k >= 0; l = from[l]!, k--) out[k] = l;
    return out;
  }
}

/** Per agent slot: a route to follow (null: the turn flows), and how far along it the agent is. */
export class Routes {
  private readonly route: (Int32Array | null)[];
  private readonly at: Int32Array;

  constructor(capacity: number) {
    this.route = new Array<Int32Array | null>(capacity).fill(null);
    this.at = new Int32Array(capacity);
  }

  set(slot: number, r: Int32Array | null): void {
    this.route[slot] = r;
    this.at[slot] = 0;
  }

  has(slot: number): boolean {
    return this.route[slot] !== null;
  }

  /** The route's last link (-1 without a route). */
  goal(slot: number): number {
    const r = this.route[slot];
    return r ? r[r.length - 1]! : -1;
  }

  /** The link after l on the slot's route; -1 when l is its end or not on it. */
  after(slot: number, l: number): number {
    const r = this.route[slot];
    if (!r) return -1;
    for (let k = this.at[slot]!; k < r.length - 1; k++) {
      if (r[k] === l) {
        this.at[slot] = k;
        return r[k + 1]!;
      }
    }
    return -1;
  }
}
