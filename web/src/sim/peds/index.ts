// Pedestrians (ARCHITECTURE §7.6): archetype state machines near the camera only. People walk the
// walkable graph (peds.bin, else the sidewalks of the road network) towards goals picked from the
// activity spots by archetype and hour, stand, sit or take photos there, and go in at doors (cafés,
// shops, schools, stops), fading out. The LOD window rules are the traffic ones: spawns are hidden in
// the buffer, or at doors in view dissolving in; silent removals only where hidden or far outside.
import { fetchBinary } from '../../data/decode';
import { pragueParts } from '../../core/clock';
import { FLAG_DRAPE, FLAG_SOURCE, FLAG_UNDERGROUND, POSE_SHIFT } from '../protocol';
import { ZONE_OUTSIDE, ZONE_VISIBLE } from '../lod-window';
import { decodeNetwork, EDGE_TUNNEL } from '../data/network';
import { decodePeds, pedsFromNetwork, type PedData } from '../data/peds';
import { buildLinks, collectLinks, linkPoint, type Links } from '../traffic/links';
import type { SimSystem, SimWorld } from '../world';
import { Walkers } from './walkers';
import {
  ARCH,
  archKind,
  GOALS,
  HOURLY,
  indoor,
  POSE,
  pull,
  REACH,
  sampleArch,
  SPEED,
  stayAt,
} from './archetypes';

/** People per metre of walkway at the daily peak, by walkway type 0–7 (estimates). */
const DENSITY = [0, 0.02, 0.012, 0.08, 0.01, 0.006, 0.02, 0.003];
/** Extra people on an edge per unit of spot weight (255 = a big sight: about 3 more people). */
const SPOT_PEOPLE = 3 / 255;
/** Seconds between door spawns on one edge (in view). */
const DOOR_EVERY_S = 15;
/** Typical seconds a person spends on one street (door spawn rate). */
const STREET_S = 240;
const SEED_TICKS = 15;
const GOAL_TRIES = 8;
const ARRIVE_M = 1.5;

export class PedSystem implements SimSystem {
  readonly name = 'peds';
  data: PedData | null = null;
  links: Links | null = null;
  P: Walkers | null = null;
  private owner = 0;
  private hour = 8;
  private hourTick = -1000;
  private t = 0;
  private seed = 0;
  /** Peak people per metre per edge (walkway type and spots on it). */
  private dens = new Float32Array(0);
  /** People per edge now (both directions). */
  private count = new Int32Array(0);
  private lastDoor = new Float32Array(0);
  /** Spots per edge (CSR). */
  private spotStart = new Int32Array(0);
  private spotList = new Int32Array(0);
  private stamp = new Uint32Array(0);
  private gen = 0;
  private list = new Int32Array(0);
  private listN = 0;
  private readonly pt = new Float64Array(5);
  private counters = {
    spawned: 0,
    doors: 0,
    wentIn: 0,
    removedFar: 0,
    removedDone: 0,
    thinned: 0,
    fillTries: 0,
  };

  async init(w: SimWorld, owner: number): Promise<void> {
    this.owner = owner;
    if (!w.budget.peds) return;
    try {
      if (w.data.peds) this.setData(decodePeds(await fetchBinary(w.data.peds)), w.budget.peds);
      else if (w.data.network)
        this.setData(pedsFromNetwork(decodeNetwork(await fetchBinary(w.data.network))), w.budget.peds);
    } catch (err) {
      console.warn('pedestrian data not loaded', err);
    }
  }

  setData(d: PedData, budget: number): void {
    const L = buildLinks(d.net);
    const E = d.net.edgeFrom.length;
    this.data = d;
    this.links = L;
    this.P = new Walkers(budget);
    this.count = new Int32Array(E);
    this.lastDoor = new Float32Array(E).fill(-1e9);
    this.stamp = new Uint32Array(L.n);
    this.list = new Int32Array(L.n);
    const S = d.spotKind.length;
    this.spotStart = new Int32Array(E + 1);
    for (let i = 0; i < S; i++) this.spotStart[d.spotEdge[i]! + 1]!++;
    for (let e = 0; e < E; e++) this.spotStart[e + 1]! += this.spotStart[e]!;
    const fill = this.spotStart.slice(0, E);
    this.spotList = new Int32Array(S);
    for (let i = 0; i < S; i++) this.spotList[fill[d.spotEdge[i]!]!++] = i;
    this.dens = new Float32Array(E);
    for (let e = 0; e < E; e++) {
      const len = Math.max(L.length[2 * e]!, 1);
      let extra = 0;
      for (let k = this.spotStart[e]!; k < this.spotStart[e + 1]!; k++)
        extra += d.spotWeight[this.spotList[k]!]! * SPOT_PEOPLE;
      this.dens[e] = (DENSITY[d.net.edgeCls[e]!] ?? 0) + (DENSITY[d.net.edgeCls[e]!] ? extra / len : 0);
    }
  }

