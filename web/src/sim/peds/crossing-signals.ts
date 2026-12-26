// Pedestrian signals: a crossing (walkway type `crossing`) that the ways through a signalled junction go over has a
// light in that junction's program (traffic/signal-program.ts): people walk while nothing goes straight over it, and
// no tram. The pieces of one crossing are walked in one go and have one light. The green ends early enough for the
// last one to start to be across before the cars go. The lights system draws a head at each end (sim/lights.ts).
import type { NetworkData } from '../data/network';
import { WALK } from '../data/peds';
import { POWER_DARK, type Signals } from '../traffic/signals';
import { AMBER_S } from '../traffic/signal-stages';
import { WALK_MPS } from '../traffic/signal-program';
import { zebraLines } from './zebra-lines';

/** A crossing whose middle lies this close to a controller's centre may have its light (m) ... */
const CTRL_M = 48;
/** ... and one that only tracks go over, this close (m). */
const TRACKS_M = 30;

export class CrossingSignals {
  /** Per walkway edge: index into signals.ctrlList of its controller, or -1: it has no light. */
  readonly ctrl: Int32Array;
  /** Per walkway edge: its light (signals.items), or -1. */
  readonly item: Int32Array;
  /** Per walkway edge: green it takes to walk over, less the time until the next ones go (s). */
  readonly clear: Float32Array;
  /** Signalled crossing edges. */
  list = new Int32Array(0);
  private readonly ctrlOf: Int32Array;
  private rev = -1;

  constructor(
    net: NetworkData,
    private readonly signals: Signals,
  ) {
    const E = net.edgeFrom.length;
    this.ctrl = new Int32Array(E).fill(-1);
    this.ctrlOf = new Int32Array(E).fill(-1);
    this.item = new Int32Array(E).fill(-1);
    this.clear = new Float32Array(E);
    const found: { c: number; lines: number[][]; walk: number; q: number; edges: number[] }[] = [];
    for (const z of zebraLines(net)) {
      const [a, b] = [z.pieces[0], z.pieces[z.pieces.length - 1]];
      if (!a || !b) continue;
      const lines = z.pieces.map((p) => [p.ax, p.az, p.bx, p.bz]);
      const q = this.controller(lines, (a.ax + b.bx) / 2, (a.az + b.bz) / 2);
      const edges = z.edges.filter((e) => net.edgeCls[e] === WALK.crossing);
      if (q >= 0) found.push({ c: signals.ctrlList[q]!, lines, walk: z.length, q, edges });
    }
    const items = signals.addWalks(found);
    found.forEach((f, k) => {
      for (const e of f.edges) {
        this.ctrlOf[e] = f.q;
        this.item[e] = items[k]!;
        this.clear[e] = Math.max(0, f.walk / WALK_MPS - AMBER_S - signals.stages.allRed[f.c]!);
      }
    });
    this.refresh();
  }

  /** The controller (index into ctrlList) of a crossing with this middle: the nearest whose cars go over it. */
  private controller(lines: number[][], x: number, z: number): number {
    const sig = this.signals;
    let [best, bestM, any, anyM] = [-1, CTRL_M, -1, TRACKS_M];
    for (let k = 0; k < sig.ctrlList.length; k++) {
      const m = Math.hypot(sig.ctrlX[k]! - x, sig.ctrlZ[k]! - z);
      if (m < anyM) [any, anyM] = [k, m];
      if (m < bestM && sig.goOver(sig.ctrlList[k]!, lines)) [best, bestM] = [k, m];
    }
    return best >= 0 ? best : any;
  }

  /** Which crossings have a light: those that something goes over (again when the programs changed). */
  refresh(): void {
    const sig = this.signals;
    if (this.rev === sig.rev) return;
    this.rev = sig.rev;
    const list: number[] = [];
    const lit = new Map<number, boolean>();
    for (let e = 0; e < this.item.length; e++) {
      const n = this.item[e]!;
      if (n < 0) continue;
      const i = sig.items[n]!;
      if (!lit.has(n)) lit.set(n, sig.goOver(i.c, i.lines!));
      this.ctrl[e] = lit.get(n) ? this.ctrlOf[e]! : -1;
      if (lit.get(n)) list.push(e);
    }
    this.list = Int32Array.from(list);
  }

  /** True while people may start across signalled crossing e (always for an unsignalled one). */
  walk(e: number): boolean {
    const q = this.ctrl[e]!;
    if (q < 0) return true;
    const sig = this.signals;
    // a dark crossing (a power outage): people cross as at an unsignalled one
    if (sig.unpowered && sig.power[sig.ctrlList[q]!] === POWER_DARK) return true;
    return sig.left(this.item[e]!, sig.t) > this.clear[e]!;
  }

  /** Whether crossing e's lights are dark (an outage). */
  dark(e: number): boolean {
    const q = this.ctrl[e]!;
    return (
      q >= 0 && this.signals.unpowered > 0 && this.signals.power[this.signals.ctrlList[q]!] === POWER_DARK
    );
  }
}
