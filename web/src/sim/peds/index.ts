// Pedestrians (ARCHITECTURE §7.6): archetype state machines near the camera only. People walk the
// walkable graph (peds.bin, else the sidewalks of the road network) towards goals picked from the
// activity spots by archetype and hour, stand, sit or take photos there, and go in at doors (cafés,
// shops, schools, stops), fading out. The LOD window rules are the traffic ones: spawns are hidden in
// the buffer, or at doors in view dissolving in; silent removals only where hidden or far outside.
import { journeyOf, type Journey } from './journey';
import { CLASS_STAY_S, SchoolGroups, schoolOuting } from './school-groups';
import { settle, type FairsFile } from '../../core/fairs';
import { fetchBinary, fetchJson } from '../../data/decode';
import { pragueParts } from '../../core/clock';
import { JUMP_SEED_TICKS } from '../protocol';
import { LEVEL_GROUND } from '../agents';
import { decodeNetwork } from '../data/network';
import { decodePeds, pedsFromNetwork, SPOT, WALK, type PedData } from '../data/peds';
import { buildLinks } from '../traffic/links';
import type { SimSystem, SimWorld } from '../world';
import { Walkers } from './walkers';
import { CrossingSignals } from './crossing-signals';
import { pedWaits } from './waits';
import { APPROACH_M, bodyOnWay, GIVE_UP_LIGHTS_S, GIVE_UP_S, holdBefore, STEP_BACK_V } from './crossing-wait';
import { AtStop } from './at-stop';
import { PedSpots } from './spots';
import { corner, CORNER_M } from './corners';
import { PedRoutes } from './routes';
import { Cyclists } from './cyclists';
import { StreetLife } from './street-life';
import { fetchStreetLife } from '../data/street-life';
import { ClosedWalks, HURRY } from './closed';
import { ARCH, indoor, POSE, stayAt } from './archetypes';
import { hiddenRate, PedPlacing } from './placing';
import { ARRIVE_M, BLOCK_TICKS } from './state';
import { FairCrowds } from './fair-crowds';
import { Avoid } from './avoid';
import { carrot } from './walking';
import { Staircases, type StairsFile } from '../../core/staircases';
import { seatGroups, type SeatsFile } from './seat-places';
import { Seats } from './seats';
import { Solids, type SolidsFile } from './solids';
import { Gather, ROLE } from './gather';
import { Waiting } from './waiting';
import { OnZebra } from './on-zebra';
import { ZebraGaps } from './zebra-gaps';
import { isTransit } from '../obstacles';
import { inCarriageway } from '../traffic/carriageway';

/** A group waiting to cross is this deep (m), a crowd deeper: people ask about the crossing from its back on. */
const GROUP_M = 5.5;
/** A body this near ahead stops a walker (m). */
const BODY_AHEAD_M = 1;
/** Through a gap between standing cars: at this share of the pace, slower still over the first metres until beside it. */
const GAP_PACE = 0.65;
const GAP_WAIT = 0.12;
const GAP_START_M = 2;
/** A car standing in the way on a crossing: round it after this long (s). */
const ROUND_S = 4;
/** Once decided, people cross within this (s). */
const GOES_S = 4;
/** Nobody stands this near the middle of a tram track (m). */
const TRACK_CLEAR_M = 1.9;
/** Nobody steps this near a track's middle with a tram coming this near (m). */
const TRACK_STEP_M = 1.6;
const TRAM_COMING_M = 22;
/** Sitting on a wet or icy bench ends this many times sooner. */
const WET_BENCH = 25;