  tick(w: SimWorld, dt: number): void {
    const P = this.P;
    if (!P || !this.links) return;
    if (w.tick - this.hourTick >= 50) {
      this.hour = Math.floor(pragueParts(w.time).hours) % 24;
      this.hourTick = w.tick;
    }
    this.t += dt;
    if (dt > 0) for (let i = 0; i < P.n; i++) if (P.alive[i]) this.step(w, i, dt);
    this.place(w);
    if (!w.window.ready) return;
    if (w.jumped) this.seed = SEED_TICKS;
    const seeding = this.seed > 0;
    if (seeding) this.seed--;
    this.collect(w);
    this.fill(w, seeding);
    if (P.live > P.cap - 8) this.thin(w);
  }

  /** One person for dt seconds: walking on, arriving, staying. */
  private step(w: SimWorld, i: number, dt: number): void {
    const P = this.P!;
    const L = this.links!;
    if (P.timer[i]! > 0) {
      P.timer[i] = P.timer[i]! - dt;
      if (P.timer[i]! > 0) return;
      P.pose[i] = POSE.walk;
      this.nextGoal(w, i);
      return;
    }
    let l = P.link[i]!;
    let s = P.s[i]! + P.v[i]! * dt;
    // on the goal's edge: walk to its point, turning round if it is behind
    if (l >> 1 === P.goalEdge[i]) {
      const target = l & 1 ? L.length[l]! - P.goalS[i]! : P.goalS[i]!;
      if (target < P.s[i]! - ARRIVE_M) {
        P.link[i] = l ^= 1;
        s = L.length[l]! - P.s[i]!;
        P.sign[i] = -P.sign[i]!;
      } else if (s >= target - ARRIVE_M) {
        P.s[i] = Math.min(target, L.length[l]!);
        this.arrive(w, i);
        return;
      }
    }
    while (s >= L.length[l]!) {
      s -= L.length[l]!;
      const n = this.chooseNext(w, i, l);
      if (n < 0) {
        s = L.length[l]!;
        break;
      }
      this.count[l >> 1]!--;
      this.count[n >> 1]!++;
      if (n === (l ^ 1)) P.sign[i] = -P.sign[i]!;
      P.link[i] = l = n;
      P.hint[i] = 0;
    }
    P.s[i] = s;
  }

  /** Next link at the end of l: towards the goal, with some wander; back only at a dead end. */
  private chooseNext(w: SimWorld, i: number, l: number): number {
    const P = this.P!;
    const L = this.links!;
    const net = this.data!.net;
    const node = L.to[l]!;
    const gx = P.goalX[i]!;
    const gz = P.goalZ[i]!;
    let best = -1;
    let bestScore = Infinity;
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (l ^ 1) || !this.dens[m >> 1]) continue;
      const far = L.to[m]!;
      const d =
        m >> 1 === P.goalEdge[i]
          ? 0
          : Math.hypot(net.nodeX[far]! - gx, net.nodeZ[far]! - gz) + L.length[m]! * 0.2;
      const score = d + w.rng.next() * 40;
      if (score < bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best >= 0 ? best : L.valid[l ^ 1] ? l ^ 1 : -1;
  }

  /** At the goal: in at a door, or stay a while in a pose. */
  private arrive(w: SimWorld, i: number): void {
    const P = this.P!;
    const spot = P.goalSpot[i]!;
    const kind = spot >= 0 ? this.data!.spotKind[spot]! : 0;
    if (spot >= 0 && indoor(kind) && P.arch[i] !== ARCH.police && P.arch[i] !== ARCH.jogger) {
      this.counters.wentIn++;
      this.remove(w, i, true);
      return;
    }
    const [pose, sec] = stayAt(P.arch[i]!, kind, w.rng.next());
    if (sec > 0) {
      P.pose[i] = pose;
      P.timer[i] = sec;
    } else this.nextGoal(w, i);
  }

