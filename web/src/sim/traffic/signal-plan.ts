// How a signal controller (traffic/signals.ts) splits a junction: which approaches it governs and
// the phase axes they run on.
// - Arms with no traffic_signals node of their own get the junction's light (user 2026-12-10: "not
//   traffic lights on all roads coming into the intersection"). OSM often tags only some nodes of a
//   junction cluster (a dual carriageway's far node, stop lines on two of four arms), and an arm
//   without one drove in on its own priority rules through the others' green.
// - Phase axes are the approaches' dominant directions: 2-means on doubled angles (a road's two ways
//   count as one direction), and three groups where an approach lies more than SPLIT3_DEG off both
//   axes (a skewed star junction: with two phases, arms 45° apart were green together).
import type { NetworkData } from '../data/network';
import type { JunctionNodes } from './signals';
import type { Links } from './links';

/** A signal node this far back along an approach is its stop line (m). */
const UPSTREAM_M = 60;
/** A link this short between two nodes of one controller lies inside its junction (m). */
const INNER_M = 31;
/** Class 9 service ways (driveways, car parks) keep giving way at a signalled junction. */
const SERVICE_CLS = 9;
/** An approach farther than this off its phase axis gets a third phase (°). */
const SPLIT3_DEG = 28;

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

/**
 * Phase axes per controller: axes[6c .. 6c+5] = A, B, C (unit x, z) and groups[c] = 2 or 3. A
 * controller whose approaches all run one way gets B = A turned 90°.
 */
export function phaseAxes(
  net: NetworkData,
  links: Links,
  ctrl: Int32Array,
  apprL: readonly number[],
): { axes: Float32Array; groups: Uint8Array } {
  const N = ctrl.length;
  const axes = new Float32Array(6 * N);
  const groups = new Uint8Array(N).fill(2);
  const byCtrl = new Map<number, number[]>();
  for (const l of apprL) {
    const c = ctrl[links.to[l]!]!;
    const [dx, dz] = approach(net, l);
    const a = byCtrl.get(c) ?? [];
    a.push(dx * dx - dz * dz, 2 * dx * dz); // doubled angle
    byCtrl.set(c, a);
  }
  const cos3 = Math.cos((2 * SPLIT3_DEG * Math.PI) / 180);
  for (const [c, v] of byCtrl) {
    const n = v.length / 2;
    // seeds: the first approach, then the one farthest from it
    let far = 0;
    for (let i = 1; i < n; i++)
      if (v[2 * i]! * v[0]! + v[2 * i + 1]! * v[1]! < v[2 * far]! * v[0]! + v[2 * far + 1]! * v[1]!) far = i;
    let cen = kmeans(v, [v[0]!, v[1]!, v[2 * far]!, v[2 * far + 1]!]);
    // an approach far off its axis: a third group seeded there
    let worst = -1;
    let worstDot = cos3;
    for (let i = 0; i < n; i++) {
      const d = Math.max(dotC(v, i, cen, 0), dotC(v, i, cen, 1));
      if (d < worstDot) {
        worstDot = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      const c3 = kmeans(v, [cen[0]!, cen[1]!, cen[2]!, cen[3]!, v[2 * worst]!, v[2 * worst + 1]!]);
      if (c3.length === 6) {
        cen = c3;
        groups[c] = 3;
      }
    }
    const ta = Math.atan2(cen[1]!, cen[0]!) / 2;
    let tb = cen.length >= 4 ? Math.atan2(cen[3]!, cen[2]!) / 2 : ta + Math.PI / 2;
    // B within 30° of A: all approaches run one way; B is A turned 90°
    if (groups[c] === 2 && Math.abs(Math.cos(tb - ta)) > Math.cos(Math.PI / 6)) tb = ta + Math.PI / 2;
    const tc = groups[c] === 3 ? Math.atan2(cen[5]!, cen[4]!) / 2 : tb;
    axes.set([Math.cos(ta), Math.sin(ta), Math.cos(tb), Math.sin(tb), Math.cos(tc), Math.sin(tc)], 6 * c);
  }
  return { axes, groups };
}

/** Normalised dot of doubled-angle sample i with centre k. */
function dotC(v: readonly number[], i: number, cen: readonly number[], k: number): number {
  const cx = cen[2 * k] ?? 0;
  const cz = cen[2 * k + 1] ?? 0;
  const len = Math.hypot(cx, cz);
  return len > 0 ? (v[2 * i]! * cx + v[2 * i + 1]! * cz) / len : -1;
}

/**
 * k-means (k = seeds / 2) on doubled-angle unit vectors, 4 rounds. Returns the centres (unnormalised
 * sums), dropping any group left empty.
 */
function kmeans(v: readonly number[], seeds: number[]): number[] {
  const k = seeds.length / 2;
  let cen = seeds.slice();
  for (let it = 0; it < 4; it++) {
    const sum = new Array<number>(2 * k).fill(0);
    for (let i = 0; i < v.length / 2; i++) {
      let best = 0;
      for (let g = 1; g < k; g++) if (dotC(v, i, cen, g) > dotC(v, i, cen, best)) best = g;
      sum[2 * best] = sum[2 * best]! + v[2 * i]!;
      sum[2 * best + 1] = sum[2 * best + 1]! + v[2 * i + 1]!;
    }
    const next: number[] = [];
    for (let g = 0; g < k; g++) if (sum[2 * g] || sum[2 * g + 1]) next.push(sum[2 * g]!, sum[2 * g + 1]!);
    if (next.length < 2 * k) return next.length >= 2 ? next : seeds;
    cen = next;
  }
  return cen;
}
