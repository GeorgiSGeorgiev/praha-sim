// Replacement buses (M6 part 2): a tram or bus trip ended at a closure asks for one (transit/closed.ts,
// Closures.busAsks) between its stop before the closure and the first stop past it. It appears on the
// road at the first stop, fading in as the tram fades out there, drives the quickest way round the
// closed links (routes.ts keeps them out) and fades out at the far stop. Asks far from the sensed
// streets, or with no road between the stops, are dropped.
import { FLAG_SOURCE } from '../protocol';
import { KIND, laneLength } from '../kinds';
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import type { ClosedLinks } from './closed';
import type { Links } from './links';
import { nearestLink } from './query';
import type { Router, Routes } from './routes';
import type { Vehicles } from './vehicles';
import { carLane0, type TrafficWindow } from './window';

/** The road must pass this near a stop (m). */
const STOP_ROAD_M = 60;
/** An ask waits this many ticks for room on the road before it is dropped. */
const ASK_TICKS = 100;
/** Where it may appear relative to the stop when the stop itself is taken (m along the link). */
const SLIDE_M = [0, -15, -30, -45, 15];
/** One with no way on left stands this long before it fades out (s). */
const LEAVE_S = 5;
/** Replacement buses on the road at once, at most. */
const MAX_BUSES = 12;

