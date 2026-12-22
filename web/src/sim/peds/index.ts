// Pedestrians (ARCHITECTURE §7.6): archetype state machines near the camera only. People walk the
// walkable graph (peds.bin, else the sidewalks of the road network) towards goals picked from the
// activity spots by archetype and hour, stand, sit or take photos there, and go in at doors (cafés,
// shops, schools, stops), fading out. The LOD window rules are the traffic ones: spawns are hidden in
// the buffer, or at doors in view dissolving in; silent removals only where hidden or far outside.
import { fetchBinary } from '../../data/decode';
import { pragueParts } from '../../core/clock';
import { FLAG_DRAPE, FLAG_SOURCE, FLAG_UNDERGROUND, JUMP_SEED_TICKS, POSE_SHIFT } from '../protocol';
import { LEVEL_GROUND, LEVEL_UNDER } from '../agents';
import { decodeNetwork, EDGE_TUNNEL } from '../data/network';
import { decodePeds, pedsFromNetwork, WALK, type PedData } from '../data/peds';
import { buildLinks, linkPoint } from '../traffic/links';
import type { SimSystem, SimWorld } from '../world';
import { follow, Walkers } from './walkers';
import { makeRoom, shared } from './make-room';
import { stepBack } from './step-back';
import { CrossingSignals } from './crossing-signals';
import { APPROACH_M, holdBefore, STEP_BACK_V, zebraLat } from './crossing-wait';
import { PedSpots } from './spots';
import { ClosedWalks } from './closed';
import { ARCH, ARCH_COUNT, indoor, POSE, stayAt } from './archetypes';
import { PedPopulate } from './populate';
import { ARRIVE_M, BLOCK_MAX_S, BLOCK_TICKS } from './state';
import { Gather, ROLE } from './gather';
import { Waiting } from './waiting';
import { inCarriageway } from '../traffic/carriageway';

/** A group waiting to cross is at most this deep (m): people ask about the crossing from there on. */
const GROUP_M = 5.5;
/** A body this near ahead stops a walker (m). */
const BODY_AHEAD_M = 1;
/** Nobody stands this near the middle of a tram track (m). */
const TRACK_CLEAR_M = 1.9;
/** Nobody steps this near a track's middle with a tram coming this near (m). */
const TRACK_STEP_M = 1.6;
const TRAM_COMING_M = 22;
/** People walking along a track keep this far from its middle (m). */
const BESIDE_TRACK_M = 1.9;

