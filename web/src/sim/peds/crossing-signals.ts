// Pedestrian signals: a crossing (walkway type `crossing`) within CROSSING_CTRL_M of a junction
// controller (traffic/signals.ts) is signalled. People cross with the traffic running parallel to them:
// green while the phase of the crossing's own axis is green, red otherwise (they wait at the kerb for
// it, however long). The lights system draws a head at each end (sim/lights.ts).
import type { NetworkData } from '../data/network';
import { WALK } from '../data/peds';
import { GREEN, POWER_DARK, type Signals } from '../traffic/signals';

/** A crossing whose middle lies this close to a controller's centre is signalled (m). */
const CROSSING_CTRL_M = 30;

export class CrossingSignals {
  /** Per walkway edge: index into signals.ctrlList of its controller, or -1. */
  readonly ctrl: Int32Array;
  /** Per walkway edge: the phase group its axis runs with. */
  readonly group: Uint8Array;
  /** Signalled crossing edges. */
  readonly list: Int32Array;

  constructor(
    net: NetworkData,
    private readonly signals: Signals,
  ) {
    const E = net.edgeFrom.length;
    this.ctrl = new Int32Array(E).fill(-1);
    this.group = new Uint8Array(E);
    const list: number[] = [];
    const S = signals.ctrlList.length;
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
      this.ctrl[e] = q;
      this.group[e] = signals.axisGroup(signals.ctrlList[q]!, dx / len, dz / len);
      list.push(e);
    }
    this.list = Int32Array.from(list);
  }

  /** True while people may start across signalled crossing e (always for an unsignalled one). */
  walk(e: number): boolean {
    const q = this.ctrl[e]!;
    if (q < 0) return true;
    const c = this.signals.ctrlList[q]!;
    // a dark crossing (a power outage): people cross as at an unsignalled one
    if (this.signals.unpowered && this.signals.power[c] === POWER_DARK) return true;
    return this.signals.phase(c, this.group[e]!, this.signals.t) === GREEN;
  }

  /** Whether crossing e's lights are dark (an outage). */
  dark(e: number): boolean {
    const q = this.ctrl[e]!;
    return (
      q >= 0 && this.signals.unpowered > 0 && this.signals.power[this.signals.ctrlList[q]!] === POWER_DARK
    );
  }
}
