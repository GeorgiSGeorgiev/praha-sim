// Where ordinary cars drive to, and the quickest way there (user 2026-12-29: "often cars follow the triangle and
// go in circle for no specific reason"). Until then nobody had a goal: every turn was drawn by the flow on the
// streets ahead, and loops.ts only made circles rarer. Now a driver has a place to go: the end of a walk drawn by
// the hour's flows, so all drivers together still fill the streets as they should. The way there is the quickest
// one by the time it takes now (the hour's speed, the queues standing on the streets, the turns); of two equally
// quick ones the shorter. It is thought over again once it is old or the car has left it.
//
// An A* over the links, a few a tick at most; whoever finds no way goes by the flows as before.
import { NODE_SIGNAL, type NetworkData } from '../data/network';
import type { Demand } from './demand';
import type { Junctions } from './junctions';
import type { Links } from './links';
import type { Movements } from './movements';
import { MEMORY, turnAngle } from './loops';
import { Mind, pickTurn, turnsBack } from './turns';
import type { Vehicles } from './vehicles';

/** Links of a way that are kept; a longer one is looked for again from there. */
const WAY = 64;
/** A goal lies this far along a walk by the flows (m), the best of so many walks. */
const LEAST_M = 1200;
const MOST_M = 3500;
const WALKS = 3;
const STEPS = 160;
/** ... and at least this share of that far away in a straight line, else the next walk is tried. */
const STRAIGHT = 0.45;
/** A way is thought over again after this long (agent s). */
const OLD_S = 60;
/** Ways looked for in one tick at most, and links looked at for one. */
const PER_TICK = 10;
const LOOKED = 6000;
/** What a metre costs beside the seconds (s): of two ways as quick the shorter one. */
const METRE_S = 0.004;
/** A turn, a light, and a yard's or service road driven through from a street (s). */
const TURN_S = 3;
const TURN_RAD = 0.6;
const LIGHT_S = 8;
const SERVICE = 9;
const SERVICE_S = 25;
/** A street driven lately again (s): nobody turns round for a little time won. */
const AGAIN_S = 120;
/** Nobody is quicker than this (m/s): what the way left costs at least. */
const FASTEST = 22;
/** A car standing on a street holds the next one up this long (s), in each lane; the longest it stood counts too. */
const QUEUE_S = 2.2;
const STOOD_SHARE = 0.5;
const STOOD_MOST_S = 120;
/** The queues are looked at so often (ticks); what is known of them is forgotten at this rate a second. */
export const QUEUES_EVERY = 20;
const FORGET_S = 45;