export class PedSystem extends PedPopulate implements SimSystem {
  readonly name = 'peds';
  /** Evacuees and onlookers at events (gather.ts). */
  private readonly gather = new Gather();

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
    this.listRev = -1;
    this.P = new Walkers(budget);
    this.waiting = new Waiting(d, L, budget);
    this.count = new Int32Array(E);
    this.lastDoor = new Float32Array(E).fill(-1e9);
    this.stamp = new Uint32Array(L.n);
    this.list = new Int32Array(L.n);
    this.spots = new PedSpots(d, L);
    this.closed = new ClosedWalks(d, L, this.spots);
    this.toZebra = new Uint8Array(L.n);
    for (let l = 0; l < L.n; l++)
      for (let k = L.outStart[L.to[l]!]!; k < L.outStart[L.to[l]! + 1]!; k++)
        if (d.net.edgeCls[L.outList[k]! >> 1] === WALK.crossing) this.toZebra[l] = 1;
  }

  /** Per link: a crossing leaves its end node. */
  private toZebra = new Uint8Array(0);

  /**
   * Walking edges with a vertex within r of x,z (tools: why people walk somewhere): rows of
   * [edge, type, side offset, width, walkFlags, edgeFlags, first x, z, last x, z, signal controller or -1].
   */
  edgesNear(x: number, z: number, r: number): number[][] {
    const d = this.data;
    if (!d) return [];
    const n = d.net;
    const out: number[][] = [];
    for (let e = 0; e < n.edgeFrom.length; e++) {
      const a = n.vertStart[e]!;
      const b = n.vertStart[e + 1]!;
      for (let k = a; k < b; k++)
        if (Math.hypot(n.vx[k]! - x, n.vz[k]! - z) < r) {
          out.push([
            e,
            n.edgeCls[e]!,
            d.side[e]!,
            d.width[e]!,
            d.walkFlags[e]!,
            n.edgeFlags[e]!,
            n.vx[a]!,
            n.vz[a]!,
            n.vx[b - 1]!,
            n.vz[b - 1]!,
            this.xsig ? this.xsig.ctrl[e]! : -1,
          ]);
          break;
        }
    }
    return out;
  }

  /** Walkways shut by closures (fire, flood: closed.ts). */
  private closed: ClosedWalks | null = null;

  /** Whether walkway edge e is shut by a closure (tests, tools). */
  shut(e: number): boolean {
    return this.closed?.isShut(e) ?? false;
  }
  private readonly goalW = (i: number): void => this.nextGoal(this.w!, i);
  private w: SimWorld | null = null;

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
    this.w = w;
    this.closed?.sync(w, P, this.goalW);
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
    this.gather.tick(w, this, this.hour);
    this.lap(2, t0);
  }

  /** A person fades out where they are (gather.ts: the event is over). */
  leave(w: SimWorld, i: number): void {
    this.remove(w, i, true);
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
        P.next[i] = -1; // chosen for the other way
      } else if (s >= target - ARRIVE_M) {
        P.s[i] = Math.min(target, L.length[l]!);
        this.arrive(w, i);
        return;
      }
    }
    // a crossing ahead: decide at the waiting spot, a step before the kerb. Deciding only at the kerb
    // walked people up to it each tick and set them back to the spot: they paced to and fro for as
    // long as they waited (user 2026-12-10)
    let cleared = -1;
    const W = this.waiting!;
    if (!W.has(i, l)) W.free(i); // turned round, or on another way
    const first = this.toZebra[l] ? W.base(l, P.sign[i]!, w.signals) : 0;
    let back = first + 0.5;
    if (this.toZebra[l] && s >= L.length[l]! - Math.max(back + GROUP_M, APPROACH_M)) {
      // (chosen a little ahead: people head for the zebra, place())
      if (P.next[i]! < 0) P.next[i] = this.spots!.chooseNext(w, P, i, l);
      const n = P.next[i]!;
      const zebra = n >= 0 && this.data!.net.edgeCls[n >> 1] === WALK.crossing;
      // asked from the back of the group on; one who must wait walks to a place of their own in it
      const ask = Math.min(first + GROUP_M, L.length[l]!);
      if (zebra && s >= L.length[l]! - ask) {
        if (holdBefore(w, P, this.data!, L, this.xsig, i, l, n)) {
          W.take(P, i, l);
          back = first + W.depth(i);
          P.waitT[i] = P.waitT[i]! + dt;
          // walk up to the spot, or step back to it at a walking pace (a vehicle nudged them)
          const stop = Math.max(L.length[l]! - back, 0);
          const s0 = P.s[i]!;
          s = s0 >= stop ? Math.max(stop, s0 - STEP_BACK_V * dt) : Math.min(s, stop);
          P.still[i] = s === s0 ? 1 : 0;
          P.s[i] = s;
          return;
        }
        cleared = n;
      }
    }
    // nobody walks into the side of a vehicle: they stand until it has moved on
    if (this.bodyAhead(w, i, l)) {
      P.still[i] = 1;
      return;
    }
    while (s >= L.length[l]!) {
      s -= L.length[l]!;
      const n = P.next[i]! >= 0 ? P.next[i]! : this.spots!.chooseNext(w, P, i, l);
      if (n < 0) {
        s = L.length[l]!;
        P.still[i] = 1;
        break;
      }
      // a crossing reached within this step (short walkways): the same rule, at the kerb
      if (n !== cleared && holdBefore(w, P, this.data!, L, this.xsig, i, l, n)) {
        P.next[i] = n;
        P.waitT[i] = P.waitT[i]! + dt;
        s = Math.max(L.length[l]! - back, 0);
        P.still[i] = 1;
        break;
      }
      P.next[i] = -1;
      P.waitT[i] = 0;
      W.free(i);
      this.count[l >> 1]!--;
      this.count[n >> 1]!++;
      P.sign[i] = this.nearSide(i, n);
      P.link[i] = l = n;
      P.hint[i] = 0;
    }
    P.s[i] = s;
  }

  /**
   * A vehicle's body lies within a step of person i's way (user 2026-12-22: "people walk straight
   * through trams when crossing on a zebra, they should wait for the tram to move"). Not for one it has
   * nudged: they stand before its nose and must get off its way; nor for one already inside a body.
   */
  private bodyAhead(w: SimWorld, i: number, l: number): boolean {
    const P = this.P!;
    if (P.far[i] || !P.placed[i]) return false;
    const crossing = this.data!.net.edgeCls[l >> 1] === WALK.crossing;
    const x = P.dispX[i]!;
    const z = P.dispZ[i]!;
    if (!crossing && !w.obstacles.transitAround(x, z)) return false;
    const slot = P.slot[i]!;
    const nudge = w.agents.nudge[slot]!;
    if (nudge > 0 && w.tick - nudge <= BLOCK_TICKS) return false;
    if (this.tramComing(w, i, x, z)) return true;
    const gap = w.obstacles.ahead(
      x,
      z,
      P.dispH[i]!,
      BODY_AHEAD_M,
      0.25,
      crossing ? 3 : 2,
      -2,
      -1,
      -1,
      -1,
      w.agents.level[slot]!,
    );
    return gap > 0.01 && gap < BODY_AHEAD_M;
  }

  /**
   * Person i would step onto a tram track now with a tram coming: trams go first everywhere, also where
   * a footpath crosses their bed with no zebra. (One standing at its stop does not count.)
   */
  private tramComing(w: SimWorld, i: number, x: number, z: number): boolean {
    const near = w.signals?.nearTrack;
    if (!near || !w.obstacles.transitAround(x, z)) return false;
    const h = this.P!.dispH[i]!;
    const lvl = w.agents.level[this.P!.slot[i]!]!;
    if (lvl !== LEVEL_GROUND || !w.obstacles.vehicleNear(x, z, TRAM_COMING_M, lvl, true)) return false;
    const t = w.obstacles.found;
    const pos = w.agents.pos;
    const hx = Math.cos(pos[t * 4 + 3]!);
    const hz = Math.sin(pos[t * 4 + 3]!);
    // (metres per second it moved by; and only one that is not past)
    if (w.agents.vel[t]! < 0.5 || (x - pos[t * 4]!) * hx + (z - pos[t * 4 + 2]!) * hz < 0) return false;
    if (near(x, z, TRACK_STEP_M)) return false; // on the track already: on, and off it
    return near(x + Math.cos(h) * BODY_AHEAD_M, z + Math.sin(h) * BODY_AHEAD_M, TRACK_STEP_M);
  }

  /** A path drawn along the rails: people walk beside them (looked at only with a tram around). */
  private offTrack(w: SimWorld, i: number, pt: Float64Array): void {
    const beside = w.signals?.besideTrack;
    if (!beside || !w.obstacles.transitAround(pt[0]!, pt[2]!)) return;
    if (w.agents.level[this.P!.slot[i]!] !== LEVEL_GROUND) return;
    if (!beside(pt[0]!, pt[2]!, pt[3]!, BESIDE_TRACK_M, this.shift)) return;
    pt[0] = pt[0]! + this.shift[0]!;
    pt[2] = pt[2]! + this.shift[1]!;
  }
  private readonly shift = new Float64Array(2);

  /** At the goal: in at a door, or stay a while in a pose. */
  private arrive(w: SimWorld, i: number): void {
    const P = this.P!;
    // at an event: wait there until it is over (gather.ts lets them go)
    if (P.role[i]) {
      P.pose[i] = P.role[i] === ROLE.onlooker && w.rng.next() < 0.3 ? POSE.photo : POSE.stand;
      P.timer[i] = 1e7;
      return;
    }
    const spot = P.goalSpot[i]!;
    const kind = spot >= 0 ? this.data!.spotKind[spot]! : 0;
    if (spot >= 0 && indoor(kind) && P.arch[i] !== ARCH.police && P.arch[i] !== ARCH.jogger) {
      this.counters.wentIn++;
      this.remove(w, i, true);
      return;
    }
    const [pose, sec] = stayAt(P.arch[i]!, kind, w.rng.next());
    // nobody stops to stand in the road (a lane shared with cars, a spot snapped onto it)
    if (sec > 0 && !this.onRoad(w, i)) {
      P.pose[i] = pose;
      P.timer[i] = sec;
    } else this.nextGoal(w, i);
  }

  /** Person i stands where cars drive or trams run. */
  private onRoad(w: SimWorld, i: number): boolean {
    const sig = w.signals;
    const P = this.P!;
    if (!sig || w.agents.level[P.slot[i]!] !== LEVEL_GROUND) return false;
    const x = P.dispX[i]!;
    const z = P.dispZ[i]!;
    return inCarriageway(sig.net, sig.links, x, z, 0) || (sig.nearTrack?.(x, z, TRACK_CLEAR_M) ?? false);
  }

  /** Agent positions; people far outside, or done and hidden, leave silently. */
  private place(w: SimWorld): void {
    const P = this.P!;
    const L = this.links!;
    const d = this.data!;
    const pt = this.pt;
    // hidden in the buffer: every 4th tick at 1× (every other one faster) with that many times the
    // step (the guard band and the predicted view clear the flag before anyone can see it)
    const rate = w.dt <= 0.115 ? 4 : 2;
    const rm = rate - 1;
    const odd = w.tick & rm;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const half = P.far[i]!;
      if (half && (i & rm) !== odd) continue;
      const dt = half ? w.dt * rate : w.dt;
      const l = P.link[i]!;
      const e = l >> 1;
      const lat = this.lateral(w, i, l);
      linkPoint(d.net, L, l, Math.min(P.s[i]!, L.length[l]!), lat, P.hint[i]!, pt);
      P.hint[i] = pt[4]!;
      if (d.net.edgeCls[e] !== WALK.crossing) this.offTrack(w, i, pt);
      // people waiting to cross step back along their walkway instead (step())
      if (!P.still[i]) stepBack(w, P, i, pt, d.net.edgeCls[e] === WALK.sidewalk ? Math.sign(lat) : 0);
      else stepBack(w, P, i, pt, 0, false);
      // in a vehicle's way for long (each waiting for the other, a stream of them over a crossing): they
      // leave, fading, like a stuck car (traffic/place.ts); held queues of cars and trams for minutes
      const nudge = w.agents.nudge[P.slot[i]!]!;
      P.blockT[i] = nudge > 0 && w.tick - nudge <= BLOCK_TICKS ? P.blockT[i]! + dt : 0;
      if (P.blockT[i]! > BLOCK_MAX_S) {
        this.counters.blockers++;
        this.remove(w, i, !w.window.hidden(pt[0]!, pt[2]!));
        continue;
      }
      const far = w.window.farOutside(pt[0]!, pt[2]!);
      if (far || (P.goals[i] === 0 && w.window.hidden(pt[0]!, pt[2]!))) {
        if (far) this.counters.removedFar++;
        else this.counters.removedDone++;
        this.remove(w, i, false);
        continue;
      }
      const slot = P.slot[i]!;
      const drape = Number.isNaN(pt[1]!);
      const moving = follow(P, i, pt, dt);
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
      P.far[i] = w.window.hidden(pt[0]!, pt[2]!) ? 1 : 0;
    }
  }

  /**
   * Lateral position of person i on link l (m right of its line): in their share of its width, within
   * the drawn zebra on a crossing, and closing in on the zebra on the last metres before one. A crossing
   * of a 10 m wide pedestrian street took its width: people stood and crossed up to 5 m beside the
   * zebra, in the corner of a house (Karlova, user 2026-12-22).
   */
  private lateral(w: SimWorld, i: number, l: number): number {
    const P = this.P!;
    const d = this.data!;
    const e = l >> 1;
    const width = d.width[e]!;
    const cls = d.net.edgeCls[e]!;
    if (cls === WALK.crossing) return d.side[e]! * P.sign[i]! + zebraLat(P.off[i]!, width);
    const lat = shared(cls)
      ? makeRoom(w, P, i, P.off[i]!, width)
      : d.side[e]! * P.sign[i]! + P.off[i]! * width;
    // waiting: at their place in the group
    if (this.waiting!.has(i, l)) {
      const a = this.waiting!.across(i);
      // (a sidewalk of its own width: the group keeps to it)
      const mid = d.side[e]! * P.sign[i]! + this.waiting!.aside(l, P.sign[i]!);
      return d.side[e] ? mid + Math.max(-width / 2, Math.min(width / 2, a)) : mid + a;
    }
    const n = P.next[i]!;
    if (n < 0 || d.side[e] || d.net.edgeCls[n >> 1] !== WALK.crossing) return lat;
    // 0 where the approach begins, 1 at the place people wait at
    const left = this.links!.length[l]! - P.s[i]!;
    const u = Math.min(1, Math.max(0, (APPROACH_M - left) / (APPROACH_M - 4)));
    const z = zebraLat(P.off[i]!, d.width[n >> 1]!);
    return Math.abs(z) < Math.abs(lat) ? lat + (z - lat) * u : lat;
  }

  stats(): Record<string, number> {
    return {
      peds: this.P?.live ?? 0,
      msStep: this.prof[0]!,
      msPlace: this.prof[1]!,
      msFill: this.prof[2]!,
      closedWalks: this.closed?.closedEdges ?? 0,
      turnedBack: this.closed?.turned ?? 0,
      evacuees: this.gather.evacuees,
      onlookers: this.gather.onlookers,
      leftEvents: this.gather.left,
      floodCrews: this.gather.crews,
      floodLeavers: this.gather.leavers,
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
        P.link[i]!,
        P.role[i]!,
      ]);
    }
    return out;
  }
}
