// Walkways under the new houses of construction projects (world.ts built) are shut in the same way.
// Walkways inside a closed band (a fire, a flood; sim/closures.ts, CLOSE_PED) are shut: their density
// is set to 0 while closed (spots.ts), so nobody is placed there, routes into them or picks a goal on
// them (chooseNext turns back at a dead end), and people already on them turn round and choose a new
// goal. Walkways under the flood (sim/flood-state.ts) are shut the same way. Run once per change of
// the closures or of the flood. Where whole streets are under water, turning round was not enough: people
// wandered on in it from one shut walkway to the next (user 2026-12-22: "during floods, people continue
// walking"). So each junction inside knows the way to the nearest dry walkway (`exit`) and people hurry
// along it; those too far from any go indoors: they fade out, a few at a time. A bit of walkway the water
// cuts off from the rest (a landing, a pier) is shut with it: people stood there with water all round (user
// 2026-12-22: "during floods some people may get stuck at weird places").
import { CLOSE_PED } from '../closures';
import { bandStretches, ringLinks } from '../closure-map';
import type { PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import type { SimWorld } from '../world';
import { POSE } from './archetypes';
import type { PedSpots } from './spots';
import type { Walkers } from './walkers';

/** Nobody walks further than this through a closed area to get out (m): they go into a house. */
const EXIT_MAX_M = 120;
/** ... and this share of them each time it is looked at (every INDOORS_EVERY ticks). */
const INDOORS_P = 0.25;
const INDOORS_EVERY = 10;
/** Open walkways the water cuts off are an island when they are shorter than this in all (m). */
const ISLAND_M = 500;
/** They turn round only for a way out this much shorter (m), so a rising flood does not turn them to and fro. */
const TURN_GAIN_M = 2;
/** People leaving a closed walkway walk this much faster. */
export const HURRY = 1.5;

export class ClosedWalks {
  private rev = 0;
  private floodRev = 0;
  private builtRev = 0;
  /** Edges shut now, and their density before. */
  private readonly shut: number[] = [];
  private readonly was: number[] = [];
  private readonly mark: Uint8Array;
  private readonly pt = new Float64Array(3);
  /** Per node: metres to the nearest open walkway along shut ones, and the link to take (-1: it is here). */
  private readonly far: Float32Array;
  private readonly way: Int32Array;
  private readonly touched: number[] = [];
  /** Edges shut now (stats), and people who turned round. */
  closedEdges = 0;
  turned = 0;
  /** Walkways shut because the water cuts them off (stats). */
  islands = 0;
  /** People who went indoors, too far from any open walkway. */
  indoors = 0;

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
    private readonly spots: PedSpots,
  ) {
    this.mark = new Uint8Array(d.net.edgeFrom.length);
    this.from = new Float32Array(this.mark.length).fill(Infinity);
    this.to = new Float32Array(this.mark.length).fill(-Infinity);
    this.far = new Float32Array(d.net.nodeX.length).fill(Infinity);
    this.way = new Int32Array(d.net.nodeX.length).fill(-1);
  }

  /** Per shut edge: the stretch itself (m along its even link; the whole of it when under water). */
  private readonly from: Float32Array;
  private readonly to: Float32Array;

  private readonly band = (l: number, s0: number, s1: number): void => {
    this.add(l);
    const [e, len] = [l >> 1, this.L.length[l]!];
    this.from[e] = Math.min(this.from[e]!, l & 1 ? len - s1 : s0);
    this.to[e] = Math.max(this.to[e]!, l & 1 ? len - s0 : s1);
  };

  /** Which way someone at s on link l has to go so as not to walk through what is shut: 1 on, -1 back, 0 either. */
  private side(l: number, s: number): number {
    const [e, len] = [l >> 1, this.L.length[l]!];
    if (this.from[e] === Infinity) return 0;
    const u = l & 1 ? len - s : s;
    const d = u < this.from[e]! ? -1 : u > this.to[e]! ? 1 : 0;
    return l & 1 ? -d : d;
  }

  private readonly add = (l: number): void => {
    const e = l >> 1;
    if (this.mark[e]) return;
    this.mark[e] = 1;
    this.shut.push(e);
    this.was.push(this.spots.dens[e]!);
    this.spots.dens[e] = 0;
  };

  /** Whether walkway edge e is shut now. */
  isShut(e: number): boolean {
    return this.mark[e] === 1;
  }

  /** The next link for someone on a shut walkway who comes to node a: out of the closed area (-1: open here). */
  exit(a: number): number {
    return this.way[a]!;
  }

  /** Shuts the open walkways that only shut ones join to the rest. */
  private cutOff(): void {
    const { L, mark } = this;
    const seen = new Set<number>();
    // (nodes known to belong to the rest of the city)
    const city = new Set<number>();
    const edges = this.shut.length;
    for (let q = 0; q < edges; q++)
      for (const start of [L.to[2 * this.shut[q]!]!, L.to[2 * this.shut[q]! + 1]!]) {
        if (seen.has(start)) continue;
        seen.add(start);
        const nodes = [start];
        const found = new Set<number>();
        let sum = 0;
        let island = true;
        for (let k = 0; k < nodes.length && island; k++)
          for (let j = L.outStart[nodes[k]!]!; j < L.outStart[nodes[k]! + 1]!; j++) {
            const m = L.outList[j]!;
            if (mark[m >> 1] || found.has(m >> 1)) continue;
            found.add(m >> 1);
            sum += L.length[m]!;
            const b = L.to[m]!;
            if (city.has(b) || sum > ISLAND_M) {
              island = false;
              break;
            }
            if (!seen.has(b)) {
              seen.add(b);
              nodes.push(b);
            }
          }
        if (!island) {
          for (const b of nodes) city.add(b);
          continue;
        }
        for (const e of found) this.add(2 * e);
        this.islands += found.size;
      }
  }

  /** The way out from every node of the shut walkways (from the open ones inwards, shortest first enough). */
  private exits(): void {
    const { L, far, way, touched } = this;
    for (const a of touched) {
      far[a] = Infinity;
      way[a] = -1;
    }
    touched.length = 0;
    for (const e of this.shut)
      for (const a of [L.to[2 * e]!, L.to[2 * e + 1]!]) {
        if (far[a] === 0) continue;
        for (let k = L.outStart[a]!; k < L.outStart[a + 1]!; k++)
          if (this.spots.dens[L.outList[k]! >> 1]! > 0) {
            far[a] = 0;
            touched.push(a);
            break;
          }
      }
    for (let q = 0; q < touched.length; q++) {
      const a = touched[q]!;
      for (let k = L.outStart[a]!; k < L.outStart[a + 1]!; k++) {
        const m = L.outList[k]!;
        if (!this.mark[m >> 1] || !L.valid[m ^ 1]) continue;
        const b = L.to[m]!;
        // (rather a longer way than through the middle of what is shut)
        const e = m >> 1;
        const d =
          far[a]! + L.length[m]! + (this.to[e]! > this.from[e]! ? 2 * (this.to[e]! - this.from[e]!) : 0);
        if (d >= far[b]! || d > 2 * EXIT_MAX_M) continue;
        far[b] = d;
        way[b] = m ^ 1;
        touched.push(b);
      }
    }
  }

  /** Metres from s on link l to an open walkway, going on. */
  private ahead(l: number, s: number): number {
    return this.far[this.L.to[l]!]! + this.L.length[l]! - s;
  }

  /** People too far from any open walkway go into the houses, a few at a time. */
  goIndoors(w: SimWorld, P: Walkers, leave: (i: number) => void): void {
    if (!this.shut.length || w.tick % INDOORS_EVERY !== 0) return;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const l = P.link[i]!;
      if (!this.mark[l >> 1] || this.ahead(l, P.s[i]!) <= EXIT_MAX_M) continue;
      const o = P.slot[i]! * 4;
      if (w.rng.next() > INDOORS_P && !w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!)) continue;
      this.indoors++;
      leave(i);
    }
  }

  /** Remaps on a change of the closures; people on a newly shut walkway turn round. */
  sync(w: SimWorld, P: Walkers, newGoal: (i: number) => void): void {
    if (w.closures.rev === this.rev && w.flood.rev === this.floodRev && w.built.rev === this.builtRev) return;
    this.builtRev = w.built.rev;
    this.rev = w.closures.rev;
    this.floodRev = w.flood.rev;
    w.flood.mapWalks(this.d.net);
    for (let k = 0; k < this.shut.length; k++) {
      this.spots.dens[this.shut[k]!] = this.was[k]!;
      this.mark[this.shut[k]!] = 0;
      this.from[this.shut[k]!] = Infinity;
      this.to[this.shut[k]!] = -Infinity;
    }
    this.shut.length = 0;
    this.was.length = 0;
    for (const c of w.closures.list) {
      if (c.modes & CLOSE_PED && c.line.length) bandStretches(this.d.net, this.L, c, this.pt, this.band);
    }
    // the new houses of construction projects stand on some walkways
    if (w.built.rings.length) ringLinks(this.d.net, this.L, w.built.rings, this.pt, this.add);
    if (w.flood.q > 0 && w.flood.walkQ) {
      const E = Math.min(w.flood.walkQ.length, this.mark.length);
      for (let e = 0; e < E; e++) if (w.flood.walkClosed(e)) this.add(2 * e);
    }
    this.islands = 0;
    if (w.flood.q > 0) this.cutOff();
    this.closedEdges = this.shut.length;
    this.exits();
    if (!this.shut.length) return;
    const L = this.L;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const l = P.link[i]!;
      if (this.mark[l >> 1]) {
        // the shorter way out; on or back (they are drawn following the path point: a turn, not a jump)
        const s = P.s[i]!;
        const back = Math.max(0, L.length[l]! - s);
        const go = this.side(l, s);
        if (go < 0 || (!go && this.ahead(l ^ 1, back) + TURN_GAIN_M < this.ahead(l, s))) {
          P.link[i] = l ^ 1;
          P.s[i] = back;
          P.sign[i] = -P.sign[i]!;
        }
        P.next[i] = -1;
        P.timer[i] = 0;
        P.pose[i] = POSE.walk;
        this.turned++;
      } else if (P.next[i]! >= 0 && this.mark[P.next[i]! >> 1]) P.next[i] = -1;
      if (this.mark[P.goalEdge[i]!]) newGoal(i);
    }
  }
}