  /**
   * A new goal near the person: a few random window links within reach, weighted by the pull of
   * their spots for this archetype; the spot itself, or a random point on a link without one.
   */
  nextGoal(w: SimWorld, i: number): void {
    const P = this.P!;
    const L = this.links!;
    const d = this.data!;
    P.goals[i] = Math.max(0, P.goals[i]! - 1);
    const a = P.arch[i]!;
    const reach2 = REACH[a]! * REACH[a]!;
    const o = P.slot[i]! * 4;
    const px = w.agents.pos[o]!;
    const pz = w.agents.pos[o + 2]!;
    let pick = -1;
    let pickW = 0;
    let total = 0;
    for (let t = 0; t < GOAL_TRIES && this.listN; t++) {
      const l = this.list[Math.floor(w.rng.next() * this.listN)]!;
      const e = l >> 1;
      if (!this.dens[e]) continue;
      const v = d.net.vertStart[e]!;
      const dx = d.net.vx[v]! - px;
      const dz = d.net.vz[v]! - pz;
      if (dx * dx + dz * dz > reach2) continue;
      let wt = 0.3;
      for (let k = this.spotStart[e]!; k < this.spotStart[e + 1]!; k++) {
        const sp = this.spotList[k]!;
        wt += (pull(a, d.spotKind[sp]!) * d.spotWeight[sp]!) / 64;
      }
      total += wt;
      if (w.rng.next() * total < wt) {
        pick = e;
        pickW = wt;
      }
    }
    if (pick < 0) pick = P.link[i]! >> 1;
    let spot = -1;
    if (pickW > 0.3) {
      let best = 0;
      for (let k = this.spotStart[pick]!; k < this.spotStart[pick + 1]!; k++) {
        const sp = this.spotList[k]!;
        const sc = pull(a, d.spotKind[sp]!) * d.spotWeight[sp]! * w.rng.next();
        if (sc > best) {
          best = sc;
          spot = sp;
        }
      }
    }
    P.goalEdge[i] = pick;
    P.goalSpot[i] = spot;
    P.goalS[i] = spot >= 0 ? d.spotS[spot]! : w.rng.next() * L.length[2 * pick]!;
    const v = d.net.vertStart[pick]!;
    const vEnd = d.net.vertStart[pick + 1]! - 1;
    P.goalX[i] = (d.net.vx[v]! + d.net.vx[vEnd]!) / 2;
    P.goalZ[i] = (d.net.vz[v]! + d.net.vz[vEnd]!) / 2;
  }

