// Maps a closure's band (a line with a half-width, sim/closures.ts) onto the links of a graph: the
// car network (traffic/closed.ts) and the walkway network (peds/closed.ts) share it. Run once per
// change of the closures, never per tick: links near the band's box are sampled every SAMPLE_M.
import { distToLine2, LEVEL } from './closures';
import { EDGE_BRIDGE, EDGE_TUNNEL, type NetworkData } from './data/network';
import { linkPoint, type Links } from './traffic/links';

/** Links are sampled every this many metres to find a closed band's stretch. */
export const SAMPLE_M = 2;

/** The geometry part of a network that the band scan reads. */
type EdgeGeometry = Pick<NetworkData, 'edgeFrom' | 'edgeFlags' | 'vertStart' | 'vx' | 'vz'>;

/**
 * Calls `out(l, s0, s1)` for every valid link whose centreline runs within `hw` of `line`, with the
 * stretch [s0, s1] (m along l) that does. `pt` is scratch (3 numbers). `level`: only links on that level.
 */
export function bandStretches(
  net: EdgeGeometry,
  L: Links,
  line: readonly number[],
  hw: number,
  pt: Float64Array,
  out: (l: number, s0: number, s1: number) => void,
  level: number = LEVEL.any,
): void {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let k = 0; k < line.length; k += 2) {
    x0 = Math.min(x0, line[k]! - hw);
    x1 = Math.max(x1, line[k]! + hw);
    z0 = Math.min(z0, line[k + 1]! - hw);
    z1 = Math.max(z1, line[k + 1]! + hw);
  }
  const hw2 = hw * hw;
  for (let e = 0; e < net.edgeFrom.length; e++) {
    if (level !== LEVEL.any && levelOf(net.edgeFlags[e]!) !== level) continue;
    // an edge with no vertex near the box (or a vertex beyond it on each side: a long straight edge)
    let near = false;
    let ex0 = Infinity;
    let ex1 = -Infinity;
    let ez0 = Infinity;
    let ez1 = -Infinity;
    for (let k = net.vertStart[e]!; k < net.vertStart[e + 1]! && !near; k++) {
      const x = net.vx[k]!;
      const z = net.vz[k]!;
      near = x >= x0 - 60 && x <= x1 + 60 && z >= z0 - 60 && z <= z1 + 60;
      ex0 = Math.min(ex0, x);
      ex1 = Math.max(ex1, x);
      ez0 = Math.min(ez0, z);
      ez1 = Math.max(ez1, z);
    }
    if (!near && (ex1 < x0 || ex0 > x1 || ez1 < z0 || ez0 > z1)) continue;
    for (let d = 0; d < 2; d++) {
      const l = 2 * e + d;
      if (l >= L.n || !L.valid[l]) continue;
      const len = L.length[l]!;
      let s0 = Infinity;
      let s1 = -Infinity;
      for (let s = 0; s <= len + SAMPLE_M - 1e-6; s += SAMPLE_M) {
        const sc = Math.min(s, len);
        linkPoint(net as NetworkData, L, l, sc, 0, 0, pt);
        if (distToLine2(line, pt[0]!, pt[2]!) <= hw2) {
          s0 = Math.min(s0, sc);
          s1 = Math.max(s1, sc);
        }
      }
      if (s0 !== Infinity) out(l, Math.max(0, s0 - SAMPLE_M), Math.min(len, s1 + SAMPLE_M));
    }
  }
}

function levelOf(flags: number): number {
  return flags & EDGE_TUNNEL ? LEVEL.tunnel : flags & EDGE_BRIDGE ? LEVEL.bridge : LEVEL.ground;
}
