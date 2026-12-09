// Priority at unsignalled junctions (split out of traffic/index.ts): a minor road gives way to the
// bigger road's traffic, and between roads of the same rank priority is to the right (Czech road
// rules, § 22). `eta` per link: seconds until its lane leader reaches the end node.
import type { NetworkData } from '../data/network';
import { linkDir } from './junctions';
import type { Links } from './links';

const dirA = new Float64Array(2);
const dirB = new Float64Array(2);

/** A bigger road's vehicle reaches the node at the end of l within `gap` seconds. */
export function mustYield(
  L: Links,
  eta: Float32Array,
  nodeTopCls: Uint8Array,
  l: number,
  gap: number,
): boolean {
  const node = L.to[l]!;
  const top = nodeTopCls[l]!;
  for (let k = L.inStart[node]!; k < L.inStart[node + 1]!; k++) {
    const m = L.inList[k]!;
    if (m !== l && L.cls[m] === top && eta[m]! < gap) return true;
  }
  return false;
}

/**
 * An approach of the same rank coming from the right (it travels to this one's left) reaches the
 * node within `gap` seconds: give way (right-hand rule at an unsigned junction of equal roads). Four
 * cars from four sides all wait until one has waited MAX_WAIT_S and goes (it is not then yielding).
 */
export function yieldRight(net: NetworkData, L: Links, eta: Float32Array, l: number, gap: number): boolean {
  const node = L.to[l]!;
  const cls = L.cls[l]!;
  linkDir(net, l, true, dirA);
  // right normal of the travel direction (links.ts segNormal)
  const rx = -dirA[1]!;
  const rz = dirA[0]!;
  for (let k = L.inStart[node]!; k < L.inStart[node + 1]!; k++) {
    const m = L.inList[k]!;
    if (m === l || (m ^ 1) === l || L.cls[m] !== cls || !(eta[m]! < gap)) continue;
    linkDir(net, m, true, dirB);
    // m travels to our left (it comes from our right) and is not the oncoming way
    if (dirB[0]! * rx + dirB[1]! * rz < -0.5) return true;
  }
  return false;
}
