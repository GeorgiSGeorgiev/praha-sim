// Walkways inside a closed band (a fire, a flood; sim/closures.ts, CLOSE_PED) are shut: their density
// is set to 0 while closed (spots.ts), so nobody is placed there, routes into them or picks a goal on
// them (chooseNext turns back at a dead end), and people already on them turn round and choose a new
// goal. Walkways under the flood (sim/flood-state.ts) are shut the same way. Run once per change of
// the closures or of the flood.
import { CLOSE_PED } from '../closures';
import { bandStretches } from '../closure-map';
import type { PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import type { SimWorld } from '../world';
import { POSE } from './archetypes';
import type { PedSpots } from './spots';
import type { Walkers } from './walkers';

export class ClosedWalks {
  private rev = 0;
  private floodRev = 0;
  /** Edges shut now, and their density before. */
  private readonly shut: number[] = [];
  private readonly was: number[] = [];
  private readonly mark: Uint8Array;
  private readonly pt = new Float64Array(3);
  /** Edges shut now (stats), and people who turned round. */
  closedEdges = 0;
  turned = 0;

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
    private readonly spots: PedSpots,
  ) {
    this.mark = new Uint8Array(d.net.edgeFrom.length);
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

  /** Remaps on a change of the closures; people on a newly shut walkway turn round. */
  sync(w: SimWorld, P: Walkers, newGoal: (i: number) => void): void {
    if (w.closures.rev === this.rev && w.flood.rev === this.floodRev) return;
    this.rev = w.closures.rev;
    this.floodRev = w.flood.rev;
    w.flood.mapWalks(this.d.net);
    for (let k = 0; k < this.shut.length; k++) {
      this.spots.dens[this.shut[k]!] = this.was[k]!;
      this.mark[this.shut[k]!] = 0;
    }
    this.shut.length = 0;
    this.was.length = 0;
    for (const c of w.closures.list) {
      if (c.modes & CLOSE_PED && c.line.length)
        bandStretches(this.d.net, this.L, c.line, c.hw, this.pt, this.add);
    }
    if (w.flood.q > 0 && w.flood.walkQ) {
      const E = Math.min(w.flood.walkQ.length, this.mark.length);
      for (let e = 0; e < E; e++) if (w.flood.walkClosed(e)) this.add(2 * e);
    }
    this.closedEdges = this.shut.length;
    if (!this.shut.length) return;
    const L = this.L;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const l = P.link[i]!;
      if (this.mark[l >> 1]) {
        // back the way they came (they are drawn following the path point: a turn, not a jump)
        P.link[i] = l ^ 1;
        P.s[i] = Math.max(0, L.length[l]! - P.s[i]!);
        P.sign[i] = -P.sign[i]!;
        P.next[i] = -1;
        P.timer[i] = 0;
        P.pose[i] = POSE.walk;
        this.turned++;
      } else if (P.next[i]! >= 0 && this.mark[P.next[i]! >> 1]) P.next[i] = -1;
      if (this.mark[P.goalEdge[i]!]) newGoal(i);
    }
  }
}
