// Which lights run together as one controller (split out of traffic/signals.ts): a pedestrian crossing's
// light stays its own, and the lights of one junction, however many nodes it has, are one.
import { NODE_SIGNAL, type NetworkData } from '../data/network';
import type { Links } from './links';
import type { JunctionNodes } from './signals';

/** Controllers whose centres are this close are one junction's (m), and junctions joined by a link this short. */
const MERGE_M = 30;

/**
 * The only light near a junction, on a two-way street, is a pedestrian crossing's: it stops both ways
 * and stays a controller of its own (joined to the junction, it would light all its arms).
 */
export function loneCrossings(
  net: NetworkData,
  links: Links,
  junc: JunctionNodes,
  ctrl: Int32Array,
  matched: Int32Array,
): void {
  const N = ctrl.length;
  const cnt = new Int32Array(N);
  for (let n = 0; n < N; n++) if (matched[n]! >= 0) cnt[matched[n]!] = cnt[matched[n]!]! + 1;
  for (let n = 0; n < N; n++) {
    if (matched[n]! < 0 || cnt[matched[n]!]! > 1 || junc.isJunction[n]) continue;
    if (!(net.nodeFlags[n]! & NODE_SIGNAL) || links.inStart[n + 1]! - links.inStart[n]! < 2) continue;
    ctrl[n] = n;
    matched[n] = -1;
  }
}

/**
 * One junction, one controller: controllers whose centres (the mean of their signal nodes) lie within
 * MERGE_M of each other are joined (union by the lower node). A junction whose lights were nearest to
 * different junction nodes ran two cycles with their own offsets, so its crossing approaches were
 * sometimes green together (user 2026-12-09: "green for all sides").
 */
export function mergeControllers(
  net: NetworkData,
  links: Links,
  ctrl: Int32Array,
  matched: Int32Array,
  junc?: JunctionNodes,
): void {
  const N = ctrl.length;
  const sx = new Float64Array(N);
  const sz = new Float64Array(N);
  const cnt = new Int32Array(N);
  for (let n = 0; n < N; n++) {
    const c = ctrl[n]!;
    if (c < 0) continue;
    sx[c] = sx[c]! + net.nodeX[n]!;
    sz[c] = sz[c]! + net.nodeZ[n]!;
    cnt[c] = cnt[c]! + 1;
  }
  const list: number[] = [];
  for (let c = 0; c < N; c++) if (cnt[c]) list.push(c);
  const parent = list.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const m2 = MERGE_M * MERGE_M;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      const dx = sx[a]! / cnt[a]! - sx[b]! / cnt[b]!;
      const dz = sz[a]! / cnt[a]! - sz[b]! / cnt[b]!;
      if (dx * dx + dz * dz > m2) continue;
      const ra = root(i);
      const rb = root(j);
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    }
  }
  // two signalled junctions with no more than a short link between them are one crossing (a bridgehead
  // and its embankment: cars met a second light 20 m after the first)
  if (junc) {
    const at = new Map<number, number>();
    for (let n = 0; n < N; n++) if (matched[n]! >= 0) at.set(matched[n]!, list.indexOf(ctrl[n]!));
    for (let l = 0; l < links.n; l++) {
      const a = links.from[l]!;
      const b = links.to[l]!;
      if (!links.valid[l] || links.length[l]! > MERGE_M || !junc.isJunction[a] || !junc.isJunction[b])
        continue;
      const i = at.get(junc.cluster[a]!);
      const j = at.get(junc.cluster[b]!);
      if (i === undefined || j === undefined) continue;
      const ra = root(i);
      const rb = root(j);
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    }
  }
  const to = new Int32Array(N).fill(-1);
  for (let i = 0; i < list.length; i++) to[list[i]!] = list[root(i)]!;
  for (let n = 0; n < N; n++) if (ctrl[n]! >= 0) ctrl[n] = to[ctrl[n]!]!;
}
