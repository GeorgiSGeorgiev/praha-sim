// Pedestrians (ARCHITECTURE §7.6): archetype state machines near the camera only. People walk the
// walkable graph (peds.bin, else the sidewalks of the road network) towards goals picked from the
// activity spots by archetype and hour, stand, sit or take photos there, and go in at doors (cafés,
// shops, schools, stops), fading out. The LOD window rules are the traffic ones: spawns are hidden in
// the buffer, or at doors in view dissolving in; silent removals only where hidden or far outside.
import { fetchBinary } from '../../data/decode';
import { pragueParts } from '../../core/clock';
import { FLAG_DRAPE, FLAG_SOURCE, FLAG_UNDERGROUND, JUMP_SEED_TICKS, POSE_SHIFT } from '../protocol';
import { ZONE_OUTSIDE, ZONE_VISIBLE } from '../lod-window';
import { LEVEL_GROUND, LEVEL_UNDER } from '../agents';
import { decodeNetwork, EDGE_TUNNEL } from '../data/network';
import {
  decodePeds,
  pedsFromNetwork,
  PF_LEFT_ONLY,
  PF_PRIORITY,
  PF_RIGHT_ONLY,
  WALK,
  type PedData,
} from '../data/peds';
import { buildLinks, collectLinks, linkPoint, type Links } from '../traffic/links';
import type { SimSystem, SimWorld } from '../world';
import { follow, Walkers } from './walkers';
import { makeRoom, shared } from './make-room';
import { stepBack } from './step-back';
import { CrossingSignals } from './crossing-signals';
import { PedSpots } from './spots';
import {
  ARCH,
  ARCH_COUNT,
  archKind,
  GOALS,
  HOURLY,
  indoor,
  POSE,
  sampleArch,
  sampleArchAt,
  SPEED,
  stayAt,
} from './archetypes';

/** Seconds between door spawns on one edge (in view). */
const DOOR_EVERY_S = 15;
/** Typical seconds a person spends on one street (door spawn rate). */
const STREET_S = 240;
const ARRIVE_M = 1.5;
/** The fill stops this many people below the budget (thin() starts 8 below it). */
const FILL_HEADROOM = 48;
/** People wait at a crossing while a vehicle is this close to it (m) … */
const CROSS_CLEAR_M = 9;
/** … but not longer than this (s): then they cross anyway (the cars stop for them; never through). */
const CROSS_MAX_WAIT_S = 25;
/**
 * Trams have priority over people everywhere, also on a zebra (Czech road rules): nobody steps onto a
 * crossing while a tram, bus or train is this close (m), however long they waited (user 2026-12-09:
 * "trams have the advantage and people should move away").
 */
const TRAM_CLEAR_M = 30;
/** A vehicle this close to a crossing's middle stands on it (m). */
const ON_CROSSING_M = 3.5;
/** People waiting to cross stand this far back from the end of their walkway (m). */
const WAIT_BACK_M = 1.5;
/** ... and this much further while a vehicle has nudged them (m). */
const NUDGED_BACK_M = 3;
/** ... unless it stands there this long (a tram at a stop or a red light by the crossing, s). */
const TRAM_MAX_WAIT_S = 60;
/**
 * On a zebra people have priority over cars, yet this share of them waits for the cars near it to
 * pass anyway (user 2026-12-09: "make the people wait from time to time the cars to pass even though
 * they have the right to cross"); per person and crossing.
 */
const ZEBRA_PATIENT = 0.35;

