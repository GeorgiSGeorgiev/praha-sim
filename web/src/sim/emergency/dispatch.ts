// Dispatch (M6 part 3): the unit sent to a scene is the free one with the shortest travel time from
// its post (a fire station, an ambulance base, a police station, a tow pound; data/curated, via
// logistics.json), not the nearest by straight line: a river between a scene and the nearer station
// makes the one on the scene's bank quicker. Travel times come from one reverse Dijkstra over the car
// links from the scene, per call (a few ms on the pilot; calls are rare), with blue-light speeds for
// services on a call. A post off the network (outside the area) adds its distance to the nearest link
// at a detour over the straight line. Speeds are free-flow (no congestion yet: estimate).
import type { NetworkData } from '../data/network';
import type { Links } from '../traffic/links';
import { nearestLink } from '../traffic/query';

export const SERVICE = { police: 0, tow: 1, fire: 2, ambulance: 3, ladder: 4 } as const;

/** Units per post (estimates; HZS stations differ): pumper-tankers and a ladder per professional fire station, two at a volunteer one; crews per ambulance base. */
export const FIRE_ENGINES = 2;
export const VOLUNTEER_ENGINES = 1;
export const LADDERS = 1;
export const AMBULANCES = 2;

/** Blue-light speed over the limit, and its cap (m/s; emergency_rules.yaml, estimates). */
const BLUE_FACTOR = 1.3;
const BLUE_MAX_V = 22.2;
/** Off the network: straight-line detour factor and speed (m/s; estimates). */
const OFF_DETOUR = 1.4;
const OFF_V = 12;
/** A post this far from the nearest link is off the network (m). */
const ON_NETWORK_M = 80;

export interface Post {
  service: number;
  x: number;
  z: number;
  name: string;
  /** Units it has, and the agent time each one is free again. */
  readonly free: number[];
  /** Nearest link, s along it, distance from it (m). */
  link: number;
  s: number;
  off: number;
}

