// The traffic side of the LOD window (ARCHITECTURE §7.3b):
// - links under the window are found through the link grid;
// - each lane in the buffer is filled to the macro density of the hour, one vehicle per lane per
//   tick, only at points in the buffer (never in view), at the equilibrium speed for that density;
// - in view, vehicles enter only at natural sources: dead-end service roads (garages, courtyards)
//   and the network's edge, dissolving in;
// - over budget, vehicles are thinned only in the buffer;
// - after a jump the new view is seeded at once (the renderer has faded the agents out meanwhile).
import { EDGE_TRAM, NODE_BOUNDARY, type NetworkData } from '../data/network';
import { FLAG_DRAPE, FLAG_SOURCE, JUMP_SEED_TICKS } from '../protocol';
import { KIND, laneLength } from '../kinds';
import { Hitches } from './hitch';
import { ZONE_OUTSIDE } from '../lod-window';
import type { SimWorld } from '../world';
import type { Demand } from './demand';
import { equilibriumSpeed, IDM } from './idm';
import { collectLinks, LANE_W, linkPoint, linkXZ, segLevel, type Links } from './links';
import type { Vehicles } from './vehicles';

/**
 * First lane cars use on link l: on a street with tram tracks and two or more lanes per direction the
 * inner lane (lane 0, where the tracks run) is left to the trams.
 */
export function carLane0(net: NetworkData, L: Links, l: number): number {
  return net.edgeFlags[l >> 1]! & EDGE_TRAM && L.lanes[l]! >= 2 ? 1 : 0;
}

