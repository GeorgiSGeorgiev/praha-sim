// Which approaches a signal controller (traffic/signals.ts) governs. Arms with no traffic_signals node of their own
// get the junction's light (user 2026-12-10: "not traffic lights on all roads coming into the intersection"). OSM
// often tags only some nodes of a junction cluster (a dual carriageway's far node, stop lines on two of four arms),
// and an arm without one drove in on its own priority rules through the others' green.
import type { NetworkData } from '../data/network';
import type { JunctionNodes } from './signals';
import type { Links } from './links';

/** A signal node this far back along an approach is its stop line (m). */
const UPSTREAM_M = 60;
/** A link this short between two nodes of one controller lies inside its junction (m). */
const INNER_M = 31;
/** Class 9 service ways (driveways, car parks) keep giving way at a signalled junction. */
const SERVICE_CLS = 9;

/** Unit direction of link l as it reaches its end node (its last 10 m or so). */
export function approach(net: NetworkData, l: number): [number, number] {
  const e = l >> 1;
  const v0 = net.vertStart[e]!;
  const v1 = net.vertStart[e + 1]! - 1;
  const [a, b] = l & 1 ? [v0 + 1, v0] : [v1 - 1, v1];
  const dx = net.vx[b]! - net.vx[a]!;
  const dz = net.vz[b]! - net.vz[a]!;
  const len = Math.hypot(dx, dz) || 1;
  return [dx / len, dz / len];
}

/**
 * Approaches into a signalled junction cluster that no signal node covers; their end nodes join the
 * controller (ctrl is updated) and they are appended to apprL. Returns the links added. An arm counts
 * as covered when a signal node of the same controller lies up to UPSTREAM_M back along it.
 */
export function addUnmarked(
  links: Links,
  junc: JunctionNodes,
  ctrl: Int32Array,
  matched: Int32Array,
  apprL: number[],
): Int32Array {
  const N = ctrl.length;
  const cOf = new Int32Array(N).fill(-1);
  for (let n = 0; n < N; n++) if (ctrl[n]! >= 0 && matched[n]! >= 0) cOf[matched[n]!] = ctrl[n]!;
  const extra: number[] = [];
  for (let l = 0; l < links.n; l++) {
    if (!links.valid[l] || links.cls[l]! >= SERVICE_CLS) continue;
    const j = links.to[l]!;
    if (!junc.isJunction[j] || ctrl[j]! >= 0) continue;
    const c = cOf[junc.cluster[j]!]!;
    if (c < 0) continue;
    const f = links.from[l]!;
    if (junc.isJunction[f] && cOf[junc.cluster[f]!] === c && links.length[l]! < INNER_M) continue; // inside the junction
    if (signalUpstream(links, ctrl, l, c)) continue;
    extra.push(l);
  }
  for (const l of extra) {
    ctrl[links.to[l]!] = cOf[junc.cluster[links.to[l]!]!]!;
    apprL.push(l);
  }
  return Int32Array.from(extra);
}

/** True if a signal node of controller c lies up to UPSTREAM_M back from the start of link l. */
function signalUpstream(links: Links, ctrl: Int32Array, l: number, c: number): boolean {
  let cur = l;
  let back = 0;
  for (let hop = 0; hop < 8 && back <= UPSTREAM_M; hop++) {
    const f = links.from[cur]!;
    if (ctrl[f] === c) return true;
    let next = -1;
    for (let k = links.inStart[f]!; k < links.inStart[f + 1]!; k++) {
      const q = links.inList[k]!;
      if (q === (cur ^ 1) || !links.valid[q]) continue;
      if (next >= 0) return false; // a fork: another road joins here
      next = q;
    }
    if (next < 0) return false;
    back += links.length[next]!;
    cur = next;
  }
  return false;
}
