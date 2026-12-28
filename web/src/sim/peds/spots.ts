// Where people walk and go: the peak density of each walkway edge (its type plus the activity spots
// on it), the next link at a node (towards the goal, with some wander), and goal picking weighted by
// the pull of the spots for each archetype (archetypes.ts).
import { SPOT, type PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import type { SimWorld } from '../world';
import type { AtStop } from './at-stop';
import type { PedRoutes } from './routes';
import { ARCH, pull, REACH } from './archetypes';
import type { Walkers } from './walkers';

/** People per metre of walkway at the daily peak, by walkway type 0–7 (estimates). */
const DENSITY = [0, 0.02, 0.012, 0.08, 0.01, 0.006, 0.02, 0.003];
/** Extra people on an edge per unit of spot weight (255 = a big sight: about 3 more people). */
const SPOT_PEOPLE = 3 / 255;
/** Walkways of less than this in all, joined to no other (m). */
const ISLAND_M = 80;
/** On less than this, joined to no other (a court with gates), the crowd of the counted streets round it does not walk. */
const COURT_M = 1500;
/** More people than this do not fit on a square metre of walkway and still walk. */
const MOST_PER_M2 = 0.5;
const GOAL_TRIES = 10;
/** The share of its draw a place behind a person has. */
const BEHIND = 0.08;

export class PedSpots {
  /** Peak people per metre per edge (walkway type and spots on it). */
  readonly dens: Float32Array;
  /** Per edge: the piece of the network it belongs to: one walks to no goal on another. */
  readonly piece: Int32Array;
  /** Spots per edge (CSR). */
  private readonly spotStart: Int32Array;
  private readonly spotList: Int32Array;
  private readonly stops: Int32Array;
  private readonly parks: Int32Array;

  /** The ways to their goals (null in small tests: by eye). */
  routes: PedRoutes | null = null;
  /** Where people wait at the stops (null: at the spot itself). */
  halts: AtStop | null = null;

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
  ) {
    const E = d.net.edgeFrom.length;
    const S = d.spotKind.length;
    this.spotStart = new Int32Array(E + 1);
    for (let i = 0; i < S; i++) this.spotStart[d.spotEdge[i]! + 1]!++;
    for (let e = 0; e < E; e++) this.spotStart[e + 1]! += this.spotStart[e]!;
    const fill = this.spotStart.slice(0, E);
    this.spotList = new Int32Array(S);
    for (let i = 0; i < S; i++) this.spotList[fill[d.spotEdge[i]!]!++] = i;
    const of = (kind: number): Int32Array => this.spotList.filter((k) => d.spotKind[k] === kind);
    this.stops = this.spotList.filter((k) => d.spotKind[k] === SPOT.stop || d.spotKind[k] === SPOT.metro);
    this.parks = of(SPOT.park);
    this.dens = new Float32Array(E);
    this.piece = new Int32Array(E);
    for (let e = 0; e < E; e++) {
      const len = Math.max(L.length[2 * e]!, 1);
      let extra = 0;
      for (let k = this.spotStart[e]!; k < this.spotStart[e + 1]!; k++)
        extra += d.spotWeight[this.spotList[k]!]! * SPOT_PEOPLE;
      const base = DENSITY[d.net.edgeCls[e]!] ?? 0;
      // busy places from pedestrian counts (footfall.yaml): the walkway's own density scales up
      const most = MOST_PER_M2 * Math.max(d.width?.[e] ?? 0, 2);
      this.dens[e] = Math.min((base + (base ? extra / len : 0)) * (d.density?.[e] ?? 1), most);
    }
    this.dropIslands();
  }

  /** A few metres of path joined to no other: nobody can walk there but to and fro. */
  private dropIslands(): void {
    const { L, dens } = this;
    const N = this.d.net.nodeX.length;
    const up = Int32Array.from({ length: N }, (_, k) => k);
    const root = (k: number): number => {
      while (up[k] !== k) k = up[k] = up[up[k]!]!;
      return k;
    };
    for (let e = 0; e < dens.length; e++) if (dens[e]) up[root(L.from[2 * e]!)] = root(L.to[2 * e]!);
    const size = new Float32Array(N);
    let most = 0;
    for (let e = 0; e < dens.length; e++)
      if (dens[e]) most = Math.max(most, (size[root(L.from[2 * e]!)]! += L.length[2 * e]!));
    for (let e = 0; e < dens.length; e++) {
      this.piece[e] = root(L.from[2 * e]!);
      const m = size[this.piece[e]!]!;
      if (dens[e] && m < Math.min(ISLAND_M, most)) dens[e] = 0;
      else if (m < Math.min(COURT_M, most)) dens[e]! /= Math.max(1, this.d.density?.[e] ?? 1);
    }
  }

  /** Next link at the end of l: on the way to the goal (routes.ts; else by eye); back only at a dead end. */
  chooseNext(w: SimWorld, P: Walkers, i: number, l: number): number {
    const L = this.L;
    const way = this.routes?.next(P, i, l, w.agents.id[P.slot[i]!]!, w.tick) ?? -1;
    if (way >= 0) return way;
    const net = this.d.net;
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

  /**
   * A new goal near person i: a few random window links (list) within reach, weighted by the pull of
   * their spots for this archetype; the spot itself, or a random point on a link without one.
   */
  nextGoal(w: SimWorld, P: Walkers, i: number, list: Int32Array, listN: number): void {
    const L = this.L;
    const d = this.d;
    P.goals[i] = Math.max(0, P.goals[i]! - 1);
    const a = P.arch[i]!;
    const reach2 = REACH[a]! * REACH[a]!;
    const o = P.slot[i]! * 4;
    const px = w.agents.pos[o]!;
    const pz = w.agents.pos[o + 2]!;
    // bad weather sends some to a stop instead of all the way on foot, heat some into the shade of a park
    const r = w.rng.next();
    const { transit, shade } = w.weather;
    if (r < transit + shade && a !== ARCH.jogger && a !== ARCH.police) {
      const sp = this.nearest(
        w,
        r < transit ? this.stops : this.parks,
        px,
        pz,
        Math.sqrt(reach2),
        P.link[i]! >> 1,
      );
      if (sp >= 0) {
        const at = d.spotKind[sp] === SPOT.stop ? this.halts?.along(i, sp, w.rng.next()) : undefined;
        this.setGoal(P, i, d.spotEdge[sp]!, sp, at ?? d.spotS[sp]!);
        return;
      }
    }
    const hx = Math.cos(w.agents.pos[o + 3]!);
    const hz = Math.sin(w.agents.pos[o + 3]!);
    const here = this.piece[P.link[i]! >> 1]!;
    let pick = -1;
    let pickW = 0;
    let total = 0;
    for (let t = 0; t < GOAL_TRIES && listN; t++) {
      const l = list[Math.floor(w.rng.next() * listN)]!;
      const e = l >> 1;
      if (!this.dens[e] || this.piece[e] !== here) continue;
      const v = d.net.vertStart[e]!;
      const dx = d.net.vx[v]! - px;
      const dz = d.net.vz[v]! - pz;
      if (dx * dx + dz * dz > reach2) continue;
      let wt = 0.3;
      for (let k = this.spotStart[e]!; k < this.spotStart[e + 1]!; k++) {
        const sp = this.spotList[k]!;
        wt += (pull(a, d.spotKind[sp]!) * d.spotWeight[sp]!) / 64;
      }
      // nobody walks to and fro: what lies behind them seldom draws them
      if (dx * hx + dz * hz < -0.3 * Math.sqrt(dx * dx + dz * dz)) wt *= BEHIND;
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
    const len = L.length[2 * pick]!;
    let s = spot >= 0 ? d.spotS[spot]! : w.rng.next() * len;
    // (on the street they are in: on ahead)
    if (spot < 0 && pick === P.link[i]! >> 1) {
      const u = (P.s[i]! + w.rng.next() * (len - P.s[i]!)) / Math.max(len, 0.01);
      s = (P.link[i]! & 1 ? 1 - u : u) * len;
    }
    if (spot >= 0 && d.spotKind[spot] === SPOT.stop) s = this.halts?.along(i, spot, w.rng.next()) ?? s;
    this.setGoal(P, i, pick, spot, s);
  }

  private setGoal(P: Walkers, i: number, edge: number, spot: number, s: number): void {
    const net = this.d.net;
    P.goalEdge[i] = edge;
    P.goalSpot[i] = spot;
    P.goalS[i] = s;
    const v = net.vertStart[edge]!;
    const vEnd = net.vertStart[edge + 1]! - 1;
    P.goalX[i] = (net.vx[v]! + net.vx[vEnd]!) / 2;
    P.goalZ[i] = (net.vz[v]! + net.vz[vEnd]!) / 2;
  }

  /** One of the nearest of these spots within `reach` metres of (x, z) that one can walk to from edge `from`, or -1. */
  private nearest(w: SimWorld, spots: Int32Array, x: number, z: number, reach: number, from: number): number {
    const { net, spotEdge } = this.d;
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < spots.length; k++) {
      const e = spotEdge[spots[k]!]!;
      const v = net.vertStart[e]!;
      const d = Math.hypot(net.vx[v]! - x, net.vz[v]! - z);
      if (d > reach || !this.dens[e] || this.piece[e] !== this.piece[from]) continue;
      const score = d * (0.6 + 0.8 * w.rng.next());
      if (score < bestD) {
        bestD = score;
        best = spots[k]!;
      }
    }
    return best;
  }
}
