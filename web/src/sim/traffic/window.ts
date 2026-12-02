// The traffic side of the LOD window (ARCHITECTURE §7.3b):
// - links under the window are found through the link grid;
// - each lane in the buffer is filled to the macro density of the hour, one vehicle per lane per
//   tick, only at points in the buffer (never in view), at the equilibrium speed for that density;
// - in view, vehicles enter only at natural sources: dead-end service roads (garages, courtyards)
//   and the network's edge, dissolving in;
// - over budget, vehicles are thinned only in the buffer;
// - after a jump the new view is seeded at once (the renderer has faded the agents out meanwhile).
import { NODE_BOUNDARY, type NetworkData } from '../data/network';
import { FLAG_SOURCE } from '../protocol';
import { KIND, kindLook } from '../kinds';
import { ZONE_OUTSIDE, ZONE_VISIBLE } from '../lod-window';
import type { SimWorld } from '../world';
import type { Demand } from './demand';
import { equilibriumSpeed, IDM } from './idm';
import { LANE_W, linkPoint, type Links } from './links';
import type { Vehicles } from './vehicles';

const GRID = 100;
/** chooseNext's answer for "leave the network here" (vehicles keep -1 for "not chosen yet"). */
export const SINK = -2;
const SPAWN_TRIES = 3;
/** Seconds between source spawns on one link (in view). */
const SOURCE_EVERY_S = 12;
/** Ticks after a jump during which the target view is seeded like a buffer. */
const SEED_TICKS = 15;

