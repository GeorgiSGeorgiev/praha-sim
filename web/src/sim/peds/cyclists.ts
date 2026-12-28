// People on bicycles on the cycle paths (user wish, fix round Part 4). They are people of the walkable
// graph: the same window, the same crossings, the same way round a closure. On an edge mapped as a cycle
// path (cycling.json) they ride, on the right; anywhere else they get off and push. They look for the
// next cycle path at every node, slow down behind people, and leave only out of view, never at a door.
import { bicycleLevel, type CyclingData } from '../data/cycling';
import { WALK, type PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import type { SimWorld } from '../world';
import { ARCH, POSE, SPEED } from './archetypes';
import type { Walkers } from './walkers';

/** Pushing the bicycle (m/s). */
const PUSH_V = 1.25;
/** Riding over a marked cycle crossing, and behind people (m/s). */
const CROSS_V = 2.6;
const BEHIND_V = 1.4;
/** How hard they brake and speed up (m/s²). */
const BRAKE = 2.2;
const SPEED_UP = 0.8;
/** They look this far ahead for people (m + s). */
const LOOK_M = 2;
const LOOK_S = 1.1;
/** Keeping right on a cycle path: the spread in its width, 0 the middle, 0.5 the right edge. */
const RIGHT = 0.22;
/** How many nodes ahead a cyclist looks for a cycle path when its own ends. */
const DEEP = 3;

export class Cyclists {
  /** Per walkway edge: a cycle path. */
  readonly path: Uint8Array;
  /** Cyclists per cycle path edge now. */
  readonly count: Int32Array;
  /** Metres of cycle path (tools). */
  km = 0;
  private level = 0;
  private perM = 0;

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
    c: CyclingData,
  ) {
    const E = d.net.edgeFrom.length;
    this.path = new Uint8Array(E);
    this.count = new Int32Array(E);
    for (const e of c.paths)
      if (e < E && d.net.edgeCls[e] !== WALK.steps) {
        this.path[e] = 1;
        this.km += L.length[2 * e]! / 1000;
      }
    this.shares = c.shares;
  }
  private readonly shares: CyclingData['shares'];

  /** `weather`: the share still riding in it. */
  setTime(month: number, h: number, weather = 1): void {
    this.level = bicycleLevel(this.shares, month, h) * weather;
    this.perM = this.shares.pathPerM * this.level;
  }

  /** How many cyclists edge e should have now. */
  target(e: number): number {
    if (!this.path[e] || !this.perM) return 0;
    return Math.floor(this.perM * this.L.length[2 * e]! + (Math.imul(e + 11, 2654435761) >>> 8) / 16777216);
  }

  rides(l: number): boolean {
    return this.path[l >> 1] === 1;
  }

  /** The next link at the end of l: on along the cycle paths, else towards the nearest one. */
  chooseNext(w: SimWorld, l: number, shut: (e: number) => boolean = () => false): number {
    const L = this.L;
    let best = -1;
    let score = -Infinity;
    const node = L.to[l]!;
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (l ^ 1) || !L.valid[m] || this.d.net.edgeCls[m >> 1] === WALK.steps) continue;
      if (shut(m >> 1)) continue;
      const sc = this.reach(m, DEEP) + w.rng.next();
      if (sc > score) {
        score = sc;
        best = m;
      }
    }
    return best >= 0 ? best : L.valid[l ^ 1] ? l ^ 1 : -1;
  }

  /** 2 × the nodes left when a cycle path is met on or after link m (0: none within `deep`). */
  private reach(m: number, deep: number): number {
    if (this.path[m >> 1]) return 2 * deep;
    if (deep <= 1) return 0;
    const L = this.L;
    const node = L.to[m]!;
    let best = 0;
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const n = L.outList[k]!;
      if (n !== (m ^ 1) && L.valid[n]) best = Math.max(best, this.reach(n, deep - 1));
    }
    return best;
  }

  /** Speed and pose of cyclist i for this tick. */
  drive(w: SimWorld, P: Walkers, i: number, dt: number): void {
    const l = P.link[i]!;
    const rides = this.rides(l);
    let want = rides ? SPEED[ARCH.cyclist]! * (0.85 + (P.slot[i]! % 31) / 100) : PUSH_V;
    if (rides && this.d.net.edgeCls[l >> 1] === WALK.crossing) want = CROSS_V;
    // off the path soon: down to walking pace before the end, not at it
    const n = P.next[i]!;
    const left = this.L.length[l]! - P.s[i]!;
    if (rides && left < 6 && n >= 0 && !this.rides(n)) want = Math.min(want, PUSH_V + 0.35 * left);
    const v = P.v[i]!;
    if (rides && v > BEHIND_V && !P.far[i] && P.placed[i] && this.peopleAhead(w, P, i, v)) want = BEHIND_V;
    P.v[i] = want < v ? Math.max(want, v - BRAKE * dt) : Math.min(want, v + SPEED_UP * dt);
    P.pose[i] = rides ? POSE.sit : POSE.walk;
    // on the right of the path; beside it on foot
    const off = rides ? RIGHT : 0.3;
    P.off[i] = P.off[i]! + Math.max(-0.15 * dt, Math.min(0.15 * dt, off - P.off[i]!));
  }

  private peopleAhead(w: SimWorld, P: Walkers, i: number, v: number): boolean {
    const h = P.dispH[i]!;
    const look = LOOK_M + LOOK_S * v;
    const x = P.dispX[i]! + Math.cos(h) * 0.95;
    const z = P.dispZ[i]! + Math.sin(h) * 0.95;
    const slot = P.slot[i]!;
    return w.obstacles.ahead(x, z, h, look, 0.35, 4, -2, slot, -1, -1, w.agents.level[slot]!) < look;
  }
}
