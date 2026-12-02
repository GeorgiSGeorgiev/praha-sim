// Fixed-time traffic signals (ARCHITECTURE §8: fixed-time signals). Each signal node splits its
// incoming links into two phase groups by approach axis; the groups alternate on an 80 s cycle with
// amber and all-red. Each node gets its own offset (from its id), so there is no false green wave.
import { NODE_SIGNAL, type NetworkData } from '../data/network';
import type { Links } from './links';

export const CYCLE_S = 80;
const GREEN_S = 35;
const AMBER_S = 3;
/** Phase B starts after A's green, amber and 2 s all-red. */
const B_START = GREEN_S + AMBER_S + 2;

export const GREEN = 0;
export const AMBER = 1;
export const RED = 2;

export class Signals {
  /** Per link: phase group at its end node (0 A, 1 B), or 255 when the end node has no signal. */
  readonly group: Uint8Array;
  /** Per node: cycle offset (s). */
  private readonly offset: Float32Array;

  constructor(net: NetworkData, links: Links) {
    this.group = new Uint8Array(links.n).fill(255);
    this.offset = new Float32Array(net.nodeX.length);
    for (let node = 0; node < net.nodeX.length; node++) {
      if (!(net.nodeFlags[node]! & NODE_SIGNAL)) continue;
      this.offset[node] = (Math.imul(net.nodeId[node]!, 2654435761) >>> 0) % CYCLE_S;
      let ax = 0;
      let az = 0;
      for (let k = links.inStart[node]!; k < links.inStart[node + 1]!; k++) {
        const l = links.inList[k]!;
        const [dx, dz] = approach(net, l);
        if (ax === 0 && az === 0) {
          ax = dx;
          az = dz;
        }
        // same axis (either way along it) as the first approach → group A
        this.group[l] = Math.abs(dx * ax + dz * az) >= Math.SQRT1_2 ? 0 : 1;
      }
    }
  }

  /** GREEN, AMBER or RED for a vehicle on link l reaching its end node at agent time t (s). */
  state(links: Links, l: number, t: number): number {
    const g = this.group[l]!;
    if (g === 255) return GREEN;
    const c = (t + this.offset[links.to[l]!]!) % CYCLE_S;
    const start = g === 0 ? 0 : B_START;
    const local = (c - start + CYCLE_S) % CYCLE_S;
    return local < GREEN_S ? GREEN : local < GREEN_S + AMBER_S ? AMBER : RED;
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