export class PedSystem extends PedPlacing implements SimSystem {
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
    if (w.data.fairs)
      try {
        this.fairsFile = await fetchJson<FairsFile>(w.data.fairs);
        settle(this.fairsFile.fairs);
      } catch (err) {
        console.warn('fairs not loaded', err);
      }
    if (w.data.solids || this.fairsFile)
      try {
        const file = w.data.solids ? await fetchJson<SolidsFile>(w.data.solids) : null;
        this.solids = new Solids(file, this.fairsFile?.fairs);
        this.solids.setTime(w.time);
      } catch (err) {
        console.warn('walls not loaded', err);
      }
    if ((w.data.furniture || w.data.staircases) && this.data && this.links)
      try {
        const f = w.data.furniture ? await fetchJson<SeatsFile>(w.data.furniture) : null;
        const q = w.data.staircases ? new Staircases(await fetchJson<StairsFile>(w.data.staircases)) : null;
        this.seats = new Seats(seatGroups(f, q), this.data, this.links, w.budget.peds, (x, z) =>
          q ? q.heightAt(x, z) : NaN,
        );
      } catch (err) {
        console.warn('seats not loaded', err);
      }
    if (w.data.streetLife)
      try {
        w.streetLife = await fetchStreetLife(w.data.streetLife);
        this.hourTick = -1000;
      } catch (err) {
        console.warn('street life not loaded', err);
      }
  }

  setData(d: PedData, budget: number): void {
    const L = buildLinks(d.net);
    const E = d.net.edgeFrom.length;
    this.data = d;
    this.links = L;
    this.listRev = -1;
    this.P = new Walkers(budget);
    this.avoid = new Avoid(budget);
    this.waiting = new Waiting(d, L, budget);
    this.gaps = new ZebraGaps(d, L);
    this.onZebra = new OnZebra(d, budget);
    this.school = new SchoolGroups(budget);
    this.school.head = this.goalW;
    this.school.drop = (i) => this.remove(this.w!, i, false);
    this.count = new Int32Array(E);
    this.lastDoor = new Float32Array(E).fill(-1e9);
    this.stamp = new Uint32Array(L.n);
    this.list = new Int32Array(L.n);
    this.spots = new PedSpots(d, L);
    this.halts = this.spots.halts = new AtStop(d, L, budget);
    this.spots.routes = new PedRoutes(d, L, this.spots.dens, budget);
    this.closed = new ClosedWalks(d, L, this.spots);
    this.toZebra = new Uint8Array(L.n);
    for (let l = 0; l < L.n; l++)
      for (let k = L.outStart[L.to[l]!]!; k < L.outStart[L.to[l]! + 1]!; k++)
        if (d.net.edgeCls[L.outList[k]! >> 1] === WALK.crossing) this.toZebra[l] = 1;
  }

  fairsFile: FairsFile | null = null;

  /** Who waits, and for whom (query 'waits'). */
  waits(w: SimWorld, out: number[][]): void {
    if (this.P && this.data && this.links)
      pedWaits(w, this.P, this.data, this.links, this.xsig, this.gaps, out);
  }

  /** Per link: a crossing leaves its end node. */
  private toZebra = new Uint8Array(0);
  private onZebra: OnZebra | null = null;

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
  override shut(e: number): boolean {
    return this.closed?.isShut(e) ?? false;
  }
  private readonly shutW = (e: number): boolean => this.shut(e);
  private readonly leaveW = (i: number): void => this.remove(this.w!, i, true);
  private readonly goalW = (i: number): void => this.nextGoal(this.w!, i);
  private w: SimWorld | null = null;

  tick(w: SimWorld, dt: number): void {
    const P = this.P;
    if (!P || !this.links) return;
    if (this.xsig && this.xsigRev !== w.netRev) this.xsig = null; // new signals (editor road edits)
    if (!this.xsig && w.signals?.settled && this.data) {
      this.xsig = new CrossingSignals(this.data.net, w.signals);
      this.xsigRev = w.netRev;
    }
    this.xsig?.refresh();
    if (w.tick - this.hourTick >= 50 || this.looked !== (w.look !== null)) {
      this.looked = w.look !== null;
      const day = w.look ?? w.time;
      const fast = w.look !== null;
      const pp = pragueParts(day);
      this.hour = Math.floor(pp.hours) % 24;
      this.hourTick = w.tick;
      if (!this.bikes && w.cycling && this.data) this.bikes = new Cyclists(this.data, this.links, w.cycling);
      if (!this.fairs && this.fairsFile && this.data) this.fairs = FairCrowds.of(this.data, this.fairsFile);
      this.solids?.setTime(day, fast);
      this.seats?.setTime(pp.month, pp.hours);
      this.fairs?.setTime(day, Math.min(1, w.weather.tourists), fast);
      this.bikes?.setTime(pp.month, pp.hours, w.weather.cyclists);
      if (!this.life && w.streetLife && this.data)
        this.life = new StreetLife(this.data, this.links, w.streetLife);
      const wd = weekday(pp.year, pp.month, pp.day);
      if (this.school) this.school.out = schoolOuting(pp.month, pp.day, wd, pp.hours);
      this.life?.setTime(pp.month, wd, pp.hours);
    }
    this.t += dt;
    this.w = w;
    this.closed?.sync(w, P, this.goalW);
    this.closed?.goIndoors(w, P, this.leaveW);
    let t0 = performance.now();
    if (dt > 0) {
      // (hidden in the buffer: as seldom as they are placed, with that many times the step)
      const rate = hiddenRate(w);
      const odd = w.tick & (rate - 1);
      for (let i = 0; i < P.n; i++) {
        if (!P.alive[i]) continue;
        if (!P.far[i]) this.step(w, i, dt);
        else if ((i & (rate - 1)) === odd) this.step(w, i, dt * rate);
      }
    }
    t0 = this.lap(0, t0);
    this.place(w);
    w.onZebra = this.onZebra;
    this.onZebra?.fill(P, this.links.length);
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
    if (P.live > this.room(w) - 8) this.thin(w);
    this.gather.tick(w, this, this.hour);
    this.halts?.tick(w, this, this.hour, this.t);
    this.life?.tick(w, this);
    this.school?.tick(w, this, this.list, this.listN, this.data!.net.edgeCls, this.spots!.dens);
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

  private choose(w: SimWorld, i: number, l: number): number {
    if (this.P!.arch[i] === ARCH.cyclist && this.bikes) return this.bikes.chooseNext(w, l, this.shutW);
    if (this.school?.has(i)) return this.school.way(i, l, () => this.spots!.chooseNext(w, this.P!, i, l));
    return this.spots!.chooseNext(w, this.P!, i, l);
  }

  /** One person for dt seconds: walking on, arriving, staying. */
  private step(w: SimWorld, i: number, dt: number): void {
    const P = this.P!;
    const L = this.links!;
    if (P.timer[i]! > 0) {
      // rain or cold: nobody stays on a bench (a few at a time get up)
      const sits = P.pose[i] === POSE.sit && w.weather.seating < 0.5 && !P.role[i];
      P.timer[i] = P.timer[i]! - (sits ? dt * WET_BENCH : dt);
      if (P.timer[i]! > 0 || this.seats?.rise(P, i)) return;
      P.pose[i] = POSE.walk;
      P.hears[i] = 0;
      this.nextGoal(w, i);
      return;
    }
    let l = P.link[i]!;
    P.still[i] = 0;
    const bike = P.arch[i] === ARCH.cyclist && this.bikes !== null;
    if (bike) this.bikes!.drive(w, P, i, dt);
    // on a walkway just shut (water, a fire): straight out of it, at a hurried walk
    const out = this.shut(l >> 1);
    const hurry = !bike && this.nudged(w, i) && this.data!.net.edgeCls[l >> 1] === WALK.crossing ? HURRY : 1;
    const pace = out ? HURRY : bike ? w.weather.speed : w.weather.walk * hurry;
    P.pace[i] = pace;
    // (held up by a wall, a car or a crowd: their place on the way waits for them)
    let s = P.s[i]! + P.v[i]! * pace * dt * (P.far[i] ? 1 : carrot(P, i));
    // (on the way to a gap between cars: to it first, then through it, slower)
    if (!P.far[i] && !Number.isNaN(P.gap[i]!)) {
      // (by where they really are: their place would lead them into the side of a car otherwise)
      const aside = Math.abs(P.gap[i]! - P.latNow[i]! - P.across[i]!) > 0.4;
      s = P.s[i]! + (s - P.s[i]!) * (!aside ? GAP_PACE : P.s[i]! < GAP_START_M ? GAP_WAIT : 0);
    }
    // on the goal's edge: walk to its point, turning round if it is behind
    if (!bike && l >> 1 === P.goalEdge[i]) {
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
    const deep = this.toZebra[l] ? Math.max(GROUP_M, W.crowd(l) + 1) : GROUP_M;
    let back = first + 0.5;
    // (from one zebra to the next they wait on the corner between them, not on the road: ZebraGaps.corner)
    const over = this.toZebra[l] === 1 && this.gaps!.corner(l) >= 0;
    if (this.toZebra[l] && !over && s >= L.length[l]! - Math.max(back + deep, APPROACH_M)) {
      // (chosen a little ahead: people head for the zebra, place())
      if (P.next[i]! < 0 && out) P.next[i] = this.closed!.exit(L.to[l]!);
      if (P.next[i]! < 0) P.next[i] = this.choose(w, i, l);
      const n = P.next[i]!;
      const zebra = n >= 0 && this.data!.net.edgeCls[n >> 1] === WALK.crossing;
      // asked from the back of the group on; one who must wait walks to a place of their own in it
      const ask = Math.min(first + deep, L.length[l]!);
      if (zebra && s >= L.length[l]! - ask) {
        // (who has decided to cross goes: with cars and trams near, a new decision each tick had them pace)
        const lights = this.xsig !== null && this.xsig.ctrl[n >> 1]! >= 0;
        if ((lights || P.goT[i]! <= 0) && holdBefore(w, P, this.data!, L, this.xsig, i, l, n, this.gaps)) {
          W.take(P, i, l, w.signals);
          back = first + W.depth(i);
          P.waitT[i] = P.waitT[i]! + dt;
          if (P.waitT[i]! > (lights ? GIVE_UP_LIGHTS_S : GIVE_UP_S)) {
            this.turnAway(w, i, l);
            return;
          }
          // walk up to the spot, or step back to it at a walking pace (a vehicle nudged them)
          const stop = Math.fround(Math.max(L.length[l]! - back, 0));
          const s0 = P.s[i]!;
          // (only one on the road itself steps back; before the kerb they stand where they are: cars and
          // trams come and go, and with each they paced a step up and a step back, user 2026-12-24)
          const kerb = Math.fround(Math.max(L.length[l]! - first, 0));
          // (a place behind the start of a short piece of pavement: back to that start, place() goes on from there)
          const behind = back > L.length[l]! && s0 > 0;
          s = behind
            ? Math.max(0, s0 - STEP_BACK_V * dt)
            : s0 > kerb
              ? Math.max(kerb, s0 - STEP_BACK_V * dt)
              : s0 >= stop
                ? s0
                : Math.min(s, stop);
          P.still[i] = s === s0 ? 1 : 0;
          P.s[i] = s;
          return;
        }
        cleared = n;
        P.goT[i] = P.goT[i]! > 0 ? P.goT[i]! - dt : GOES_S;
      }
    }
    // nobody walks into the side of a vehicle: they stand until it has moved on
    if (this.bodyAhead(w, i, l)) {
      // (a car that stands there: round it, bodies.ts)
      const f = w.obstacles.found;
      P.waitT[i] = P.waitT[i]! + dt;
      const by = Number.isNaN(P.gap[i]!) ? ROUND_S : 0;
      if (P.waitT[i]! < by || f < 0 || isTransit(w.agents.kind[f]!) || w.agents.vel[f]! > 0.3) {
        P.still[i] = 1;
        return;
      }
    }
    // the corner at its end is cut where the two walkways meet (not one with their goal still before them)
    if (!bike && !P.far[i] && s >= L.length[l]! - CORNER_M && l >> 1 !== P.goalEdge[i]) {
      if (P.next[i]! < 0 && !this.shut(l >> 1)) P.next[i] = this.choose(w, i, l);
      const n = P.next[i]!;
      if (n >= 0 && (P.cutOf[i] !== l + 1 || P.cutTo[i] !== n))
        corner(this.data!, L, P, i, l, n, this.nearSide(i, n));
    }
    while (s >= L.length[l]! - (P.cutOf[i] === l + 1 ? P.cutA[i]! : 0)) {
      const cuts = P.cutOf[i] === l + 1;
      s = Math.max(0, s - L.length[l]! + (cuts ? P.cutA[i]! : 0));
      let n = P.next[i]!;
      if (n < 0 && this.shut(l >> 1)) n = this.closed!.exit(L.to[l]!);
      if (n < 0) n = this.choose(w, i, l);
      if (n < 0) {
        s = L.length[l]!;
        P.still[i] = 1;
        break;
      }
      // a crossing reached within this step (short walkways): the same rule, at the kerb
      if (n !== cleared && holdBefore(w, P, this.data!, L, this.xsig, i, l, n, this.gaps)) {
        P.next[i] = n;
        P.waitT[i] = P.waitT[i]! + dt;
        const p = over ? this.gaps!.corner(l) : -1;
        if (p >= 0) {
          this.tally(i, l, -1);
          this.tally(i, p, 1);
          P.link[i] = p;
          P.s[i] = L.length[p]!;
          P.sign[i] = this.nearSide(i, p ^ 1) * -1;
          P.hint[i] = 0;
          P.gap[i] = NaN;
          P.cutOf[i] = 0;
          return;
        }
        s = Math.min(P.s[i]!, L.length[l]!);
        P.still[i] = 1;
        break;
      }
      P.next[i] = -1;
      P.waitT[i] = 0;
      P.goT[i] = 0;
      W.free(i);
      this.tally(i, l, -1);
      this.tally(i, n, 1);
      P.sign[i] = this.nearSide(i, n);
      P.link[i] = l = n;
      // (over a zebra with cars standing on it: through the gap between them)
      P.gap[i] =
        this.data!.net.edgeCls[n >> 1] === WALK.crossing && bodyOnWay(w, this.data!, n >> 1)
          ? this.gaps!.lat(w, n)
          : NaN;
      P.hint[i] = 0;
      if (cuts && P.cutTo[i] === n) s += P.cutB[i]!;
      P.cutOf[i] = 0;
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
    w.obstacles.found = -1;
    if (this.nudged(w, i)) return false;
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

  /** A vehicle has person i in its way now. */
  private nudged(w: SimWorld, i: number): boolean {
    const nudge = w.agents.nudge[this.P!.slot[i]!]!;
    return nudge > 0 && w.tick - nudge <= BLOCK_TICKS;
  }

  /** Nobody waits at a crossing for ever: person i turns round and goes somewhere else. */
  private turnAway(w: SimWorld, i: number, l: number): void {
    const P = this.P!;
    this.waiting!.free(i);
    this.counters.gaveUp++;
    P.link[i] = l ^ 1;
    P.s[i] = this.links!.length[l]! - P.s[i]!;
    P.sign[i] = -P.sign[i]!;
    P.hint[i] = 0;
    P.next[i] = -1;
    P.waitT[i] = 0;
    const o = P.slot[i]! * 4 + 3;
    w.agents.pos[o] = w.agents.pos[o]! + Math.PI; // (the way they face now: goals lie ahead, spots.ts)
    this.nextGoal(w, i);
  }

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
    if (spot >= 0 && kind === SPOT.stop && P.arch[i] !== ARCH.police && P.arch[i] !== ARCH.jogger) {
      this.halts!.arrive(P, i, P.link[i]!, spot, w.rng.next(), this.t, (x, z) => this.mayStand(w, x, z));
      P.pose[i] = POSE.stand;
      P.timer[i] = 1e7;
      return;
    }
    if (kind === SPOT.bench && this.seats) {
      const long = stayAt(P.arch[i]!, kind, w.rng.next())[1];
      if (!this.seats.take(w, P, i, spot, long)) this.nextGoal(w, i);
      return;
    }
    const [pose, stay] = stayAt(P.arch[i]!, kind, w.rng.next());
    // in the rain, snow or cold fewer stop, and nobody sits down
    const dryness = Math.min(1, w.weather.seating);
    const sec = this.school?.has(i)
      ? CLASS_STAY_S
      : pose === POSE.sit && dryness < 0.5
        ? 0
        : stay * (0.25 + 0.75 * dryness);
    // nobody stops to stand in the road (a lane shared with cars, a spot snapped onto it)
    if (sec > 0 && !this.onRoad(w, i)) {
      P.pose[i] = pose;
      P.timer[i] = sec;
    } else this.nextGoal(w, i);
  }

  /** Somebody may stand at (x, z): neither a car nor a tram comes there. */
  private mayStand(w: SimWorld, x: number, z: number): boolean {
    const sig = w.signals;
    if (!sig) return true;
    return !inCarriageway(sig.net, sig.links, x, z, 0) && !sig.nearTrack?.(x, z, TRACK_CLEAR_M);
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

  /** The person with this agent id: what they are doing and the way before them, or null. */
  journey(w: SimWorld, id: number): Journey | null {
    const { P, data, links, spots } = this;
    return P && data && links && spots
      ? journeyOf(w, id, P, data, links, spots, (l, s) => this.sideOf(l, s))
      : null;
  }

  stats(): Record<string, number> {
    return {
      peds: this.P?.live ?? 0,
      msStep: this.prof[0]!,
      msPlace: this.prof[1]!,
      msFill: this.prof[2]!,
      closedWalks: this.closed?.closedEdges ?? 0,
      turnedBack: this.closed?.turned ?? 0,
      wentIndoors: this.closed?.indoors ?? 0,
      evacuees: this.gather.evacuees,
      onlookers: this.gather.onlookers,
      classes: this.school?.count ?? 0,
      sitting: this.seats?.sitting ?? 0,
      ...this.seats?.counters,
      listened: this.life?.listened ?? 0,
      leftEvents: this.gather.left,
      floodCrews: this.gather.crews,
      floodLeavers: this.gather.leavers,
      ...this.counters,
      ...this.halts?.counters,
    };
  }
}

/** 0 Sunday … 6 Saturday. */
function weekday(y: number, m: number, d: number): number {
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