  /** Agent positions; people far outside, or done and hidden, leave silently. */
  private place(w: SimWorld): void {
    const P = this.P!;
    const L = this.links!;
    const d = this.data!;
    const pt = this.pt;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const l = P.link[i]!;
      const e = l >> 1;
      const lat = d.side[e]! * P.sign[i]! + P.off[i]! * d.width[e]!;
      linkPoint(d.net, L, l, Math.min(P.s[i]!, L.length[l]!), lat, P.hint[i]!, pt);
      P.hint[i] = pt[4]!;
      const far = w.window.farOutside(pt[0]!, pt[2]!);
      if (far || (P.goals[i] === 0 && w.window.hidden(pt[0]!, pt[2]!))) {
        if (far) this.counters.removedFar++;
        else this.counters.removedDone++;
        this.remove(w, i, false);
        continue;
      }
      const slot = P.slot[i]!;
      const drape = Number.isNaN(pt[1]!);
      // standing people face across the walkway now and then (shop windows, a view)
      const h = P.pose[i] === POSE.walk ? pt[3]! : pt[3]! + P.sign[i]! * 1.2;
      w.agents.set(slot, pt[0]!, drape ? 0 : pt[1]!, pt[2]!, h);
      const keep = w.agents.flags[slot]! & FLAG_SOURCE;
      const under = (d.net.edgeFlags[e]! & EDGE_TUNNEL) !== 0;
      w.agents.flags[slot] =
        keep | (drape ? FLAG_DRAPE : 0) | (under ? FLAG_UNDERGROUND : 0) | (P.pose[i]! << POSE_SHIFT);
    }
  }

  private collect(w: SimWorld): void {
    this.listN = collectLinks(this.links!, w.window.bbox, this.stamp, ++this.gen, this.list);
  }

  /** Edges below their density get one person per tick (hidden), doors in view now and then. */
  private fill(w: SimWorld, seeding: boolean): void {
    const P = this.P!;
    const L = this.links!;
    const d = this.data!;
    const hourly = HOURLY[this.hour]!;
    for (let j = 0; j < this.listN && P.live < P.cap; j++) {
      const l = this.list[j]!;
      if (l & 1) continue; // one pass per edge
      const e = l >> 1;
      const dens = this.dens[e]!;
      if (!dens) continue;
      const len = L.length[l]!;
      const target = Math.floor(dens * hourly * len + (Math.imul(e + 3, 2654435761) >>> 8) / 16777216);
      if (this.count[e]! < target && ++this.counters.fillTries)
        this.trySpawn(w, l | (w.rng.next() < 0.5 ? 1 : 0), seeding, 0);
      // doors in view: people come out at about the rate they would leave a street of this
      // density (a few minutes each), and only while it is below its target
      if (seeding || this.count[e]! > target || this.t - this.lastDoor[e]! < DOOR_EVERY_S) continue;
      const v = d.net.vertStart[e]!;
      if (w.window.zone(d.net.vx[v]!, d.net.vz[v]!) !== ZONE_VISIBLE) continue;
      if (w.rng.next() > Math.min(1, (dens * hourly * len * DOOR_EVERY_S) / STREET_S)) continue;
      this.lastDoor[e] = this.t;
      if (this.trySpawn(w, l, false, FLAG_SOURCE)) this.counters.doors++;
    }
  }

  /** One person on link l at a random point: hidden (or anywhere in the window while seeding), or at a door. */
  private trySpawn(w: SimWorld, l: number, seeding: boolean, flags: number): boolean {
    const P = this.P!;
    const L = this.links!;
    const d = this.data!;
    if (!L.valid[l]) return false;
    const e = l >> 1;
    const s = w.rng.next() * L.length[l]!;
    const sign = w.rng.next() < 0.5 ? 1 : -1;
    const off = w.rng.next() - 0.5;
    linkPoint(d.net, L, l, s, d.side[e]! * sign + off * d.width[e]!, 0, this.pt);
    const x = this.pt[0]!;
    const z = this.pt[2]!;
    if (!flags && !(seeding ? w.window.zone(x, z) !== ZONE_OUTSIDE : w.window.hidden(x, z))) return false;
    // a seeding spawn in view dissolves in: on a slow machine seeding can outlast the jump fade
    if (seeding && !w.window.hidden(x, z)) flags |= FLAG_SOURCE;
    const a = sampleArch(this.hour, w.rng.next());
    const i = P.add();
    if (i < 0) return false;
    const slot = w.agents.spawn(this.owner, archKind(a), flags);
    if (slot < 0) {
      P.remove(i);
      return false;
    }
    P.slot[i] = slot;
    P.arch[i] = a;
    P.link[i] = l;
    P.s[i] = s;
    P.sign[i] = sign;
    P.off[i] = off;
    P.v[i] = SPEED[a]! * (0.85 + 0.3 * w.rng.next());
    P.goals[i] = GOALS[a]! + 1;
    w.agents.set(slot, x, Number.isNaN(this.pt[1]!) ? 0 : this.pt[1]!, z, this.pt[3]!);
    this.count[e]!++;
    this.nextGoal(w, i);
    this.counters.spawned++;
    return true;
  }

  /** Near the budget: hidden people go first. */
  private thin(w: SimWorld): void {
    const P = this.P!;
    const pos = w.agents.pos;
    let excess = P.live - (P.cap - 8) + 32;
    for (let i = 0; i < P.n && excess > 0; i++) {
      if (!P.alive[i]) continue;
      const o = P.slot[i]! * 4;
      if (!w.window.hidden(pos[o]!, pos[o + 2]!)) continue;
      this.counters.thinned++;
      this.remove(w, i, false);
      excess--;
    }
  }

  private remove(w: SimWorld, i: number, fade: boolean): void {
    const P = this.P!;
    this.count[P.link[i]! >> 1]!--;
    w.agents.despawn(P.slot[i]!, fade);
    P.remove(i);
  }

  stats(): Record<string, number> {
    return { peds: this.P?.live ?? 0, ...this.counters };
  }

  query(): unknown {
    const P = this.P;
    const arch = new Array<number>(8).fill(0);
    const pose = new Array<number>(4).fill(0);
    if (P)
      for (let i = 0; i < P.n; i++)
        if (P.alive[i]) {
          arch[P.arch[i]!]!++;
          pose[P.pose[i]!]!++;
        }
    return { live: P?.live ?? 0, arch, pose, ...this.counters };
  }
}
