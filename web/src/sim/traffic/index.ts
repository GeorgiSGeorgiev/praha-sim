// Micro traffic (ARCHITECTURE §7.3): cars near the camera on the real OSM graph. Intelligent Driver
// Model car-following per lane, fixed-time signals, priority to the bigger road at unsignalled
// junctions, turn choice weighted by the macro flows. The LOD window (window.ts) decides where
// vehicles may appear and disappear. Kerb parking (parking.ts) is a source and sink in view: cars pull
// out of and into spaces keeping their agent id.
import { fetchBinary } from '../../data/decode';
import { pragueParts } from '../../core/clock';
import { kindLook } from '../kinds';
import { FLAG_DRAPE, FLAG_SOURCE, FLAG_UNDERGROUND, type MainToSim } from '../protocol';
import { ZONE_OUTSIDE } from '../lod-window';
import { decodeMacro } from '../data/macro';
import { decodeNetwork, NODE_BOUNDARY, type NetworkData } from '../data/network';
import { editNetwork, roadOnly } from '../data/edit-network';
import type { LineEdit } from '../../edits/lines';
import type { SimSystem, SimWorld } from '../world';
import { Demand } from './demand';
import { IDM, idmAccel, integrateInto } from './idm';
import { buildLinks, segLevel, type Links } from './links';
import { LEVEL_UNDER } from '../agents';
import { breakDeadlocks } from './deadlock';
import { JUNCTION_MAX_WAIT_S, Junctions, linkDir } from './junctions';
import { steerHeading, TURN_R, TurnPath } from './path';
import { Parking } from './parking';
import { AMBER, GREEN, Signals } from './signals';
import { senseAhead, Vehicles } from './vehicles';
import { mergeLeader, targetLane, turnLane } from './merge';
import { TrafficWindow } from './window';

const SUBSTEP_S = 0.25;
const YIELD_ETA_S = 3.5;
const YIELD_ZONE_M = 35;
const MAX_WAIT_S = 15;
const STUCK_S = 90;
/**
 * A vehicle stopped this long in view leaves (dissolving): whatever holds it (a ring the deadlock
 * check cannot see, a blocked exit) has held it for minutes (user 2026-12-09: cars stood in the middle
 * of the road and refused to move). Normal waits (a red light, a queue) never come near it.
 */
const STUCK_VISIBLE_S = 150;
const LANE_SHIFT_MPS = 1.6;
/** Vehicles change to their turn lane only farther than this from the junction (m). */
const LANE_CHANGE_MIN_M = 15;
/** ... and only while moving at least this fast (m/s): a lane change needs room to steer across. */
const LANE_CHANGE_MIN_V = 1.5;
/** Chance that a car entering a street with free kerb spaces below the hour's occupancy parks there. */
const PARK_P = 0.06;
/** A parking car starts easing to the kerb this far before its space (m). */
const PARK_EASE_M = 25;

export class TrafficSystem implements SimSystem {
  readonly name = 'traffic';
  net: NetworkData | null = null;
  /** The published network; `net` is it with the editor's road edits applied. */
  private base: NetworkData | null = null;
  private roadEdits: readonly LineEdit[] = [];
  links: Links | null = null;
  veh: Vehicles | null = null;
  demand: Demand | null = null;
  parking: Parking | null = null;
  private signals: Signals | null = null;
  private junctions: Junctions | null = null;
  private path: TurnPath | null = null;
  private window: TrafficWindow | null = null;
  private owner = 0;
  /** The world during parkingTick (for the launch callback, which must not be a per-tick closure). */
  private world: SimWorld | null = null;
  /** Agent time (s) since start: drives the signal cycles. */
  private t = 0;
  private hour = 8;
  private hourTick = -1000;
  /** Per link: lowest class id among the in-links of its end node (1 = biggest road). */
  private nodeTopCls = new Uint8Array(0);
  /** Per link: seconds until its lane leader reaches the end (last tick), for yielding. */
  private eta = new Float32Array(0);
  private etaNext = new Float32Array(0);
  /** Links written in eta / etaNext (only lane leaders near the end write), for a cheap reset. */
  private etaSet = new Int32Array(0);
  private etaNextSet = new Int32Array(0);
  private etaN = 0;
  private etaNextN = 0;
  private readonly pt = new Float64Array(5);
  private readonly dvds = new Float64Array(2);
  /** Per lane key: the substep in which a vehicle last entered it. */
  private entered = new Int32Array(0);
  private substep = 0;
  private counters = {
    despawnSink: 0,
    despawnOutside: 0,
    stuck: 0,
    stuckVisible: 0,
    deadlocks: 0,
    spawnedByEditor: 0,
    rebuilds: 0,
  };
  /** remove() bound once (the deadlock check calls it; no closure per tick). */
  private w: SimWorld | null = null;
  private readonly removeFn = (i: number, fade: boolean): void => {
    if (this.w) this.remove(this.w, i, fade);
  };

