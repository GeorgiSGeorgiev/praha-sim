// Pedestrian signals: a crossing (walkway type `crossing`) within CROSSING_CTRL_M of a junction
// controller (traffic/signals.ts) is signalled. People walk while the roads (or tracks) under the
// crossing have red: its lights are those of the main stages of every other axis, found from the car
// links the crossing really goes over. (It used to be the stage of the axis the crossing itself runs
// along, which at a slanted crossing or a skewed junction was sometimes the crossed road's own green,
// user 2026-12-22.) The green ends early enough for the last one to start to be across before the cars
// go. The lights system draws a head at each end (sim/lights.ts).
import type { NetworkData } from '../data/network';
import { WALK } from '../data/peds';
import { crossedLinks } from '../traffic/cross-links';
import { POWER_DARK, type Signals } from '../traffic/signals';
import { ALL_RED_S, AMBER_S } from '../traffic/signal-stages';

/** A crossing whose middle lies this close to a controller's centre is signalled (m). */
const CROSSING_CTRL_M = 30;
/** Walking speed the clearance time is laid for (m/s), and the shortest green (s). */
const CLEAR_MPS = 1.25;
const WALK_MIN_S = 8;

export class CrossingSignals {
  /** Per walkway edge: index into signals.ctrlList of its controller, or -1. */
  readonly ctrl: Int32Array;
  /** Per walkway edge: the axes (bits) in whose main stage people walk. */
  readonly axes: Uint8Array;
  /** Per walkway edge: seconds before the end of that stage at which its green ends. */
  readonly clear: Float32Array;
  /** Signalled crossing edges. */
  readonly list: Int32Array;

  constructor(
    net: NetworkData,
    private readonly signals: Signals,
  ) {
    const E = net.edgeFrom.length;
    this.ctrl = new Int32Array(E).fill(-1);
    this.axes = new Uint8Array(E);
    this.clear = new Float32Array(E);
    const list: number[] = [];
    const S = signals.ctrlList.length;
    /** Metres of crossing at each node: two halves joined on the road are walked in one go. */
    const at = new Float32Array(net.nodeX.length);
    for (let e = 0; e < E; e++)
      if (net.edgeCls[e] === WALK.crossing) {
        at[net.edgeFrom[e]!]! += net.length[e]!;
        at[net.edgeTo[e]!]! += net.length[e]!;
      }
    for (let e = 0; e < E; e++) {
      if (net.edgeCls[e] !== WALK.crossing) continue;
      const v0 = net.vertStart[e]!;
      const v1 = net.vertStart[e + 1]! - 1;
      const mx = (net.vx[v0]! + net.vx[v1]!) / 2;
      const mz = (net.vz[v0]! + net.vz[v1]!) / 2;
      let best = CROSSING_CTRL_M * CROSSING_CTRL_M;
      let q = -1;
      for (let k = 0; k < S; k++) {
        const dx = signals.ctrlX[k]! - mx;
        const dz = signals.ctrlZ[k]! - mz;
        const d = dx * dx + dz * dz;
        if (d < best) {
          best = d;
          q = k;
        }
      }
      if (q < 0) continue;
      const dx = net.vx[v1]! - net.vx[v0]!;
      const dz = net.vz[v1]! - net.vz[v0]!;
      const len = Math.hypot(dx, dz) || 1;
      const c = signals.ctrlList[q]!;
      const all = (1 << signals.groups[c]!) - 1;
      let held = 0;
      const L = signals.links;
      crossedLinks(signals.net, L, net.vx[v0]!, net.vz[v0]!, net.vx[v1]!, net.vz[v1]!, (l, s) => {
        // the crossed road's axis is its direction where it is crossed
        signals.dirAt(l, s, dir);
        held |= 1 << signals.axisGroup(c, dir[0]!, dir[1]!);
      });
      // (no road under it: tracks on their own bed, which run across it)
      if (!held) held = 1 << signals.axisGroup(c, -dz / len, dx / len);
      if (held === all) held = all & ~(1 << signals.axisGroup(c, dx / len, dz / len));
      this.ctrl[e] = q;
      this.axes[e] = all & ~held;
      const own = net.length[e]!;
      const joined = Math.max(at[net.edgeFrom[e]!]!, at[net.edgeTo[e]!]!, own);
      this.clear[e] = Math.max(0, Math.min(joined, 2 * own) / CLEAR_MPS - AMBER_S - ALL_RED_S);
      list.push(e);
    }
    this.list = Int32Array.from(list);
  }

  /** True while people may start across signalled crossing e (always for an unsignalled one). */
  walk(e: number): boolean {
    const q = this.ctrl[e]!;
    if (q < 0) return true;
    const sig = this.signals;
    const c = sig.ctrlList[q]!;
    // a dark crossing (a power outage): people cross as at an unsignalled one
    if (sig.unpowered && sig.power[c] === POWER_DARK) return true;
    const cyc = sig.cycleAt(c, sig.t);
    const axes = this.axes[e]!;
    for (let g = 0; g < 3; g++) {
      if (!((axes >> g) & 1)) continue;
      const into = sig.stages.into(c, g, cyc);
      if (into >= 0 && into < Math.max(WALK_MIN_S, sig.stages.mainLen(c, g) - this.clear[e]!)) return true;
    }
    return false;
  }

  /** Whether crossing e's lights are dark (an outage). */
  dark(e: number): boolean {
    const q = this.ctrl[e]!;
    return (
      q >= 0 && this.signals.unpowered > 0 && this.signals.power[this.signals.ctrlList[q]!] === POWER_DARK
    );
  }
}

const dir = new Float64Array(2);