export class TrafficWindow {
  private readonly stamp: Uint32Array;
  private gen = 0;
  /** Links under the current window (refreshed every tick). */
  private readonly list: Int32Array;
  private listN = 0;
  /** Per link: true for a natural source (dead-end service road, edge of the network). */
  private readonly source: Uint8Array;
  private readonly lastSource: Float32Array;
  private readonly pt = new Float64Array(5);
  private seed = 0;
  /** True while the view is seeded after a jump (this tick). */
  seeding = false;
  private t = 0;
  private spawned = 0;
  private thinned = 0;
  private sourced = 0;
  private turn = 0;
  /** Per road class: how many hidden vehicles to thin this tick. */
  private readonly quota = new Int32Array(10);

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    private readonly demand: Demand,
    private readonly budget: number,
  ) {
    this.stamp = new Uint32Array(L.n);
    this.list = new Int32Array(L.n);
    this.source = new Uint8Array(L.n);
    this.lastSource = new Float32Array(L.n).fill(-1e9);
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l]) continue;
      const a = L.from[l]!;
      // a link leaving a node whose only other link is its own reverse: a dead end (garage, yard)
      const outs = L.outStart[a + 1]! - L.outStart[a]!;
      const ins = L.inStart[a + 1]! - L.inStart[a]!;
      const deadEnd = outs <= 1 && ins <= 1;
      if ((deadEnd && L.cls[l]! >= 7) || net.nodeFlags[a]! & NODE_BOUNDARY) this.source[l] = 1;
    }
  }

  /** Next link at the end of l, weighted by flow; SINK at a sink (edge of the network, dead end). */
  chooseNext(w: SimWorld, l: number, hour: number): number {
    const L = this.L;
    const node = L.to[l]!;
    if (this.net.nodeFlags[node]! & NODE_BOUNDARY) return SINK;
    let total = 0;
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m !== (l ^ 1)) total += this.demand.turnWeight(m, hour);
    }
    if (total <= 0) {
      // dead end: small roads end in a garage or yard (sink); bigger ones turn back
      if (L.cls[l]! >= 7 || !L.valid[l ^ 1]) return SINK;
      return l ^ 1;
    }
    let r = w.rng.next() * total;
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (l ^ 1)) continue;
      r -= this.demand.turnWeight(m, hour);
      if (r <= 0) return m;
    }
    return SINK;
  }

  private collect(w: SimWorld): void {
    const L = this.L;
    const b = w.window.bbox;
    const gen = ++this.gen;
    this.listN = 0;
    const c0 = Math.max(0, Math.floor((b[0]! - L.minX) / GRID));
    const c1 = Math.min(L.cols - 1, Math.floor((b[2]! - L.minX) / GRID));
    const r0 = Math.max(0, Math.floor((b[1]! - L.minZ) / GRID));
    const r1 = Math.min(L.rows - 1, Math.floor((b[3]! - L.minZ) / GRID));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const cell = r * L.cols + c;
        for (let k = L.gridStart[cell]!; k < L.gridStart[cell + 1]!; k++) {
          const l = L.gridList[k]!;
          if (this.stamp[l] === gen) continue;
          this.stamp[l] = gen;
          this.list[this.listN++] = l;
        }
      }
  }

  update(w: SimWorld, V: Vehicles, owner: number, hour: number): void {
    if (!w.window.ready) return;
    this.t += w.dt;
    if (w.jumped) this.seed = SEED_TICKS;
    this.collect(w);
    const seeding = (this.seeding = this.seed > 0);
    if (seeding) this.seed--;
    V.sort(this.L);
    const L = this.L;
    // start at a rotating offset: near the budget, every part of the window gets its turn
    const n = this.listN;
    const k0 = n ? (this.turn = (this.turn + 7919) % n) : 0;
    for (let j = 0; j < n && V.live < this.budget; j++) {
      const k = k0 + j < n ? k0 + j : k0 + j - n;
      const l = this.list[k]!;
      const dens = this.demand.density(l, hour);
      const len = L.length[l]!;
      for (let lane = 0; lane < L.lanes[l]!; lane++) {
        const key = L.laneBase[l]! + lane;
        const count = V.laneStart[key + 1]! - V.laneStart[key]!;
        // stochastic rounding with a fixed per-lane fraction: short streets get a car only sometimes
        const target = Math.floor(dens * len + this.frac(key));
        if (count >= target) continue;
        this.trySpawn(w, V, owner, l, lane, dens, seeding);
      }
      if (this.source[l] && !seeding) this.trySource(w, V, owner, l, hour);
    }
    if (V.live > this.budget) this.thin(w, V);
  }

  /** Links under the current window (valid until the next update). */
  get links(): Int32Array {
    return this.list;
  }

  get linkCount(): number {
    return this.listN;
  }

  /** Fixed fraction in [0, 1) per lane key. */
  private frac(key: number): number {
    return (Math.imul(key + 1, 2654435761) >>> 8) / 16777216;
  }

  private pickKind(w: SimWorld): number {
    const r = w.rng.next();
    return r < 0.84 ? KIND.car : r < 0.92 ? KIND.van : r < 0.97 ? KIND.taxi : KIND.truck;
  }

  /** One vehicle on (l, lane) at a random point in the buffer with room in front and behind. */
  private trySpawn(
    w: SimWorld,
    V: Vehicles,
    owner: number,
    l: number,
    lane: number,
    dens: number,
    seeding: boolean,
  ): void {
    const L = this.L;
    const len = L.length[l]!;
    const spacing = 1 / Math.max(dens, 1e-4);
    for (let t = 0; t < SPAWN_TRIES; t++) {
      const s = w.rng.next() * len;
      linkPoint(this.net, L, l, s, L.offset0[l]! + lane * LANE_W, 0, this.pt);
      if (
        seeding
          ? w.window.zone(this.pt[0]!, this.pt[2]!) === ZONE_OUTSIDE
          : !w.window.hidden(this.pt[0]!, this.pt[2]!)
      )
        continue;
      const kind = this.pickKind(w);
      const vlen = kindLook(kind).length;
      if (!this.roomAt(V, l, lane, s, vlen, Math.min(spacing, 30))) continue;
      const v = equilibriumSpeed(spacing, vlen, L.speed[l]!);
      this.spawnAt(w, V, owner, kind, l, lane, s, v, 0);
      this.spawned++;
      return;
    }
  }

  /** A vehicle leaves a garage, courtyard or the network edge, dissolving in (rate-limited). */
  private trySource(w: SimWorld, V: Vehicles, owner: number, l: number, hour: number): void {
    const L = this.L;
    if (this.t - this.lastSource[l]! < SOURCE_EVERY_S) return;
    const a = L.from[l]!;
    if (w.window.zone(this.net.nodeX[a]!, this.net.nodeZ[a]!) !== ZONE_VISIBLE) return;
    // rate follows the hour's demand on the road it feeds into
    if (w.rng.next() > Math.min(1, this.demand.density(l, hour) * 400)) return;
    this.lastSource[l] = this.t;
    const kind = this.pickKind(w);
    if (!this.roomAt(V, l, 0, 0, kindLook(kind).length, 8)) return;
    this.spawnAt(w, V, owner, kind, l, 0, kindLook(kind).length, 2, FLAG_SOURCE);
    this.sourced++;
  }

  /** No vehicle within `room` metres of s on this lane (lane arrays sorted by s this tick). */
  roomAt(V: Vehicles, l: number, lane: number, s: number, vlen: number, room: number): boolean {
    const key = this.L.laneBase[l]! + lane;
    const need = Math.max(room, vlen + IDM.s0 + 2);
    for (let r = V.laneStart[key]!; r < V.laneStart[key + 1]!; r++) {
      const j = V.order[r]!;
      if (V.alive[j] && Math.abs(V.s[j]! - s) < need) return false;
    }
    return true;
  }

  private spawnAt(
    w: SimWorld,
    V: Vehicles,
    owner: number,
    kind: number,
    l: number,
    lane: number,
    s: number,
    v: number,
    flags: number,
  ): void {
    const i = V.add();
    if (i < 0) return;
    const slot = w.agents.spawn(owner, kind, flags);
    if (slot < 0) {
      V.remove(i);
      return;
    }
    const L = this.L;
    V.slot[i] = slot;
    V.kind[i] = kind;
    V.link[i] = l;
    V.lane[i] = lane;
    V.s[i] = s;
    V.v[i] = v;
    V.len[i] = kindLook(kind).length;
    V.v0f[i] = 0.85 + w.rng.next() * 0.3;
    V.lat[i] = L.offset0[l]! + lane * LANE_W;
    linkPoint(this.net, L, l, s, V.lat[i]!, 0, this.pt);
    V.heading[i] = this.pt[3]!;
    V.hint[i] = this.pt[4]!;
    w.agents.set(slot, this.pt[0]!, 0, this.pt[2]!, this.pt[3]!);
  }

  /**
   * Over budget: remove vehicles hidden in the buffer (never in view), on the smallest roads first.
   * Two passes: count the hidden vehicles per class and share the excess out from class 9 down, then
   * remove that many per class.
   */
  private thin(w: SimWorld, V: Vehicles): void {
    const L = this.L;
    const q = this.quota;
    const pos = w.agents.pos;
    q.fill(0);
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const o = V.slot[i]! * 4;
      if (w.window.hidden(pos[o]!, pos[o + 2]!)) q[L.cls[V.link[i]!]!]!++;
    }
    let excess = V.live - this.budget;
    for (let cls = 9; cls >= 0; cls--) {
      const take = Math.min(q[cls]!, Math.max(excess, 0));
      q[cls] = take;
      excess -= take;
    }
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const cls = L.cls[V.link[i]!]!;
      if (q[cls]! <= 0) continue;
      const slot = V.slot[i]!;
      if (!w.window.hidden(pos[slot * 4]!, pos[slot * 4 + 2]!)) continue;
      q[cls]!--;
      w.agents.despawn(slot, false);
      V.remove(i);
      this.thinned++;
    }
  }

  stats(): Record<string, number> {
    return { windowLinks: this.listN, spawned: this.spawned, sourced: this.sourced, thinned: this.thinned };
  }
}