  /**
   * Live vehicles (tools): [index, x, z, heading, kind, link, junction cluster at its end, s, v, wait, prev link,
   * next link, lane, y (0: draped), agent flags, blocking agent slot (-1 none)].
   */
  query(w: SimWorld): unknown {
    const V = this.veh;
    const L = this.links;
    if (!V || !L || !this.junctions) return null;
    const out: number[][] = [];
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const o = V.slot[i]! * 4;
      const l = V.link[i]!;
      const r = (v: number) => Math.round(v * 100) / 100;
      out.push([
        i,
        r(w.agents.pos[o]!),
        r(w.agents.pos[o + 2]!),
        Math.round(w.agents.pos[o + 3]! * 1000) / 1000,
        V.kind[i]!,
        l,
        this.junctions.cluster[L.to[l]!]!,
        r(V.s[i]!),
        r(V.v[i]!),
        r(V.wait[i]!),
        V.prev[i]!,
        V.next[i]!,
        V.lane[i]!,
        r(w.agents.pos[o + 1]!),
        w.agents.flags[V.slot[i]!]!,
        V.blk[i]!,
      ]);
    }
    return out;
  }

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t === 'spawn' && this.veh && this.window) {
      if (this.window.spawnNear(w, this.veh, this.owner, cmd.kind, cmd.x, cmd.z))
        this.counters.spawnedByEditor++;
    } else if (cmd.t === 'edits') {
      const prev = JSON.stringify(roadOnly(this.roadEdits));
      this.roadEdits = cmd.lines;
      // tracks drawn or cut leave the car network as it is
      if (this.base && JSON.stringify(roadOnly(cmd.lines)) !== prev) this.rebuild(w);
    }
  }

  /** The road edits changed: every car is removed and the network, junctions and signals are rebuilt. */
  private rebuild(w: SimWorld): void {
    const V = this.veh;
    if (V) for (let i = 0; i < V.n; i++) if (V.alive[i]) this.remove(w, i, true);
    this.parking?.clear(w);
    const macro = this.demand?.macro ?? null;
    this.setNetwork(editNetwork(this.base!, this.roadEdits), w.budget.vehicles, w.budget.parked ?? 0);
    this.demand!.macro = macro;
    w.signals = null;
    w.netRev++;
    this.counters.rebuilds++;
  }

  async init(w: SimWorld, owner: number): Promise<void> {
    this.owner = owner;
    if (!w.data.network) return;
    try {
      this.base = decodeNetwork(await fetchBinary(w.data.network));
      this.setNetwork(editNetwork(this.base, this.roadEdits), w.budget.vehicles, w.budget.parked ?? 0);
    } catch (err) {
      console.warn('network data not loaded', err);
    }
    if (w.data.macro && this.base) {
      try {
        this.demand!.macro = decodeMacro(await fetchBinary(w.data.macro), 2 * this.base.edgeFrom.length);
      } catch (err) {
        console.warn('macro flows not loaded (class profile used)', err);
      }
    }
  }

  setNetwork(net: NetworkData, budget: number, parked = 0): void {
    const links = buildLinks(net);
    this.net = net;
    this.links = links;
    this.veh = new Vehicles(budget, links.laneKeys);
    this.demand = new Demand(links);
    if (net.origin) {
      // edited network: split road pieces keep their road's macro flows
      const src = new Int32Array(links.n);
      for (let l = 0; l < links.n; l++) {
        const o = net.origin[l >> 1]!;
        src[l] = o >= 0 ? 2 * o + (l & 1) : -1;
      }
      this.demand.src = src;
    }
    this.junctions = new Junctions(net, links);
    this.signals = new Signals(net, links, this.junctions);
    this.path = new TurnPath(net, links);
    this.window = new TrafficWindow(net, links, this.demand, budget);
    this.parking = parked > 0 ? new Parking(net, links, parked, null) : null;
    this.entered = new Int32Array(links.laneKeys).fill(-1);
    this.eta = new Float32Array(links.n).fill(Infinity);
    this.etaNext = new Float32Array(links.n).fill(Infinity);
    this.etaSet = new Int32Array(links.n);
    this.etaNextSet = new Int32Array(links.n);
    const top = new Uint8Array(net.nodeX.length).fill(255);
    for (let l = 0; l < links.n; l++)
      if (links.valid[l]) top[links.to[l]!] = Math.min(top[links.to[l]!]!, links.cls[l]!);
    this.nodeTopCls = new Uint8Array(links.n);
    for (let l = 0; l < links.n; l++) this.nodeTopCls[l] = top[links.to[l]!]!;
  }

  tick(w: SimWorld, dt: number): void {
    const net = this.net;
    const L = this.links;
    const V = this.veh;
    if (!net || !L || !V || !this.window) return;
    if (w.tick - this.hourTick >= 50) {
      this.hour = pragueParts(w.time).hours;
      this.hourTick = w.tick;
    }
    let t0 = performance.now();
    this.w = w;
    if (dt > 0) {
      senseAhead(w, this.veh!);
      this.counters.deadlocks += breakDeadlocks(w, this.veh!, this.removeFn);
    }
    t0 = this.lap(0, t0);
    if (dt > 0) {
      const steps = Math.max(1, Math.ceil(dt / SUBSTEP_S));
      const h = dt / steps;
      for (let k = 0; k < steps; k++) this.step(w, h);
    }
    t0 = this.lap(1, t0);
    this.place(w);
    t0 = this.lap(2, t0);
    this.window.update(w, V, this.owner, this.hour);
    t0 = this.lap(3, t0);
    if (this.parking) this.parkingTick(w, dt);
    this.lap(4, t0);
  }

  /** Smoothed ms per tick phase (sense, step, place, window, parking), for profiling in stats. */
  private readonly prof = new Float64Array(5);
  private lap(k: number, t0: number): number {
    const t = performance.now();
    this.prof[k] = this.prof[k]! * 0.9 + (t - t0) * 0.1;
    return t;
  }

  /** Releases reservations of removed cars, fills and drops parked cars, and lets cars pull out. */
  private parkingTick(w: SimWorld, dt: number): void {
    const P = this.parking!;
    const V = this.veh!;
    const win = this.window!;
    this.world = w;
    for (let k = 0; k < V.cancelledN; k++) P.release(V.cancelled[k]!);
    V.cancelledN = 0;
    if (!w.window.ready) return;
    if (win.seeding || w.tick % 5 === 0) {
      P.fill(w, this.owner, win.links, win.linkCount, this.hour, win.seeding);
      P.drop(w);
    }
    if (dt > 0) {
      V.sort(this.links!);
      P.depart(w, this.hour, dt, this.launch);
    }
  }

  /** A parked car in space k on link l pulls out into the kerb lane (same agent), if there is room. */
  private readonly launch = (k: number, l: number, slot: number): boolean => {
    const L = this.links!;
    const V = this.veh!;
    const P = this.parking!;
    const kind = P.spKind[k]!;
    const len = kindLook(kind).length;
    const lane = L.lanes[l]! - 1;
    const s = P.spS[k]! + len / 2;
    if (V.live >= V.cap || !this.window!.roomAt(V, l, lane, s, len, 10)) return false;
    const i = V.add();
    V.slot[i] = slot;
    V.kind[i] = kind;
    V.link[i] = l;
    V.lane[i] = lane;
    V.s[i] = s;
    V.v[i] = 0;
    V.len[i] = len;
    const w = this.world!;
    V.v0f[i] = 0.85 + w.rng.next() * 0.3;
    V.lat[i] = P.kerbLat(l);
    V.heading[i] = w.agents.pos[slot * 4 + 3]!;
    return true;
  };

  /** One IDM substep for every vehicle. */
  private step(w: SimWorld, dt: number): void {
    const L = this.links!;
    const V = this.veh!;
    const sig = this.signals!;
    V.sort(L);
    this.substep++;
    for (let k = 0; k < this.etaNextN; k++) this.etaNext[this.etaNextSet[k]!] = Infinity;
    this.etaNextN = 0;
    const o = V.order;
    const total = V.live; // removals during the loop must not shorten it
    for (let r = 0; r < total; r++) {
      const i = o[r]!;
      if (!V.alive[i]) continue;
      const l = V.link[i]!;
      const key = L.laneBase[l]! + V.lane[i]!;
      const laneEnd = V.laneStart[key + 1]!;
      const v = V.v[i]!;
      const len = L.length[l]!;
      const toEnd = len - V.s[i]!;
      // the turn is chosen 80 m before the junction, and the vehicle moves to its lane if there is room
      if (V.next[i] === -1 && toEnd < 80) V.next[i] = this.window!.chooseNext(w, l, this.hour);
      if (V.next[i]! >= 0 && toEnd > LANE_CHANGE_MIN_M && V.park[i]! < 0 && v > LANE_CHANGE_MIN_V)
        this.toTurnLane(i, l, V.next[i]!);
      let gap = Infinity;
      let vl = 0;
      if (r + 1 < laneEnd) {
        const j = o[r + 1]!;
        gap = V.s[j]! - V.len[j]! - V.s[i]!;
        vl = V.v[j]!;
      } else {
        // lane leader: junction control, then the tail of the next link
        if (toEnd < 60) {
          if (this.etaNext[l] === Infinity) this.etaNextSet[this.etaNextN++] = l;
          this.etaNext[l] = Math.min(this.etaNext[l]!, toEnd / Math.max(v, 0.5));
        }
        const st = sig.state(L, l, this.t + toEnd / Math.max(v, 1));
        // the stop line lies before the junction box (junctions.stopBack); past it, a vehicle goes on
        const toStop = toEnd - this.junctions!.stopBack[l]!;
        let stop = false;
        if (sig.group[l] !== 255) {
          stop = toStop > 0 && st !== GREEN && !(st === AMBER && toStop < (v * v) / (2 * IDM.b) + 1);
        } else if (
          L.cls[l]! > this.nodeTopCls[l]! &&
          toStop > 0 &&
          toEnd < YIELD_ZONE_M &&
          V.wait[i]! < MAX_WAIT_S
        ) {
          stop = this.mustYield(l);
        } else if (
          L.cls[l]! === this.nodeTopCls[l]! &&
          toStop > 0 &&
          toEnd < YIELD_ZONE_M &&
          V.wait[i]! < MAX_WAIT_S
        ) {
          // roads of the same rank, no signals: priority to the right (Czech road rules, § 22)
          stop = this.yieldRight(l);
        }
        if (stop) {
          gap = Math.max(toStop, 0);
          vl = 0;
          if (v < 0.5) V.wait[i] = V.wait[i]! + dt;
        } else {
          const n = V.next[i]!;
          const canStop = toStop > (v * v) / (2 * IDM.bMax) + 0.5;
          if (
            n >= 0 &&
            toEnd < 20 &&
            V.wait[i]! < JUNCTION_MAX_WAIT_S &&
            canStop &&
            !this.junctions!.free(l, n, this.t, i)
          ) {
            // a conflicting movement holds the junction: wait at the stop line
            gap = Math.max(toStop, 0);
            vl = 0;
            if (v < 0.5) V.wait[i] = V.wait[i]! + dt;
          } else if (n >= 0) {
            const nk = L.laneBase[n]! + targetLane(this.net!, L, n, V.lane[i]!);
            if (V.laneStart[nk + 1]! > V.laneStart[nk]!) {
              const j = o[V.laneStart[nk]!]!;
              gap = toEnd + V.s[j]! - V.len[j]!;
              vl = V.v[j]!;
            }
            // don't block the box: at a junction, wait at the stop line until the next link has room
            // for the whole vehicle (it used to enter with a metre of room and stand across the
            // junction, its rear in the way of the other approaches). No time-out: entering without
            // room gains nothing (advance() holds it at the link's end, inside the box), and the wait
            // is capped below the junction fail-safe, so a vehicle that waited for room does not then
            // drive through a conflicting movement
            if (
              canStop &&
              toEnd < 20 &&
              vl < 2 &&
              gap - toEnd < V.len[i]! + IDM.s0 &&
              this.junctions!.entry(l)
            ) {
              gap = Math.min(gap, Math.max(toStop, 0));
              vl = 0;
              if (v < 0.5) V.wait[i] = Math.min(V.wait[i]! + dt, JUNCTION_MAX_WAIT_S - 1);
            }
            // another lane of this approach turns into the same lane: zip in behind its leader
            if (toEnd < 40) {
              const j = mergeLeader(this.net!, L, V, l, i, n);
              if (j >= 0 && V.s[j]! - V.len[j]! - V.s[i]! < gap) {
                gap = V.s[j]! - V.len[j]! - V.s[i]!;
                vl = V.v[j]!;
              }
            }
            // committed (it can no longer stop, or it leaves the stop line with room beyond the
            // junction): hold the movement from here, so a conflicting vehicle arriving meanwhile
            // waits (it used to be reserved only at the node, and two vehicles that both found the
            // junction free entered it together)
            // a vehicle on a short link inside the junction cluster is crossing it: its onward movement
            // is held all the way (it used to be reserved only on leaving, and crossing flows met it)
            const inside = this.junctions!.internal(l);
            if ((toEnd < 20 || inside) && (inside || !canStop || (toStop < 3 && gap - toEnd > V.len[i]! + 1)))
              this.junctions!.reserve(l, n, this.t, V.len[i]! + toEnd, v, i);
          }
        }
      }
      // a tram or bus ahead in the lane, or a person on the carriageway (sensed at the tick start)
      const og = V.obs[i]! - (V.s[i]! - V.obsS[i]!);
      if (og < gap) {
        gap = og;
        vl = V.obsV[i]!;
        if (v < 0.5) V.wait[i] = V.wait[i]! + dt;
      }
      const pk = V.park[i]!;
      if (pk >= 0) {
        // stop with the front at the end of the reserved space; overshot (pushed on): give up
        const stopS = this.parking!.spS[pk]! + V.len[i]! / 2;
        if (V.s[i]! > stopS + 2) {
          this.parking!.release(pk);
          V.park[i] = -1;
        } else if (stopS - V.s[i]! + IDM.s0 < gap) {
          gap = stopS - V.s[i]! + IDM.s0;
          vl = 0;
        }
      }
      const v0 = L.speed[l]! * V.v0f[i]!;
      const acc = idmAccel(v, v0, gap, vl);
      integrateInto(v, acc, dt, this.dvds);
      V.v[i] = v + this.dvds[0]!;
      V.s[i] = V.s[i]! + this.dvds[1]!;
      if (V.v[i]! > 0.5) V.wait[i] = Math.min(V.wait[i]!, MAX_WAIT_S - 1) * 0.98;
      else if (gap === Infinity) V.wait[i] = V.wait[i]! + dt;
      // still in the junction box (rear within 8 m of its entry): keep the movement reserved
      if (V.prev[i]! >= 0 && V.s[i]! - V.len[i]! < 8) this.junctions!.hold(V.prev[i]!, l, this.t, i);
      if (V.s[i]! >= len) this.advance(w, i);
    }
    const tmp = this.eta;
    this.eta = this.etaNext;
    this.etaNext = tmp;
    const tmpSet = this.etaSet;
    this.etaSet = this.etaNextSet;
    this.etaNextSet = tmpSet;
    const tmpN = this.etaN;
    this.etaN = this.etaNextN;
    this.etaNextN = tmpN;
    this.t += dt;
    if (this.signals) {
      this.signals.t = this.t;
      w.signals = this.signals;
    }
  }

  /** Vehicle i on link l moves to the lane of its turn onto n, if that lane has room beside it. */
  private toTurnLane(i: number, l: number, n: number): void {
    const V = this.veh!;
    const want = turnLane(this.net!, this.links!, this.junctions!, l, n, V.lane[i]!);
    if (want === V.lane[i]) return;
    // one lane at a time, towards the wanted one
    const step = want > V.lane[i]! ? V.lane[i]! + 1 : V.lane[i]! - 1;
    if (this.window!.roomAt(V, l, step, V.s[i]!, V.len[i]!, V.len[i]! + 2)) V.lane[i] = step;
  }

  /** A bigger road's vehicle reaches the node within YIELD_ETA_S. */
  private mustYield(l: number): boolean {
    const L = this.links!;
    const node = L.to[l]!;
    const top = this.nodeTopCls[l]!;
    for (let k = L.inStart[node]!; k < L.inStart[node + 1]!; k++) {
      const m = L.inList[k]!;
      if (m !== l && L.cls[m] === top && this.eta[m]! < YIELD_ETA_S) return true;
    }
    return false;
  }

  /**
   * An approach of the same rank coming from the right (it travels to this one's left) reaches the
   * node within YIELD_ETA_S: give way (right-hand rule at an unsigned junction of equal roads). Four
   * cars from four sides all wait until one has waited MAX_WAIT_S and goes (it is not then yielding).
   */
  private yieldRight(l: number): boolean {
    const L = this.links!;
    const node = L.to[l]!;
    const cls = L.cls[l]!;
    const d = this.dirA;
    linkDir(this.net!, l, true, d);
    // right normal of the travel direction (links.ts segNormal)
    const rx = -d[1]!;
    const rz = d[0]!;
    const dm = this.dirB;
    for (let k = L.inStart[node]!; k < L.inStart[node + 1]!; k++) {
      const m = L.inList[k]!;
      if (m === l || (m ^ 1) === l || L.cls[m] !== cls || !(this.eta[m]! < YIELD_ETA_S)) continue;
      linkDir(this.net!, m, true, dm);
      // m travels to our left (it comes from our right) and is not the oncoming way
      if (dm[0]! * rx + dm[1]! * rz < -0.5) return true;
    }
    return false;
  }

  private readonly dirA = new Float64Array(2);
  private readonly dirB = new Float64Array(2);

  /** Past the end of its link: onto the chosen next link, or out at a sink. */
  private advance(w: SimWorld, i: number): void {
    const L = this.links!;
    const V = this.veh!;
    const net = this.net!;
    const l = V.link[i]!;
    let n = V.next[i]!;
    if (n === -1) n = this.window!.chooseNext(w, l, this.hour);
    if (n < 0) {
      // natural sink: the network edge, or a dead-end service road (garage, courtyard)
      const sinkOk = (net.nodeFlags[L.to[l]!]! & NODE_BOUNDARY) !== 0 || L.cls[l]! >= 8;
      const end = L.to[l]!;
      if (sinkOk || w.window.zone(net.nodeX[end]!, net.nodeZ[end]!) === ZONE_OUTSIDE) {
        this.counters.despawnSink++;
        this.remove(w, i, true);
        return;
      }
      V.s[i] = L.length[l]!;
      V.v[i] = 0;
      return;
    }
    // merging into the same lane from two links (or two lanes into one): only one per substep, and
    // only with room behind the lane's last vehicle; otherwise wait at the stop line
    const lane = targetLane(net, L, n, V.lane[i]!);
    const nk = L.laneBase[n]! + lane;
    const tail = V.laneStart[nk + 1]! > V.laneStart[nk]! ? V.order[V.laneStart[nk]!]! : -1;
    const over = V.s[i]! - L.length[l]!;
    const blocked =
      this.entered[nk] === this.substep ||
      (tail >= 0 && V.alive[tail] && V.link[tail] === n && V.s[tail]! - V.len[tail]! - over < IDM.s0 * 0.5);
    if (blocked) {
      V.s[i] = L.length[l]!;
      V.v[i] = 0;
      return;
    }
    this.entered[nk] = this.substep;
    this.junctions!.reserve(l, n, this.t, V.len[i]!, V.v[i]!, i);
    V.prev[i] = l;
    V.obs[i] = Infinity;
    V.s[i] = over;
    V.link[i] = n;
    V.lane[i] = lane;
    V.next[i] = -1;
    V.hint[i] = 0;
    V.wait[i] = 0;
    const P = this.parking;
    if (P && lane === L.lanes[n]! - 1 && P.canPark(V.kind[i]!) && w.rng.next() < PARK_P) {
      if (P.linkOccupancy(n) < P.occupancy(this.hour)) {
        const k = P.freeAhead(n, over + 20);
        if (k >= 0) {
          P.reserve(k);
          V.park[i] = k;
        }
      }
    }
  }

  remove(w: SimWorld, i: number, fade: boolean): void {
    const V = this.veh!;
    const slot = V.slot[i]!;
    if (slot >= 0) w.agents.despawn(slot, fade);
    V.remove(i);
  }

  /** Agent positions from link, lane and s; vehicles left outside the window are dropped. */
  private place(w: SimWorld): void {
    const net = this.net!;
    const V = this.veh!;
    const pt = this.pt;
    const path = this.path!;
    const ease = Math.min(1, w.dt * 8);
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const l = V.link[i]!;
      const pk = V.park[i]!;
      const toSpace = pk >= 0 ? this.parking!.spS[pk]! + V.len[i]! / 2 - V.s[i]! : Infinity;
      const target = toSpace < PARK_EASE_M ? this.parking!.kerbLat(l) : path.laneLat(l, V.lane[i]!);
      const dl = target - V.lat[i]!;
      // a lane change moves sideways only while driving (at most 1 m across per 3.5 m along, a gentle
      // S): it used to slide at 1.6 m/s whatever the speed, so a queued car drifted sideways into the
      // next lane standing still. Easing into a kerb space may creep (parallel parking).
      const adv = V.v[i]! * w.dt;
      const creep = toSpace < PARK_EASE_M ? 0.3 * w.dt : 0;
      const maxShift = Math.min(LANE_SHIFT_MPS * Math.max(w.dt, 0.1), adv / 3.5 + creep);
      const shift = Math.max(-maxShift, Math.min(maxShift, dl));
      V.lat[i] = V.lat[i]! + shift;
      // s is the vehicle's front; the agent (and the drawn model, and senseAhead) is its middle. It used
      // to be placed at s, so every vehicle was drawn half a length ahead of where the simulation had it:
      // over the stop line into the junction while waiting, and into the one in front in a queue's turn
      const mid = V.s[i]! - V.len[i]! / 2;
      if (V.prev[i]! >= 0 && mid > TURN_R) V.prev[i] = -1;
      path.point(l, mid, V.lat[i]!, V.lane[i]!, V.hint[i]!, V.prev[i]!, V.next[i]!, pt);
      V.hint[i] = pt[4]!;
      if (w.window.farOutside(pt[0]!, pt[2]!)) {
        this.counters.despawnOutside++;
        this.remove(w, i, false);
        continue;
      }
      if (V.wait[i]! > STUCK_S && w.window.hidden(pt[0]!, pt[2]!)) {
        this.counters.stuck++;
        this.remove(w, i, false);
        continue;
      }
      if (V.wait[i]! > STUCK_VISIBLE_S && V.v[i]! < 0.1) {
        this.counters.stuckVisible++;
        this.remove(w, i, true);
        continue;
      }
      const slot = V.slot[i]!;
      // drawn like a car moves: forwards along its body, never backwards, and sideways only a little
      // (at most 1 m per 5 m driven). The path can step back or across where it switches between a
      // link and a junction curve, a lane index changes at a node or a lane line folds at a sharp bend;
      // the drawn point follows such a step only as the vehicle drives on (it used to jump, slide or
      // reverse). A step of more than 6 m (a placement) is taken as it is.
      const o = slot * 4;
      const px = w.agents.pos[o]!;
      const pz = w.agents.pos[o + 2]!;
      const placed = px !== 0 || pz !== 0;
      if (placed) {
        const ddx = pt[0]! - px;
        const ddz = pt[2]! - pz;
        if (ddx * ddx + ddz * ddz < 36) {
          const hx = Math.cos(V.heading[i]!);
          const hz = Math.sin(V.heading[i]!);
          const along = Math.max(0, ddx * hx + ddz * hz);
          const side = Math.max(-along * 0.2 - 0.004, Math.min(along * 0.2 + 0.004, ddz * hx - ddx * hz));
          pt[0] = px + hx * along - hz * side;
          pt[2] = pz + hz * along + hx * side;
        }
      }
      // heading: the path's tangent, turned towards a lane change, at most as fast as the distance
      // actually moved allows (steerHeading)
      const moved = placed ? Math.hypot(pt[0]! - px, pt[2]! - pz) : adv;
      V.heading[i] = steerHeading(V.heading[i]!, pt[3]!, shift, Math.min(moved, adv + 0.5), ease);
      if (toSpace < 1.5 && V.v[i]! < 0.3 && Math.abs(target - V.lat[i]!) < 0.05) {
        // at the kerb and stopped: the car is parked (same agent, now a parked car)
        V.park[i] = -1;
        this.parking!.occupy(w, pk, slot, V.kind[i]!, l, false);
        this.parking!.arrived++;
        V.remove(i);
        continue;
      }
      const drape = Number.isNaN(pt[1]!);
      w.agents.set(slot, pt[0]!, drape ? 0 : pt[1]!, pt[2]!, V.heading[i]!);
      const keep = w.agents.flags[slot]! & FLAG_SOURCE;
      // underground only where both vertices of the segment are (pack/under.py): a vehicle in a
      // tunnel's open cutting is drawn on the surface (it used to vanish there, user 2026-12-09)
      const lvl = segLevel(net, l, pt[4]!);
      w.agents.level[slot] = lvl;
      w.agents.flags[slot] = keep | (drape ? FLAG_DRAPE : 0) | (lvl === LEVEL_UNDER ? FLAG_UNDERGROUND : 0);
    }
  }

  stats(): Record<string, number> {
    return {
      vehicles: this.veh?.live ?? 0,
      msSense: this.prof[0]!,
      msStep: this.prof[1]!,
      msPlace: this.prof[2]!,
      msWindow: this.prof[3]!,
      msParking: this.prof[4]!,
      macro: this.demand?.macro ? 1 : 0,
      edges: this.net?.edgeFrom.length ?? 0,
      links: this.links ? this.links.outList.length : 0,
      ...this.counters,
      ...(this.window?.stats() ?? {}),
      ...(this.parking?.stats() ?? {}),
    };
  }
}