/** chooseNext's answer for "leave the network here" (vehicles keep -1 for "not chosen yet"). */
export const SINK = -2;
/** The longest road vehicle (m): a bus or truck straddling a node reaches this far back into the link. */
const MAX_LEN_M = 12;
const SPAWN_TRIES = 3;
/** The shortest road vehicle (m, a car): trySpawn keeps a vehicle's length and more off the link's start. */
const MIN_LEN_M = 4;
/** Links shorter than this can never take a spawn (trySpawn's clearances from both ends). */
const MIN_SPAWN_LEN_M = MIN_LEN_M + IDM.s0 + 2 + MAX_LEN_M + IDM.s0 + 2;
/** No car is spawned with a transit section's middle nearer than this (m): half a T3 and half a car. */
const TRANSIT_CLEAR_M = 9.5;
/** ... and no other car's middle nearer than this (m): a car length and a little. */
const CAR_CLEAR_M = 5;
/** Seconds between source spawns on one link (in view). */
const SOURCE_EVERY_S = 12;
/** Links scanned for spawns per tick at least (a third of the window's otherwise). */
const LINKS_MIN = 400;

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
  /** Trailers of articulated lorries (made with the first one). */
  hitches: Hitches | null = null;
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
    this.dead = new Uint8Array(L.n);
    this.shownRev = new Int32Array(L.n).fill(-1);
    this.shown = new Uint8Array(L.n);
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l]) continue;
      const a = L.from[l]!;
      // a link leaving a node whose only other link is its own reverse: a dead end (garage, yard)
      const outs = L.outStart[a + 1]! - L.outStart[a]!;
      const ins = L.inStart[a + 1]! - L.inStart[a]!;
      const deadEnd = outs <= 1 && ins <= 1;
      if ((deadEnd && L.cls[l]! >= 7) || net.nodeFlags[a]! & NODE_BOUNDARY) this.source[l] = 1;
      // a link into a dead end (no way on but back) that is no garage road nor the network's edge
      const b = L.to[l]!;
      let on = 0;
      for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) if (L.outList[k] !== (l ^ 1)) on++;
      if (!on && L.cls[l]! < 8 && !(net.nodeFlags[b]! & NODE_BOUNDARY)) this.dead[l] = 1;
    }
  }

  /** Per link: it ends in a dead end that is not a garage road or the network's edge. */
  private readonly dead: Uint8Array;
  /** Per link: 1 if every lane point lies in view (shownWhole), valid for window revision shownRev. */
  private readonly shownRev: Int32Array;
  private readonly shown: Uint8Array;

  /**
   * Link l lies wholly where nothing may appear unfaded: every vertex inside the view grown by the
   * guard band (a convex region) by more than any of its lane points' offset (mitred corners reach up
   * to twice the lane offset), so no spawn try on it can find a hidden point. Lanes in view failed
   * their three tries every tick, each a polyline walk. Cached per window revision.
   */
  private shownWhole(w: SimWorld, l: number): boolean {
    const rev = w.window.rev;
    if (this.shownRev[l] === rev) return this.shown[l] === 1;
    this.shownRev[l] = rev;
    const L = this.L;
    const net = this.net;
    const o0 = L.offset0[l]!;
    const lat = Math.max(Math.abs(o0), Math.abs(o0 + (L.lanes[l]! - 1) * LANE_W));
    const inset = 2 * lat + 1;
    const e = l >> 1;
    let all = 1;
    for (let k = net.vertStart[e]!; k < net.vertStart[e + 1]! && all; k++)
      if (!w.window.shownWithin(net.vx[k]!, net.vz[k]!, inset)) all = 0;
    this.shown[l] = all;
    return all === 1;
  }

  /** Next link at the end of l, weighted by flow; SINK at a sink (edge of the network, dead end). */
  chooseNext(w: SimWorld, l: number, hour: number): number {
    const L = this.L;
    const node = L.to[l]!;
    if (this.net.nodeFlags[node]! & NODE_BOUNDARY) return SINK;
    // streets that end in a dead end are taken only when there is no other way on: cars drove into
    // them and stood at the end with a queue behind (user 2026-12-09)
    let total = 0;
    let open = 0;
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (l ^ 1)) continue;
      const wgt = this.demand.turnWeight(m, hour);
      total += wgt;
      if (!this.dead[m]) open += wgt;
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
      if (m === (l ^ 1) || (skipDead && this.dead[m])) continue;
      r -= this.demand.turnWeight(m, hour);
      if (r <= 0) return m;
    }
    return SINK;
  }

  /** Window revision the link list was collected for (the list only changes with the window). */
  private listRev = -1;
  private collect(w: SimWorld): void {
    if (w.window.rev === this.listRev) return;
    this.listRev = w.window.rev;
    this.listN = collectLinks(this.L, w.window.bbox, this.stamp, ++this.gen, this.list);
  }

  /** Per link: density at `densHour` (it changes only when the traffic hour is refreshed). */
  private densHour = NaN;
  private densStamp = new Uint32Array(0);
  private densGen = 0;
  private densVal = new Float32Array(0);
  private density(l: number, hour: number): number {
    if (hour !== this.densHour) {
      this.densHour = hour;
      this.densGen++;
      if (this.densStamp.length !== this.L.n) {
        this.densStamp = new Uint32Array(this.L.n);
        this.densVal = new Float32Array(this.L.n);
      }
    }
    if (this.densStamp[l] !== this.densGen) {
      this.densStamp[l] = this.densGen;
      this.densVal[l] = this.demand.density(l, hour);
    }
    return this.densVal[l]!;
  }

  update(w: SimWorld, V: Vehicles, owner: number, hour: number): void {
    if (!w.window.ready) return;
    this.t += w.dt;
    if (w.jumped) this.seed = JUMP_SEED_TICKS;
    this.collect(w);
    const seeding = (this.seeding = this.seed > 0);
    if (seeding) this.seed--;
    V.sort(this.L);
    const L = this.L;
    // a third of the window's links a tick, from where the last tick stopped (every link is seen
    // within 3 ticks; scanning all ~10k each tick cost ~1 ms at the budget, M5 part 1); seeding scans all
    const n = this.listN;
    const k0 = n ? this.turn % n : 0;
    const scan = seeding ? n : Math.min(n, Math.max(LINKS_MIN, Math.ceil(n / 3)));
    let j = 0;
    for (; j < scan && V.live < this.budget; j++) {
      const k = k0 + j < n ? k0 + j : k0 + j - n;
      const l = this.list[k]!;
      const len = L.length[l]!;
      // too short for any vehicle clear of both ends (trySpawn): its tries could only fail
      if (len < MIN_SPAWN_LEN_M) continue;
      if (!seeding && this.shownWhole(w, l)) continue;
      const dens = this.density(l, hour);
      for (let lane = carLane0(this.net, L, l); lane < L.lanes[l]!; lane++) {
        const key = L.laneBase[l]! + lane;
        const count = V.laneStart[key + 1]! - V.laneStart[key]!;
        // stochastic rounding with a fixed per-lane fraction: short streets get a car only sometimes
        const target = Math.floor(dens * len + this.frac(key));
        if (count >= target) continue;
        this.trySpawn(w, V, owner, l, lane, dens, seeding);
      }
      if (this.source[l] && !seeding) this.trySource(w, V, owner, l, hour);
    }
    this.turn = n ? (k0 + j) % n : 0;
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

  /**
   * Vehicle mix on central streets (delivery_profiles.yaml vehicle-mix-prague: 2.06 % lorries counted
   * by TSK, the split and the van share are estimates): vans 7.5 %, 3.5 t box trucks 1.5 %, rigid
   * lorries 0.7 % (7.5 t) and 0.9 % (12–18 t), articulated 0.3 %, taxis 5 %.
   */
  private pickKind(w: SimWorld): number {
    const r = w.rng.next();
    if (r < 0.841) return KIND.car;
    if (r < 0.916) return KIND.van;
    if (r < 0.966) return KIND.taxi;
    if (r < 0.981) return KIND.truck35;
    if (r < 0.988) return KIND.truck;
    if (r < 0.997) return KIND.truck18;
    return KIND.tractor;
  }

  /** One vehicle on (l, lane) at a random point in the buffer with room in front and behind; false if none. */
  private trySpawn(
    w: SimWorld,
    V: Vehicles,
    owner: number,
    l: number,
    lane: number,
    dens: number,
    seeding: boolean,
  ): boolean {
    const L = this.L;
    const len = L.length[l]!;
    const spacing = 1 / Math.max(dens, 1e-4);
    for (let t = 0; t < SPAWN_TRIES; t++) {
      const s = w.rng.next() * len;
      // never within a car's room of either end: a vehicle just past the node still has its body on
      // this link (its front on the next one), and roomAt sees only this link (a car was spawned at
      // 11 m/s 1.8 m behind one standing there, user 2026-12-09). Tested first with the shortest
      // vehicle: it is cheap and fails often on short links
      if (s < MIN_LEN_M + IDM.s0 + 2 || len - s < MAX_LEN_M + IDM.s0 + 2) continue;
      // where the lane line is (x, z only: no corner curve, heading or height for the zone test)
      linkXZ(this.net, L, l, s, L.offset0[l]! + lane * LANE_W, this.pt);
      if (
        seeding
          ? w.window.zone(this.pt[0]!, this.pt[2]!) === ZONE_OUTSIDE
          : !w.window.hidden(this.pt[0]!, this.pt[2]!)
      )
        continue;
      const kind = this.pickKind(w);
      const vlen = laneLength(kind);
      const room = Math.min(spacing, 30);
      if (s < vlen + IDM.s0 + 2) continue;
      if (!this.roomAt(V, l, lane, s, vlen, room)) continue;
      linkPoint(this.net, L, l, s, L.offset0[l]! + lane * LANE_W, 0, this.pt);
      if (this.transitNear(w, l, this.pt)) continue;
      // no faster than it could stop for a standing vehicle just past the link's end
      const v = Math.min(
        equilibriumSpeed(spacing, vlen, L.speed[l]!),
        Math.sqrt(2 * IDM.b * (len - s - IDM.s0)),
      );
      // every seeding spawn dissolves in: the window the sim seeds by can lag the camera after a fly-to, and an
      // unfaded spawn there popped in once its first frame was drawn on the ground (e2e pan test, 2026-12-09)
      const flags = seeding ? FLAG_SOURCE : 0;
      this.spawnAt(w, V, owner, kind, l, lane, s, v, flags);
      this.spawned++;
      return true;
    }
    return false;
  }

  /** A vehicle leaves a garage, courtyard or the network edge out of view (rate-limited). */
  private trySource(w: SimWorld, V: Vehicles, owner: number, l: number, hour: number): void {
    const L = this.L;
    if (this.t - this.lastSource[l]! < SOURCE_EVERY_S) return;
    const a = L.from[l]!;
    // only out of view: a car dissolving in on a street in view was one "popping out of nowhere"
    // (user 2026-12-10); a dead end or the network's edge is a garage or the rest of the city
    if (!w.window.hidden(this.net.nodeX[a]!, this.net.nodeZ[a]!)) return;
    // rate follows the hour's demand on the road it feeds into
    if (w.rng.next() > Math.min(1, this.density(l, hour) * 400)) return;
    this.lastSource[l] = this.t;
    const kind = this.pickKind(w);
    const kerb = L.lanes[l]! - 1;
    linkPoint(this.net, L, l, laneLength(kind), L.offset0[l]! + kerb * LANE_W, 0, this.pt);
    if (!w.window.hidden(this.pt[0]!, this.pt[2]!)) return;
    if (!this.roomAt(V, l, kerb, 0, laneLength(kind), 8) || this.transitNear(w, l, this.pt)) return;
    this.spawnAt(w, V, owner, kind, l, kerb, laneLength(kind), 2, FLAG_SOURCE);
    this.sourced++;
  }

  /**
   * A tram, bus or train body near the point in `pt` (on link l's level), or another car's middle
   * within CAR_CLEAR_M: cars were spawned inside trams standing out of view and then rode along
   * inside them, and a car leaving the kerb on the inside of a bend was put on top of the car ahead
   * (roomAt measures along the link's centre line, user 2026-12-09).
   */
  transitNear(w: SimWorld, l: number, pt: Float64Array): boolean {
    const lvl = segLevel(this.net, l, pt[4]!);
    if (w.obstacles.vehicleNear(pt[0]!, pt[2]!, TRANSIT_CLEAR_M, lvl, true)) return true;
    return w.obstacles.vehicleNear(pt[0]!, pt[2]!, CAR_CLEAR_M, lvl, false);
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

  /**
   * Editor: a vehicle of `kind` on the drivable link nearest (x, z) (within 40 m), at the nearest point,
   * in the first car lane of the link's direction whose start lies nearer. False when nothing is near
   * or the lane has no room there.
   */
  spawnNear(w: SimWorld, V: Vehicles, owner: number, kind: number, x: number, z: number): boolean {
    const net = this.net;
    const L = this.L;
    let best = 40 * 40;
    let bl = -1;
    let bs = 0;
    for (let l = 0; l < L.n; l += 2) {
      const e = l >> 1;
      if (!L.valid[l] && !L.valid[l + 1]) continue;
      let acc = 0;
      for (let k = net.vertStart[e]!; k < net.vertStart[e + 1]! - 1; k++) {
        const ax = net.vx[k]!;
        const az = net.vz[k]!;
        const dx = net.vx[k + 1]! - ax;
        const dz = net.vz[k + 1]! - az;
        const len2 = dx * dx + dz * dz || 1;
        const u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
        const d2 = (ax + u * dx - x) ** 2 + (az + u * dz - z) ** 2;
        if (d2 < best) {
          best = d2;
          bl = L.valid[l] ? l : l + 1;
          bs = acc + u * Math.sqrt(len2);
        }
        acc += Math.sqrt(len2);
      }
    }
    if (bl < 0) return false;
    if (bl & 1) bs = L.length[bl]! - bs; // the reverse link runs from the edge's far end
    const len = laneLength(kind);
    const s = Math.min(Math.max(bs, len), L.length[bl]!);
    const lane = carLane0(net, L, bl);
    if (V.live >= V.cap || !this.roomAt(V, bl, lane, s, len, len + 2)) return false;
    this.spawnAt(w, V, owner, kind, bl, lane, s, 0, 0);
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
    V.len[i] = laneLength(kind);
    V.v0f[i] = 0.85 + w.rng.next() * 0.3;
    V.lat[i] = L.offset0[l]! + lane * LANE_W;
    linkPoint(this.net, L, l, s, V.lat[i]!, 0, this.pt);
    V.heading[i] = this.pt[3]!;
    V.hint[i] = this.pt[4]!;
    // its first snapshot already on the ground: it was sent at height 0 (≈ 190 m under the streets)
    // until the next placement, and drawn there for a frame
    const drape = Number.isNaN(this.pt[1]!);
    w.agents.set(slot, this.pt[0]!, drape ? 0 : this.pt[1]!, this.pt[2]!, this.pt[3]!);
    if (drape) w.agents.flags[slot] = w.agents.flags[slot]! | FLAG_DRAPE;
    // in the obstacle grid at once: a tram given its vehicles later this tick checks for it
    w.obstacles.update(slot);
    if (kind === KIND.tractor) {
      this.hitches ??= new Hitches(w.agents.capacity);
      this.hitches.attach(w, owner, slot);
    }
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