export class ReplacementBuses {
  private readonly vi: number[] = [];
  private readonly slot: number[] = [];
  private readonly goal: number[] = [];
  private readonly goalS: number[] = [];
  /** Pending asks: ax, az, bx, bz, ticks waited. */
  private readonly asks: number[] = [];
  private readonly pt = new Float64Array(5);
  spawned = 0;
  arrived = 0;
  dropped = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
  ) {}

  get running(): number {
    return this.vi.length;
  }

  tick(
    w: SimWorld,
    V: Vehicles,
    win: TrafficWindow,
    owner: number,
    router: Router,
    routes: Routes,
    closed: ClosedLinks,
    remove: (i: number, fade: boolean) => void,
  ): void {
    const A = w.closures.busAsks;
    for (let k = 0; k < A.length; k += 4) this.asks.push(A[k]!, A[k + 1]!, A[k + 2]!, A[k + 3]!, 0);
    A.length = 0;
    // asks: one bus each, when there is room at the first stop
    let n = 0;
    for (let k = 0; k < this.asks.length; k += 5) {
      const q = this.asks;
      if (
        this.vi.length < MAX_BUSES &&
        this.send(w, V, win, owner, router, routes, closed, q[k]!, q[k + 1]!, q[k + 2]!, q[k + 3]!)
      )
        continue;
      if (q[k + 4]! + 1 >= ASK_TICKS || this.noRoad) {
        this.dropped++;
        continue;
      }
      for (let j = 0; j < 4; j++) q[n + j] = q[k + j]!;
      q[n + 4] = q[k + 4]! + 1;
      n += 5;
    }
    this.asks.length = n;
    // buses: fade out at the far stop (or forgotten once the window dropped them)
    let m = 0;
    for (let k = 0; k < this.vi.length; k++) {
      const i = this.vi[k]!;
      const slot = this.slot[k]!;
      if (!V.alive[i] || V.slot[i] !== slot) {
        routes.set(slot, null);
        continue;
      }
      if (V.link[i] === this.goal[k] && V.s[i]! >= this.goalS[k]! - 1) {
        routes.set(slot, null);
        remove(i, true);
        this.arrived++;
        continue;
      }
      // the street ahead closed since it set out: another way round, or it leaves short of it
      const n1 = routes.after(slot, V.link[i]!);
      if (n1 >= 0 && closed.b0[n1] !== Infinity && !this.reroute(router, routes, closed, slot, V.link[i]!)) {
        if (V.stopT[i]! > LEAVE_S) {
          routes.set(slot, null);
          remove(i, true);
          this.dropped++;
          continue;
        }
      }
      this.vi[m] = i;
      this.slot[m] = slot;
      this.goal[m] = this.goal[k]!;
      this.goalS[m] = this.goalS[k]!;
      m++;
    }
    this.vi.length = this.slot.length = this.goal.length = this.goalS.length = m;
  }

  /** Gives the bus on link l another route to its goal round what is closed now; false if none. */
  private reroute(router: Router, routes: Routes, closed: ClosedLinks, slot: number, l: number): boolean {
    const r = router.path(l, routes.goal(slot));
    if (!r || this.shutOn(closed, r)) return false;
    routes.set(slot, r);
    return true;
  }

  /** A closed link lies on route r, past its first one (the stop's own street is checked by send()). */
  private shutOn(closed: ClosedLinks, r: Int32Array): boolean {
    for (let k = 1; k < r.length; k++) if (closed.closedAtStart(r[k]!)) return true;
    return false;
  }

  /** A way from the end of link l round to its start again (the far stop lies behind on l). */
  private loop(router: Router, l: number): Int32Array | null {
    const L = this.L;
    const node = L.to[l]!;
    let best: Int32Array | null = null;
    let bestLen = Infinity;
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (l ^ 1) || !L.valid[m]) continue;
      const r = router.path(m, l);
      if (!r) continue;
      let len = 0;
      for (let j = 0; j < r.length; j++) len += L.length[r[j]!]!;
      if (len < bestLen) {
        bestLen = len;
        best = r;
      }
    }
    if (!best) return null;
    const out = new Int32Array(best.length + 1);
    out[0] = l;
    out.set(best, 1);
    return out;
  }

  /** Set by send(): no road near a stop or between them (the ask is dropped at once). */
  private noRoad = false;

  private send(
    w: SimWorld,
    V: Vehicles,
    win: TrafficWindow,
    owner: number,
    router: Router,
    routes: Routes,
    closed: ClosedLinks,
    ax: number,
    az: number,
    bx: number,
    bz: number,
  ): boolean {
    const L = this.L;
    this.noRoad = true;
    if (w.window.farOutside(ax, az) || !nearestLink(this.net, L, bx, bz, STOP_ROAD_M, this.pt)) return false;
    let lb = this.pt[0]!;
    let sb = this.pt[1]!;
    if (!nearestLink(this.net, L, ax, az, STOP_ROAD_M, this.pt)) return false;
    let la = this.pt[0]!;
    let sa = this.pt[1]!;
    // the closure ahead on the stop's own link: it starts on the other side of the street, heading
    // back; one behind the far stop on its link: it stops on the other side there too
    if (closed.b0[la]! >= sa - 1 && closed.b0[la] !== Infinity && L.valid[la ^ 1]) {
      la ^= 1;
      sa = L.length[la]! - sa;
    }
    if (closed.b1[lb]! <= sb + 1 && closed.b0[lb] !== Infinity && L.valid[lb ^ 1]) {
      lb ^= 1;
      sb = L.length[lb]! - sb;
    }
    const len = laneLength(KIND.bus);
    sa = Math.min(Math.max(sa, len), L.length[la]!);
    const route = la !== lb ? router.path(la, lb) : sb > sa ? Int32Array.of(la) : this.loop(router, la);
    // (the router goes through a closure when there is no other way: a bus does not, it is not sent)
    if (!route || this.shutOn(closed, route)) return false;
    this.noRoad = false;
    if (V.live >= V.cap) return false;
    // at the stop, or a little before it where a queue leaves room; the kerb lane first (a bus stop)
    let at = -1;
    let lane = L.lanes[la]! - 1;
    for (const lane0 = carLane0(this.net, L, la); lane >= lane0 && at < 0; lane--) {
      for (let k = 0; k < SLIDE_M.length && at < 0; k++) {
        const s = sa + SLIDE_M[k]!;
        if (s >= len && s <= L.length[la]! && win.roomAt(V, la, lane, s, len, len + 4)) at = s;
      }
    }
    lane++;
    if (at < 0) return false;
    const i = win.spawnAt(w, V, owner, KIND.bus, la, lane, at, 0, w.window.hidden(ax, az) ? 0 : FLAG_SOURCE);
    if (i < 0) return false;
    V.v0f[i] = 1;
    routes.set(V.slot[i]!, route);
    win.routes = routes;
    this.vi.push(i);
    this.slot.push(V.slot[i]!);
    this.goal.push(lb);
    this.goalS.push(Math.min(Math.max(sb, 1), L.length[lb]!));
    this.spawned++;
    return true;
  }
}
