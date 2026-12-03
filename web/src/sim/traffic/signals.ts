// Fixed-time traffic signals (ARCHITECTURE §8: fixed-time signals). OSM tags the lights where they
// stand: in Prague mostly one node on each approach's stop line, a few metres before the junction,
// not the junction node itself. Every signal node belongs to a controller: the junction cluster of
// the nearest junction node within CONTROLLER_M (since 2026-12-03; before, each approach node ran its
// own cycle from its own offset, so crossing approaches of one junction could be green together and
// the junction reservations deadlocked). A controller splits its approaches into two phase groups by
// axis (the first approach's axis is A); the groups alternate on an 80 s cycle with amber and all-red,
// and each controller has its own offset (from its id), so there is no false green wave.
import { NODE_SIGNAL, type NetworkData } from '../data/network';
import type { Links } from './links';

export const CYCLE_S = 80;
const GREEN_S = 35;
const AMBER_S = 3;
/** Phase B starts after A's green, amber and 2 s all-red. */
const B_START = GREEN_S + AMBER_S + 2;
/** Trams stop this far before a controller's centre, and see it within this far to the side (m). */
const RAIL_STOP_BACK_M = 9;
const RAIL_ACROSS_M = 10;
/** At amber a tram closer than this to its stop line goes on (m). */
const RAIL_AMBER_GO_M = 12;
/** Controller lookup grid: GRID × GRID cells of CELL_M (wrapping, so any extent works). */
const GRID = 64;
const CELL_M = 80;
function bucket(c: number, r: number): number {
  return (((c % GRID) + GRID) % GRID) * GRID + (((r % GRID) + GRID) % GRID);
}
function cell(x: number, z: number): number {
  return bucket(Math.floor(x / CELL_M), Math.floor(z / CELL_M));
}
/** A signal node farther than this from its controller's centre is on one approach (m). */
const LEAVING_M = 4;
/** A signal node this close to a junction node is one of that junction's lights (m). */
const CONTROLLER_M = 35;

export const GREEN = 0;
export const AMBER = 1;
export const RED = 2;

/** What the signals need of the junctions (traffic/junctions.ts). */
export interface JunctionNodes {
  isJunction: Uint8Array;
  cluster: Int32Array;
}

export class Signals {
  /** Per link: phase group at its end node (0 A, 1 B), or 255 when the end node has no signal. */
  readonly group: Uint8Array;
  /** Per node: its controller (a node index, the junction cluster root), or -1 without a signal. */
  readonly ctrl: Int32Array;
  /** Per controller node: cycle offset (s), and its phase A axis (unit x, z). */
  private readonly offset: Float32Array;
  readonly axisX: Float32Array;
  readonly axisZ: Float32Array;
  /** Controllers: node ids and centres (the mean of their signal nodes), in a grid for lookups. */
  readonly ctrlList: Int32Array;
  readonly ctrlX: Float32Array;
  readonly ctrlZ: Float32Array;
  private readonly gridStart: Int32Array;
  private readonly gridList: Int32Array;
  /** Agent time (s) of the traffic system, which drives the cycles (set each traffic tick). */
  t = 0;

  constructor(net: NetworkData, links: Links, junc?: JunctionNodes) {
    const N = net.nodeX.length;
    this.group = new Uint8Array(links.n).fill(255);
    this.ctrl = new Int32Array(N).fill(-1);
    this.offset = new Float32Array(N);
    this.axisX = new Float32Array(N);
    this.axisZ = new Float32Array(N);
    const juncs: number[] = [];
    if (junc) for (let n = 0; n < N; n++) if (junc.isJunction[n]) juncs.push(n);
    for (let node = 0; node < N; node++) {
      if (!(net.nodeFlags[node]! & NODE_SIGNAL)) continue;
      let c = node;
      if (junc) {
        let best = CONTROLLER_M * CONTROLLER_M;
        for (const j of juncs) {
          const dx = net.nodeX[j]! - net.nodeX[node]!;
          const dz = net.nodeZ[j]! - net.nodeZ[node]!;
          const d = dx * dx + dz * dz;
          if (d < best) {
            best = d;
            c = junc.cluster[j]!;
          }
        }
      }
      this.ctrl[node] = c;
      this.offset[c] = (Math.imul(net.nodeId[c]!, 2654435761) >>> 0) % CYCLE_S;
    }
    // controller centres: the mean of their signal nodes
    const sx = new Float64Array(N);
    const sz = new Float64Array(N);
    const cnt = new Int32Array(N);
    for (let node = 0; node < N; node++) {
      const c = this.ctrl[node]!;
      if (c < 0) continue;
      sx[c] = sx[c]! + net.nodeX[node]!;
      sz[c] = sz[c]! + net.nodeZ[node]!;
      cnt[c] = cnt[c]! + 1;
    }
    const list: number[] = [];
    for (let c = 0; c < N; c++) if (cnt[c]) list.push(c);
    this.ctrlList = Int32Array.from(list);
    this.ctrlX = Float32Array.from(list, (c) => sx[c]! / cnt[c]!);
    this.ctrlZ = Float32Array.from(list, (c) => sz[c]! / cnt[c]!);
    for (let node = 0; node < N; node++) {
      const c = this.ctrl[node]!;
      if (c < 0) continue;
      for (let k = links.inStart[node]!; k < links.inStart[node + 1]!; k++) {
        const l = links.inList[k]!;
        const [dx, dz] = approach(net, l);
        // a light on an approach applies to traffic towards the junction, not to traffic leaving it
        // (OSM tags one node for both ways): cars that crossed on green stopped at the exit and
        // blocked the junction
        const tx = sx[c]! / cnt[c]! - net.nodeX[node]!;
        const tz = sz[c]! / cnt[c]! - net.nodeZ[node]!;
        const away = Math.hypot(tx, tz);
        if (away > LEAVING_M && dx * tx + dz * tz < -0.3 * away) continue;
        if (this.axisX[c] === 0 && this.axisZ[c] === 0) {
          this.axisX[c] = dx;
          this.axisZ[c] = dz;
        }
        this.group[l] = this.axisGroup(c, dx, dz);
      }
    }
    this.gridStart = new Int32Array(GRID * GRID + 1);
    for (let k = 0; k < list.length; k++) this.gridStart[cell(this.ctrlX[k]!, this.ctrlZ[k]!) + 1]!++;
    for (let g = 0; g < GRID * GRID; g++) this.gridStart[g + 1]! += this.gridStart[g]!;
    const fill = this.gridStart.slice(0, GRID * GRID);
    this.gridList = new Int32Array(list.length);
    for (let k = 0; k < list.length; k++) this.gridList[fill[cell(this.ctrlX[k]!, this.ctrlZ[k]!)]!++] = k;
  }

