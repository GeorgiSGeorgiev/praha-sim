// The flood on the roads (M6 Part 5; sim/flood-state.ts): when the discharge or the barriers change,
// every road edge under water is closed in both directions to cars (link closures: cars stop short,
// turn round and reroute, traffic/closed.ts), and those on bus and tram routes to transit too (a band
// along the edge: trams hold at their last stop and replacement buses run, transit/closed.ts). Runs
// only on a change; a whole-pilot remap is one pass over the edges.
import { CLOSE_BUS, CLOSE_TRAM, REASON } from '../closures';
import { EDGE_TRAM, type NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import type { Links } from './links';

/** Road classes (06 class_id) buses may run on: transit bands are added only on these or tram streets. */
const BUS_CLASS_MAX = 6;
const BAND_HW_M = 4;

export class FloodedRoads {
  private rev = -1;
  private readonly ids: number[] = [];
  /** Edges closed by the flood now. */
  edges = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
  ) {}

  sync(w: SimWorld, t: number): void {
    const f = w.flood;
    if (f.rev === this.rev) return;
    this.rev = f.rev;
    f.mapRoads(this.net);
    const C = w.closures;
    for (const id of this.ids) C.remove(id);
    this.ids.length = 0;
    this.edges = 0;
    if (f.q <= 0 || !f.roadQ) return;
    const net = this.net;
    const L = this.L;
    const E = net.edgeFrom.length;
    for (let e = 0; e < E && e < f.roadQ.length; e++) {
      if (!f.roadClosed(e)) continue;
      this.edges++;
      for (let d = 0; d < 2; d++) {
        const l = 2 * e + d;
        if (l < L.n && L.valid[l]) this.ids.push(C.addLink(REASON.flood, l, 0, L.length[l]!, t));
      }
      if (net.edgeFlags[e]! & EDGE_TRAM || net.edgeCls[e]! <= BUS_CLASS_MAX) {
        const line: number[] = [];
        for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]!; v++) line.push(net.vx[v]!, net.vz[v]!);
        this.ids.push(C.add(REASON.flood, CLOSE_TRAM | CLOSE_BUS, line, BAND_HW_M, t));
      }
    }
  }
}