/** A stable 0–1 value per (a, b), no RNG draw (a person's mood at one crossing). */
function hash01(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

export class PedSystem implements SimSystem {
  readonly name = 'peds';
  data: PedData | null = null;
  /** Signalled crossings, once the traffic signals are up (crossing-signals.ts). */
  xsig: CrossingSignals | null = null;
  private xsigRev = 0;
  links: Links | null = null;
  P: Walkers | null = null;
  private owner = 0;
  private hour = 8;
  private hourTick = -1000;
  private t = 0;
  private seed = 0;
  spots: PedSpots | null = null;
  /** People per edge now (both directions). */
  private count = new Int32Array(0);
  private lastDoor = new Float32Array(0);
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
    this.spots = new PedSpots(d, L);
  }

  tick(w: SimWorld, dt: number): void {
    const P = this.P;
    if (!P || !this.links) return;
    if (this.xsig && this.xsigRev !== w.netRev) this.xsig = null; // new signals (editor road edits)
    if (!this.xsig && w.signals && this.data) {
      this.xsig = new CrossingSignals(this.data.net, w.signals);
      this.xsigRev = w.netRev;
    }
    if (w.tick - this.hourTick >= 50) {
      this.hour = Math.floor(pragueParts(w.time).hours) % 24;
      this.hourTick = w.tick;
    }
    this.t += dt;
    let t0 = performance.now();
    if (dt > 0) for (let i = 0; i < P.n; i++) if (P.alive[i]) this.step(w, i, dt);
    t0 = this.lap(0, t0);
    this.place(w);
    t0 = this.lap(1, t0);
    if (!w.window.ready) return;
    if (w.jumped) this.seed = JUMP_SEED_TICKS;
    const seeding = this.seed > 0;
    if (seeding) this.seed--;
    // the window's links and the fill every other tick (one spawn per edge per pass is plenty)
    if (seeding || w.tick % 2 === 0) {
      this.collect(w);
      this.fill(w, seeding);
    }
    if (P.live > P.cap - 8) this.thin(w);
    this.lap(2, t0);
  }

  /** Smoothed ms per tick phase (step, place, fill), for profiling in stats. */
  private readonly prof = new Float64Array(3);
  private lap(k: number, t0: number): number {
    const t = performance.now();
    this.prof[k] = this.prof[k]! * 0.9 + (t - t0) * 0.1;
    return t;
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
    P.still[i] = 0;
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
      const n = P.next[i]! >= 0 ? P.next[i]! : this.spots!.chooseNext(w, P, i, l);
      if (n < 0) {
        s = L.length[l]!;
        P.still[i] = 1;
        break;
      }
      // a crossing: at a signalled one wait for green; never step in front of a tram; on a zebra
      // walk on (cars give way) unless this person is one who lets them pass; elsewhere wait at the
      // kerb while a vehicle is near it (then cross anyway after a while: the cars stop)
      if (this.data!.net.edgeCls[n >> 1] === WALK.crossing) {
        const ce = n >> 1;
        const red = this.xsig !== null && !this.xsig.walk(ce);
        const zebra = (this.data!.walkFlags[ce]! & PF_PRIORITY) !== 0;
        const patient = zebra && hash01(w.agents.id[P.slot[i]!]!, ce) < ZEBRA_PATIENT;
        if (
          red ||
          (P.waitT[i]! < TRAM_MAX_WAIT_S &&
            (this.vehicleAtCrossing(w, ce, TRAM_CLEAR_M, true) ||
              // a car standing on the crossing itself (queued over it): nobody walks through it
              this.vehicleAtCrossing(w, ce, ON_CROSSING_M, false))) ||
          ((!zebra || patient) &&
            P.waitT[i]! < CROSS_MAX_WAIT_S &&
            this.vehicleAtCrossing(w, ce, CROSS_CLEAR_M, false))
        ) {
          P.next[i] = n;
          P.waitT[i] = P.waitT[i]! + dt;
          // wait a step back from the walkway's end: a sidewalk drawn along its road ends at the
          // junction node, inside the crossing street, where people stood in the cars' way
          // and further back while a vehicle finds them in its way (a tram passing a narrow island):
          // stepping sideways put them in the car lane
          const slot = P.slot[i]!;
          const nudge = w.agents.nudge[slot]!;
          const back = WAIT_BACK_M + (nudge > 0 && w.tick - nudge <= 10 ? NUDGED_BACK_M : 0);
          s = Math.max(Math.min(P.s[i]!, L.length[l]! - back), 0, L.length[l]! - back);
          P.still[i] = 1;
          break;
        }
      }
      P.next[i] = -1;
      P.waitT[i] = 0;
      this.count[l >> 1]!--;
      this.count[n >> 1]!++;
      P.sign[i] = this.nearSide(i, n);
      P.link[i] = l = n;
      P.hint[i] = 0;
    }
    P.s[i] = s;
  }

  /** A vehicle (`transit`: a tram, bus or train) within r m of the middle of crossing edge e. */
  private vehicleAtCrossing(w: SimWorld, e: number, r: number, transit: boolean): boolean {
    const net = this.data!.net;
    const v0 = net.vertStart[e]!;
    const v1 = net.vertStart[e + 1]! - 1;
    return w.obstacles.vehicleNear(
      (net.vx[v0]! + net.vx[v1]!) / 2,
      (net.vz[v0]! + net.vz[v1]!) / 2,
      r,
      0,
      transit,
    );
  }

  /** The side of link n (±1) whose start is nearer the person's drawn position (no crossing over). */
  private nearSide(i: number, n: number): number {
    const P = this.P!;
    const d = this.data!;
    const e = n >> 1;
    if (!d.side[e] || !P.placed[i]) return this.sideOf(n, P.sign[i]!);
    linkPoint(d.net, this.links!, n, 0, d.side[e]! + P.off[i]! * d.width[e]!, 0, this.pt);
    const ax = this.pt[0]! - P.dispX[i]!;
    const az = this.pt[2]! - P.dispZ[i]!;
    linkPoint(d.net, this.links!, n, 0, -d.side[e]! + P.off[i]! * d.width[e]!, 0, this.pt);
    const bx = this.pt[0]! - P.dispX[i]!;
    const bz = this.pt[2]! - P.dispZ[i]!;
    return this.sideOf(n, ax * ax + az * az <= bx * bx + bz * bz ? 1 : -1);
  }

  /**
   * `sign` (side of link n) kept to the walkable side of a one-sided sidewalk (PF_RIGHT_ONLY /
   * PF_LEFT_ONLY: the other side is the median or the other carriageway of a dual road).
   */
  private sideOf(n: number, sign: number): number {
    const f = this.data!.walkFlags[n >> 1]!;
    if (!(f & (PF_RIGHT_ONLY | PF_LEFT_ONLY))) return sign;
    const edgeSide = f & PF_RIGHT_ONLY ? 1 : -1;
    return n & 1 ? -edgeSide : edgeSide;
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

  nextGoal(w: SimWorld, i: number): void {
    this.spots!.nextGoal(w, this.P!, i, this.list, this.listN);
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
      const lat = shared(d.net.edgeCls[e]!)
        ? makeRoom(w, P, i, P.off[i]!, d.width[e]!)
        : d.side[e]! * P.sign[i]! + P.off[i]! * d.width[e]!;
      linkPoint(d.net, L, l, Math.min(P.s[i]!, L.length[l]!), lat, P.hint[i]!, pt);
      P.hint[i] = pt[4]!;
      // people waiting to cross step back along their walkway instead (step())
      if (!P.still[i]) stepBack(w, P, i, pt, d.net.edgeCls[e] === WALK.sidewalk ? Math.sign(lat) : 0);
      else stepBack(w, P, i, pt, 0, false);
      const far = w.window.farOutside(pt[0]!, pt[2]!);
      if (far || (P.goals[i] === 0 && w.window.hidden(pt[0]!, pt[2]!))) {
        if (far) this.counters.removedFar++;
        else this.counters.removedDone++;
        this.remove(w, i, false);
        continue;
      }
      const slot = P.slot[i]!;
      const drape = Number.isNaN(pt[1]!);
      const moving = follow(P, i, pt, w.dt);
      // standing people face across the walkway now and then (shop windows, a view)
      const h = P.pose[i] === POSE.walk ? P.dispH[i]! : pt[3]! + P.sign[i]! * 1.2;
      w.agents.set(slot, P.dispX[i]!, drape ? 0 : pt[1]!, P.dispZ[i]!, h);
      const keep = w.agents.flags[slot]! & FLAG_SOURCE;
      const under = (d.net.edgeFlags[e]! & EDGE_TUNNEL) !== 0;
      w.agents.level[slot] = under ? LEVEL_UNDER : LEVEL_GROUND;
      // walking but not moving (waiting, paused clock): drawn standing, not marching on the spot
      const pose = P.pose[i] === POSE.walk && (P.still[i] || !moving) ? POSE.stand : P.pose[i]!;
      w.agents.flags[slot] =
        keep | (drape ? FLAG_DRAPE : 0) | (under ? FLAG_UNDERGROUND : 0) | (pose << POSE_SHIFT);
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
    // stop below the thinning threshold: filling to the cap made fill and thin trade people every tick
    const limit = P.cap - FILL_HEADROOM;
    for (let j = 0; j < this.listN && P.live < limit; j++) {
      const l = this.list[j]!;
      if (l & 1) continue; // one pass per edge
      const e = l >> 1;
      const dens = this.spots!.dens[e]!;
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
    const sign = this.sideOf(l, w.rng.next() < 0.5 ? 1 : -1);
    const off = w.rng.next() - 0.5;
    linkPoint(d.net, L, l, s, d.side[e]! * sign + off * d.width[e]!, 0, this.pt);
    const x = this.pt[0]!;
    const z = this.pt[2]!;
    if (!flags && !(seeding ? w.window.zone(x, z) !== ZONE_OUTSIDE : w.window.hidden(x, z))) return false;
    // a seeding spawn in view dissolves in: on a slow machine seeding can outlast the jump fade
    // every seeding spawn dissolves in: the window the sim seeds by can lag the camera after a fly-to, and an
    // unfaded spawn there popped in once its first frame was drawn on the ground (e2e pan test, 2026-12-09)
    if (seeding) flags |= FLAG_SOURCE;
    const r1 = w.rng.next();
    const r2 = w.rng.next();
    const tour = d.tourist?.[e];
    const a = tour === undefined ? sampleArch(this.hour, r1) : sampleArchAt(this.hour, tour, r1, r2);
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
    if (Number.isNaN(this.pt[1]!)) w.agents.flags[slot] = w.agents.flags[slot]! | FLAG_DRAPE;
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
    return {
      peds: this.P?.live ?? 0,
      msStep: this.prof[0]!,
      msPlace: this.prof[1]!,
      msFill: this.prof[2]!,
      ...this.counters,
    };
  }

  /**
   * Counts by archetype and pose, and `rows` per live person (tools): [slot, x, z, walkway type, still,
   * pose, ticks since nudged, aside x, aside z, wait s].
   */
  query(w?: SimWorld): unknown {
    const P = this.P;
    const arch = new Array<number>(ARCH_COUNT).fill(0);
    const pose = new Array<number>(4).fill(0);
    if (P)
      for (let i = 0; i < P.n; i++)
        if (P.alive[i]) {
          arch[P.arch[i]!]!++;
          pose[P.pose[i]!]!++;
        }
    return { live: P?.live ?? 0, arch, pose, ...this.counters, rows: w ? this.rows(w) : [] };
  }

  private rows(w: SimWorld): number[][] {
    const P = this.P;
    const d = this.data;
    const out: number[][] = [];
    if (!P || !d) return out;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const slot = P.slot[i]!;
      const nudge = w.agents.nudge[slot]!;
      out.push([
        slot,
        Math.round(w.agents.pos[slot * 4]! * 10) / 10,
        Math.round(w.agents.pos[slot * 4 + 2]! * 10) / 10,
        d.net.edgeCls[P.link[i]! >> 1]!,
        P.still[i]!,
        P.pose[i]!,
        nudge ? w.tick - nudge : -1,
        Math.round(P.asideX[i]! * 100) / 100,
        Math.round(P.asideZ[i]! * 100) / 100,
        Math.round(P.waitT[i]! * 10) / 10,
      ]);
    }
    return out;
  }
}