  /**
   * For a tram or train front at (x, z) heading (dx, dz) (unit): the distance to the stop line of the
   * nearest signalled junction ahead within `range` m whose phase for that axis is not green now, or
   * Infinity. A vehicle already past the stop line (in the junction) goes on. Prague's tram signals
   * run with the parallel road phase (a simplification of their own priority phases).
   */
  redAhead(x: number, z: number, dx: number, dz: number, range: number): number {
    let best = Infinity;
    const c0 = Math.floor((x - range) / CELL_M);
    const c1 = Math.floor((x + range) / CELL_M);
    const r0 = Math.floor((z - range) / CELL_M);
    const r1 = Math.floor((z + range) / CELL_M);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const g = bucket(c, r);
        for (let k = this.gridStart[g]!; k < this.gridStart[g + 1]!; k++) {
          const q = this.gridList[k]!;
          const ox = this.ctrlX[q]! - x;
          const oz = this.ctrlZ[q]! - z;
          const along = ox * dx + oz * dz;
          const stop = along - RAIL_STOP_BACK_M;
          if (stop < 0 || along > range + RAIL_STOP_BACK_M || Math.abs(ox * dz - oz * dx) > RAIL_ACROSS_M)
            continue;
          const id = this.ctrlList[q]!;
          const st = this.phase(id, this.axisGroup(id, dx, dz), this.t);
          if (st === GREEN || (st === AMBER && stop < RAIL_AMBER_GO_M)) continue;
          if (stop < best) best = stop;
        }
      }
    return best;
  }

  /** Phase group (0 A, 1 B) of a movement along (dx, dz) at controller c. */
  axisGroup(c: number, dx: number, dz: number): number {
    return Math.abs(dx * this.axisX[c]! + dz * this.axisZ[c]!) >= Math.SQRT1_2 ? 0 : 1;
  }

  /** GREEN, AMBER or RED of phase group g at controller c at agent time t (s). */
  phase(c: number, g: number, t: number): number {
    const cyc = (t + this.offset[c]!) % CYCLE_S;
    const start = g === 0 ? 0 : B_START;
    const local = (cyc - start + CYCLE_S) % CYCLE_S;
    return local < GREEN_S ? GREEN : local < GREEN_S + AMBER_S ? AMBER : RED;
  }

  /** GREEN, AMBER or RED for a vehicle on link l reaching its end node at agent time t (s). */
  state(links: Links, l: number, t: number): number {
    const g = this.group[l]!;
    if (g === 255) return GREEN;
    return this.phase(this.ctrl[links.to[l]!]!, g, t);
  }
}

/** Unit direction of a link's last segment (towards its end node). */
function approach(net: NetworkData, l: number): [number, number] {
  const e = l >> 1;
  const a = net.vertStart[e]!;
  const b = net.vertStart[e + 1]! - 1;
  const [p, q] = l & 1 ? [a + 1, a] : [b - 1, b];
  const dx = net.vx[q]! - net.vx[p]!;
  const dz = net.vz[q]! - net.vz[p]!;
  const len = Math.hypot(dx, dz) || 1;
  return [dx / len, dz / len];
}