export class Dispatch {
  readonly posts: Post[] = [];
  /** Per link: seconds from its start to the scene (last times() call; stamp-checked). */
  private readonly tt: Float64Array;
  private readonly stamp: Uint32Array;
  private gen = 0;
  private readonly heap: Int32Array;
  private readonly hkey: Float64Array;
  private readonly pt = new Float64Array(5);
  /** Set by pick(): the chosen post's travel time (s). */
  travel = NaN;
  /** After pick(): the lowest travel time of any post of the service, free or not (tests, tools). */
  bestAny = NaN;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
  ) {
    this.tt = new Float64Array(L.n);
    this.stamp = new Uint32Array(L.n);
    this.heap = new Int32Array(4 * L.n + 16);
    this.hkey = new Float64Array(4 * L.n + 16);
  }

  /** Posts of a service at these places, each with `units` units (replaces that service's posts). */
  setPosts(service: number, sites: readonly { x: number; z: number; name?: string }[], units: number): void {
    for (let k = this.posts.length - 1; k >= 0; k--)
      if (this.posts[k]!.service === service) this.posts.splice(k, 1);
    this.addPosts(service, sites, units);
  }

  /** More posts of a service (keeps those it has). */
  addPosts(service: number, sites: readonly { x: number; z: number; name?: string }[], units: number): void {
    for (const p of sites) {
      const on = nearestLink(this.net, this.L, p.x, p.z, 1e6, this.pt);
      this.posts.push({
        service,
        x: p.x,
        z: p.z,
        name: p.name ?? '',
        free: new Array<number>(units).fill(-Infinity),
        link: on ? this.pt[0]! : -1,
        s: on ? this.pt[1]! : 0,
        off: on ? this.pt[2]! : Infinity,
      });
    }
  }

  /** Whether the post lies on the network (its unit can start at its door). */
  onNetwork(p: Post): boolean {
    return p.link >= 0 && p.off <= ON_NETWORK_M;
  }

  /**
   * The free post of `service` quickest to link b at s (null: none), its unit busy until `busyFor`
   * seconds after it arrives back; `travel` is set to its travel time (s).
   */
  pick(service: number, b: number, s: number, now: number, blue: boolean, busyFor: number): Post | null {
    this.times(b, s, blue);
    let best: Post | null = null;
    let bestT = Infinity;
    let bestU = -1;
    let bestL = -1;
    let bestS = 0;
    let any = Infinity;
    for (const p of this.posts) {
      if (p.service !== service || p.link < 0) continue;
      const t = this.timeFrom(p);
      if (t < any) any = t;
      let u = -1;
      for (let k = 0; k < p.free.length; k++) if (p.free[k]! <= now) u = k;
      if (u < 0) continue;
      if (t < bestT) {
        bestT = t;
        best = p;
        bestU = u;
        bestL = this.fromLink;
        bestS = this.fromS;
      }
    }
    this.fromLink = bestL;
    this.fromS = bestS;
    this.travel = bestT;
    this.bestAny = any;
    if (best) best.free[bestU] = now + 2 * bestT + busyFor;
    return best;
  }

  /** Some post of `service` has a way to link b at s (a yard or a street cut off from the rest: none). */
  reaches(service: number, b: number, s: number): boolean {
    this.times(b, s, true);
    for (const p of this.posts) if (p.service === service && this.timeFrom(p) < Infinity) return true;
    return false;
  }

  /** Travel time (s) from post p to the scene of the last times() call. */
  timeFrom(p: Post): number {
    if (p.link < 0) return Infinity;
    // from its point on the link, either way (a station's door opens onto both directions)
    const L = this.L;
    const off = p.off > ON_NETWORK_M ? (p.off * OFF_DETOUR) / OFF_V : 0;
    let best = Infinity;
    for (let d = 0; d < 2; d++) {
      const l = p.link ^ d;
      if (l >= L.n || !L.valid[l] || this.stamp[l] !== this.gen) continue;
      const s = d ? L.length[l]! - p.s : p.s;
      const t = Math.max(0, this.tt[l]! - (s / Math.max(L.length[l]!, 1)) * this.linkTime(l, this.blueNow));
      if (t < best) {
        best = t;
        this.fromLink = l;
        this.fromS = s;
      }
    }
    return best + off;
  }

  /** Set by timeFrom() (and so by pick(), for the post chosen): the link and s its unit starts on. */
  fromLink = -1;
  fromS = 0;

  private blueNow = false;

  private linkTime(l: number, blue: boolean): number {
    const v = this.L.speed[l]!;
    return this.L.length[l]! / Math.max(blue ? Math.min(v * BLUE_FACTOR, BLUE_MAX_V) : v, 2);
  }

  /** Reverse Dijkstra: seconds from the start of every link to link b at s. */
  times(b: number, s: number, blue: boolean): void {
    const L = this.L;
    const g = ++this.gen;
    this.blueNow = blue;
    const { tt, stamp, heap, hkey } = this;
    let hn = 0;
    const push = (l: number, d: number): void => {
      if (hn >= heap.length) return;
      let k = hn++;
      while (k > 0) {
        const q = (k - 1) >> 1;
        if (hkey[q]! <= d) break;
        heap[k] = heap[q]!;
        hkey[k] = hkey[q]!;
        k = q;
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
    stamp[b] = g;
    tt[b] = (s / Math.max(L.length[b]!, 1)) * this.linkTime(b, blue);
    push(b, tt[b]!);
    while (hn > 0) {
      const d0 = hkey[0]!;
      const l = pop();
      if (d0 > tt[l]!) continue;
      // links m that end where l starts (no U-turn onto l)
      const node = L.from[l]!;
      for (let k = L.inStart[node]!; k < L.inStart[node + 1]!; k++) {
        const m = L.inList[k]!;
        if (m === (l ^ 1) || !L.valid[m]) continue;
        const d = d0 + this.linkTime(m, blue);
        if (stamp[m] === g && tt[m]! <= d) continue;
        stamp[m] = g;
        tt[m] = d;
        push(m, d);
      }
    }
  }
}
