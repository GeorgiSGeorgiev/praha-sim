// How much longer than at the limit the rush hour takes on the streets around each house (macro flows):
// vehicle time over free-flow time within REACH_M, for the jam part of its happiness (M8 part 6).
import type { NetworkData } from '../data/network';
import type { MacroFlows } from '../traffic/demand';

const REACH_M = 400;
const RUSH = [7, 8, 16, 17];
const MAX = 4;

export function rushDelay(
  net: NetworkData,
  macro: MacroFlows,
  x: ArrayLike<number>,
  z: ArrayLike<number>,
): Float32Array {
  const E = net.edgeFrom.length;
  const cells = new Map<number, [number, number]>();
  const key = (i: number, j: number): number => (i + 4096) * 8192 + j + 4096;
  for (let e = 0; e < E; e++) {
    const free = net.length[e]! / Math.max(1, net.speed[e]!);
    let [real, ideal] = [0, 0];
    for (const h of RUSH)
      for (const l of [2 * e, 2 * e + 1]) {
        const q = macro.flow[h * macro.n + l]!;
        const v = macro.speed[h * macro.n + l]! / 3.6;
        if (!q || !v) continue;
        ideal += q * free;
        real += q * Math.min(MAX * free, Math.max(free, net.length[e]! / v));
      }
    if (!ideal) continue;
    const m = (net.vertStart[e]! + net.vertStart[e + 1]!) >> 1;
    const k = key(Math.floor(net.vx[m]! / REACH_M), Math.floor(net.vz[m]! / REACH_M));
    const c = cells.get(k);
    if (c) {
      c[0] += real;
      c[1] += ideal;
    } else cells.set(k, [real, ideal]);
  }
  const out = new Float32Array(x.length);
  for (let h = 0; h < out.length; h++) {
    const [ci, cj] = [Math.floor(x[h]! / REACH_M), Math.floor(z[h]! / REACH_M)];
    let [real, ideal] = [0, 0];
    for (let i = ci - 1; i <= ci + 1; i++)
      for (let j = cj - 1; j <= cj + 1; j++) {
        const c = cells.get(key(i, j));
        if (!c) continue;
        const w = i === ci && j === cj ? 1 : 0.35; // the block's own streets count most
        real += w * c[0];
        ideal += w * c[1];
      }
    out[h] = ideal > 0 ? real / ideal : 1;
  }
  return out;
}