export class Trips {
  /** Per agent slot: whose way it is, the way, its length, its goal and when it was found. */
  private readonly who: Int32Array;
  private readonly way: Int32Array;
  private readonly n: Uint8Array;
  private readonly goal: Int32Array;
  private readonly foundT: Float64Array;
  /** Goals reached or given up, per slot: the next walk is another one. */
  private readonly round: Uint16Array;
  /** Per link: seconds its queues cost, and when that was looked at. */
  private readonly delay: Float32Array;
  private readonly delayT: Float64Array;
  private readonly standing: Uint16Array;
  private readonly stood: Float32Array;
  private readonly touched: Int32Array;
  // the search
  private readonly dist: Float64Array;
  private readonly from: Int32Array;
  private readonly ent: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly heap: Int32Array;
  private readonly hkey: Float64Array;
  private hn = 0;
  /** Per edge: driven lately by the one whose way is looked for (its number). */
  private readonly late: Uint32Array;
  private lateNo = 0;
  private gen = 0;
  private readonly seen = new Int32Array(STEPS);
  private readonly mind = new Mind();
  private left = PER_TICK;
  private t = 0;
  /** Ways found, looked for in vain, and goals given (stats). */
  found = 0;
  failed = 0;
  goals = 0;
  /** Off for the comparison (tools). */
  on = true;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    private readonly J: Junctions | null,
    private readonly M: Movements | null,
    private readonly demand: Demand,
    private readonly dead: Uint8Array,
    capacity: number,
  ) {
    const n = L.n;
    this.who = new Int32Array(capacity).fill(-1);
    this.way = new Int32Array(capacity * WAY);
    this.n = new Uint8Array(capacity);
    this.goal = new Int32Array(capacity).fill(-1);
    this.foundT = new Float64Array(capacity);
    this.round = new Uint16Array(capacity);
    this.delay = new Float32Array(n);
    this.delayT = new Float64Array(n);
    this.standing = new Uint16Array(n);
    this.stood = new Float32Array(n);
    this.touched = new Int32Array(n);
    this.dist = new Float64Array(n);
    this.from = new Int32Array(n);
    this.ent = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.late = new Uint32Array((n >> 1) + 1);
    this.heap = new Int32Array(LOOKED * 4);
    this.hkey = new Float64Array(LOOKED * 4);
  }

  /** A new tick at agent time t: so many ways may be looked for, and now and then the queues are looked at. */
  begin(V: Vehicles, t: number, tick: number): void {
    this.t = t;
    this.left = PER_TICK;
    if (tick % QUEUES_EVERY === 0) this.queues(V);
  }

  private queues(V: Vehicles): void {
    const { standing, stood, touched, delay, delayT, L } = this;
    let k = 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || V.v[i]! > 1.5) continue;
      const l = V.link[i]!;
      if (standing[l] === 0) touched[k++] = l;
      standing[l] = standing[l]! + 1;
      if (V.stopT[i]! > stood[l]!) stood[l] = V.stopT[i]!;
    }
    for (let q = 0; q < k; q++) {
      const l = touched[q]!;
      const now =
        (standing[l]! * QUEUE_S) / Math.max(1, L.lanes[l]!) + Math.min(stood[l]!, STOOD_MOST_S) * STOOD_SHARE;
      // (up slowly too: a red light is no jam)
      const was = this.held(l);
      delay[l] = was + (now - was) * 0.2;
      delayT[l] = this.t;
      standing[l] = 0;
      stood[l] = 0;
    }
  }

  /** Seconds the queues on link l cost, as far as is known now. */
  held(l: number): number {
    const d = this.delay[l]!;
    return d > 0 ? d * Math.exp((this.delayT[l]! - this.t) / FORGET_S) : 0;
  }

  /** Seconds along link l now (and a little for its length). */
  private cost(l: number, hour: number): number {
    const L = this.L;
    return (
      L.length[l]! / Math.max(2, Math.min(L.speed[l]!, this.demand.speed(l, hour))) +
      L.length[l]! * METRE_S +
      this.held(l)
    );
  }

  private mine(slot: number, id: number): boolean {
    return this.who[slot] === id;
  }

  /** The link after l on the way of agent `id` in `slot`; -1: it has none there. */
  after(slot: number, id: number, l: number): number {
    if (!this.on || !this.mine(slot, id)) return -1;
    const a = slot * WAY;
    for (let k = a, e = a + this.n[slot]! - 1; k < e; k++) if (this.way[k] === l) return this.way[k + 1]!;
    return -1;
  }

  /**
   * The link agent `id` (in `slot`) takes at the end of l: on its way, or on a new one where it has none, has left
   * it or the way is old. -1: no goal can be reached, or enough has been thought in this tick.
   */
  next(
    slot: number,
    id: number,
    l: number,
    hour: number,
    fb: number,
    ent: number,
    V: Vehicles | null = null,
    i = 0,
  ): number {
    if (!this.on) return -1;
    if (!this.net.access) fb = 0;
    if (!this.mine(slot, id)) {
      this.who[slot] = id;
      this.n[slot] = 0;
      this.goal[slot] = -1;
      this.round[slot] = 0;
    }
    const on = this.after(slot, id, l);
    if (on >= 0 && (this.t - this.foundT[slot]! < OLD_S || this.left <= 0) && !(this.dead[on]! & 14))
      return on;
    if (this.left <= 0) return -1;
    this.left--;
    this.lateNo++;
    if (V) {
      for (let k = i * MEMORY, e = k + MEMORY; k < e; k++)
        if (V.been[k]! >= 0) this.late[V.been[k]!] = this.lateNo;
      this.late[V.link[i]! >> 1] = this.lateNo;
      if (V.next[i]! >= 0) this.late[V.next[i]! >> 1] = this.lateNo;
      if (V.next2[i]! >= 0) this.late[V.next2[i]! >> 1] = this.lateNo;
    }
    if (this.goal[slot]! < 0 || this.goal[slot] === l)
      this.goal[slot] = this.draw(slot, id, l, hour, fb, ent);
    const g = this.goal[slot]!;
    if (g < 0 || g === l) return -1;
    if (!this.search(slot, l, g, hour, fb, ent)) {
      this.failed++;
      this.goal[slot] = -1;
      this.n[slot] = 0;
      return -1;
    }
    this.found++;
    this.foundT[slot] = this.t;
    return this.way[slot * WAY + 1]!;
  }

  forget(slot: number): void {
    this.who[slot] = -1;
  }

  /** A goal: the end of a walk by the flows that does not come back on itself. */
  private draw(slot: number, id: number, l0: number, hour: number, fb: number, ent0: number): number {
    const { net, L, M, seen } = this;
    const x0 = net.nodeX[L.to[l0]!]!;
    const z0 = net.nodeZ[L.to[l0]!]!;
    let best = -1;
    let far = 0;
    for (let q = 0; q < WALKS; q++) {
      const r = (this.round[slot] = this.round[slot]! + 1);
      const mind = Math.imul(id, 31) + r;
      const want = LEAST_M + (MOST_M - LEAST_M) * this.mind.at(mind, l0).next();
      let l = l0;
      let ent = ent0;
      let m = 0;
      let k = 0;
      walk: for (; k < STEPS && m < want; k++) {
        const on = pickTurn(this.mind.at(mind, l), net, L, this.demand, this.dead, l, hour, fb, ent, this.J);
        if (on < 0) break;
        if (this.late[on >> 1] === this.lateNo) break;
        for (let p = 0; p < k; p++) if (seen[p]! >> 1 === on >> 1) break walk;
        seen[k] = on;
        ent = M?.passing[on] ? (M.passing[l] && ent >= 0 ? ent : l) : -1;
        l = on;
        m += L.length[l]!;
      }
      if (l === l0) continue;
      const d = Math.hypot(net.nodeX[L.to[l]!]! - x0, net.nodeZ[L.to[l]!]! - z0);
      if (d > far) {
        far = d;
        best = l;
      }
      if (d > STRAIGHT * m && m > LEAST_M / 2) break;
    }
    if (best >= 0) this.goals++;
    return best;
  }

  private push(l: number, d: number): void {
    const { heap, hkey } = this;
    if (this.hn >= heap.length) return;
    let k = this.hn++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (hkey[p]! <= d) break;
      heap[k] = heap[p]!;
      hkey[k] = hkey[p]!;
      k = p;
    }
    heap[k] = l;
    hkey[k] = d;
  }

  private pop(): number {
    const { heap, hkey } = this;
    const top = heap[0]!;
    const n = --this.hn;
    const l = heap[n]!;
    const d = hkey[n]!;
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= n) break;
      if (c + 1 < n && hkey[c + 1]! < hkey[c]!) c++;
      if (hkey[c]! >= d) break;
      heap[k] = heap[c]!;
      hkey[k] = hkey[c]!;
      k = c;
    }
    heap[k] = l;
    hkey[k] = d;
    return top;
  }

  /** The quickest way from the end of l0 to link g, written to the slot's way. */
  private search(slot: number, l0: number, g: number, hour: number, fb: number, ent0: number): boolean {
    const { net, L, J, M, dist, from, ent, stamp, dead } = this;
    const acc = fb ? net.access : undefined;
    const gen = ++this.gen;
    const gx = net.nodeX[L.from[g]!]!;
    const gz = net.nodeZ[L.from[g]!]!;
    this.hn = 0;
    stamp[l0] = gen;
    dist[l0] = 0;
    from[l0] = -1;
    ent[l0] = ent0;
    this.push(l0, 0);
    let looked = 0;
    let got = false;
    while (this.hn > 0 && looked++ < LOOKED) {
      const key = this.hkey[0]!;
      const l = this.pop();
      if (l === g) {
        got = true;
        break;
      }
      const node = L.to[l]!;
      const rest = Math.hypot(net.nodeX[node]! - gx, net.nodeZ[node]! - gz) / FASTEST;
      if (key > dist[l]! + rest + 1e-6) continue; // (a quicker way here was found since)
      const light = net.nodeFlags[node]! & NODE_SIGNAL ? LIGHT_S : 0;
      for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
        const m = L.outList[k]!;
        if (m === (l ^ 1) || !L.valid[m] || (acc && acc[m >> 1]! & fb)) continue;
        if (dead[m] && m !== g) continue;
        if (stamp[m] === gen && dist[m]! <= dist[l]!) continue;
        if (turnsBack(net, L, J, l, m, ent[l]!)) continue;
        let d = dist[l]! + light + this.cost(m, hour);
        if (Math.abs(turnAngle(net, l, m)) > TURN_RAD) d += TURN_S;
        if (this.late[m >> 1] === this.lateNo) d += AGAIN_S;
        if (L.cls[m] === SERVICE && L.cls[l] !== SERVICE && m !== g) d += SERVICE_S;
        if (stamp[m] === gen && dist[m]! <= d) continue;
        stamp[m] = gen;
        dist[m] = d;
        from[m] = l;
        ent[m] = M?.passing[m] ? (M.passing[l] && ent[l]! >= 0 ? ent[l]! : l) : -1;
        const b = L.to[m]!;
        this.push(m, m === g ? d : d + Math.hypot(net.nodeX[b]! - gx, net.nodeZ[b]! - gz) / FASTEST);
      }
    }
    if (!got) return false;
    let n = 1;
    for (let l = g; from[l]! >= 0; l = from[l]!) n++;
    // the first WAY links of it
    let k = n - 1;
    for (let l = g; k >= 0; l = from[l]!, k--) if (k < WAY) this.way[slot * WAY + k] = l;
    this.n[slot] = Math.min(n, WAY);
    return true;
  }
}
