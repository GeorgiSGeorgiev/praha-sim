// How far before a junction a car waits so that a lorry can turn past it (M9 round 1, traffic step 4). Stop lines were
// laid by the width of the crossing street alone: a waiting car's front then stood in the way of every lorry turning
// into the street beside it, and the lorry stood in the junction with everybody waiting for it. The room is read off
// the ways of the others, as drawn, with what a long body cuts off the corner (moves.ts). Worked out per approach when
// somebody first comes there; the line painted on the road stays where it is.
import type { NetworkData } from '../data/network';
import type { Junctions } from './junctions';
import { LANE_W, linkPoint, type Links } from './links';
import type { Move, Moves } from './moves';
import type { TurnPath } from './path';

/** A waiting car keeps this much from its line by itself (m, IDM.s0). */
const KEEPS_M = 2;
/** The furthest a car stands back for a lorry (m, front to node), and at most this share of its street. */
const MOST_M = 14;
const SHARE = 0.4;
/** Half the waiting car (or lorry), half the lorry that turns and the room between (m). */
const NEAR_M = [0.95 + 1.3 + 0.35, 1.3 + 1.3 + 0.35] as const;
/** Junction links followed inside. */
const DEPTH = 3;

export class StandBack {
  /** Per approach, for cars and for long vehicles: where they wait (m before the end), NaN not worked out yet. */
  private readonly at: Float32Array;
  private readonly pt = new Float64Array(6);

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    private readonly J: Junctions,
    private readonly path: TurnPath,
    private readonly moves: Moves,
  ) {
    this.at = new Float32Array(2 * L.n).fill(NaN);
  }

  /** Metres before the end of link l its cars (`long` 1: lorries, buses) wait. */
  of(l: number, long: number, others: ArrayLike<number>, from: number, to: number): number {
    const at = 2 * l + long;
    const had = this.at[at]!;
    if (!Number.isNaN(had)) return had;
    const line = this.J.stopBack[l]!;
    this.at[at] = line;
    if (to - from < 2 || !this.J.entry(l)) return line;
    let need = 0;
    // (its own ways, whose curves begin before the line: that is where it stands)
    const own: Move[] = [];
    for (let lane = 0; lane < this.L.lanes[l]!; lane++)
      this.each(l, [], l, (chain) => own.push(this.moves.get(l, lane, chain, chain.length)));
    for (let k = from; k < to; k++) {
      const e = others[k]!;
      if (e === l) continue;
      for (let lane = 0; lane < this.L.lanes[e]!; lane++)
        this.each(e, [], e, (chain) => {
          const m = this.moves.get(e, lane, chain, chain.length);
          for (const o of own) need = Math.max(need, this.reach(l, o, long, m));
        });
    }
    // (a street so narrow that the others' way lies on this one's: no standing back helps)
    if (this.L.valid[l ^ 1] && this.L.offset0[l]! < LANE_W / 4) return line;
    return (this.at[at] = Math.max(line, Math.min(need - KEEPS_M, SHARE * this.L.length[l]!)));
  }

  private each(at: number, chain: number[], e: number, use: (chain: number[]) => void): void {
    const L = this.L;
    const b = L.to[at]!;
    for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) {
      const m = L.outList[k]!;
      if (!L.valid[m] || m === (at ^ 1) || m === (e ^ 1) || chain.includes(m)) continue;
      const on = [...chain, m];
      if (this.J.internal(m) && on.length < DEPTH) this.each(m, on, e, use);
      else use(on);
    }
  }

  /** The furthest before the end of l that a lorry on way m comes near a vehicle there that is to go way o (m). */
  private reach(l: number, o: Move, long: number, m: Move): number {
    const { L, net, pt } = this;
    const len = L.length[l]!;
    for (let d = MOST_M; d >= 1; d--) {
      if (d >= len) continue;
      const q = -d - o.first;
      if (q >= 0) {
        pt[0] = o.x[Math.min(Math.round(q), o.x.length - 1)]!;
        pt[2] = o.z[Math.min(Math.round(q), o.x.length - 1)]!;
      } else linkPoint(net, L, l, len - d, this.path.laneLat(l, o.lane, len - d), 0, pt);
      for (let k = 0; k < m.x.length; k++) {
        const dx = m.x[k]! - pt[0]!;
        const dz = m.z[k]! - pt[2]!;
        const r = Math.min(NEAR_M[long]! + m.cut[k]!, LANE_W + 1);
        if (dx * dx + dz * dz < r * r) return d;
      }
    }
    return 0;
  }
}
