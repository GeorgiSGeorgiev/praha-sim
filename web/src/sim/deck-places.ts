// Where one can stand on a bridge near a signalled junction: on the carriageways, pavements and paths whose
// height is known (the others lie on the ground). A pole for a street on a deck stands on that deck, not
// beside it over the river (user 2026-12-24).
import type { NetworkData } from './data/network';
import type { PedData } from './data/peds';
import { rightKerb } from './traffic/carriageway';
import type { Links } from './traffic/links';
import type { Signals } from './traffic/signals';

const CELL = 20;
/** Only decks this near a junction matter (m). */
const NEAR_M = 90;
/** Beyond the lanes, where no pavement is mapped, a deck has at least this much to stand on (m). */
const EDGE_M = 1.1;
/** Surfaces this close in height are one level (m). */
const LEVEL_M = 1.2;

const key = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);

export class DeckPlaces {
  /** Pieces of deck: ax, az, ay, bx, bz, by, half width. */
  private readonly seg: number[] = [];
  private readonly cells = new Map<number, number[]>();

  constructor(net: NetworkData, L: Links, peds: PedData | null, sig: Signals) {
    const mask = new Set<number>();
    const R = Math.ceil(NEAR_M / CELL);
    for (let k = 0; k < sig.ctrlList.length; k++) {
      const c = Math.floor(sig.ctrlX[k]! / CELL);
      const r = Math.floor(sig.ctrlZ[k]! / CELL);
      for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) mask.add(key(c + i, r + j));
    }
    for (let e = 0; e < net.edgeFrom.length; e++) {
      let half = 0;
      for (const l of [2 * e, 2 * e + 1]) if (L.valid[l]) half = Math.max(half, rightKerb(L, l));
      if (half > 0) this.lay(net, e, half + EDGE_M, mask);
    }
    if (peds)
      for (let e = 0; e < peds.net.edgeFrom.length; e++)
        this.lay(peds.net, e, peds.width[e]! / 2 + 0.3, mask);
  }

  private lay(net: NetworkData, e: number, half: number, mask: Set<number>): void {
    for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]! - 1; v++) {
      const [ya, yb] = [net.vy[v]!, net.vy[v + 1]!];
      if (Number.isNaN(ya) || Number.isNaN(yb)) continue;
      const [ax, az, bx, bz] = [net.vx[v]!, net.vz[v]!, net.vx[v + 1]!, net.vz[v + 1]!];
      const i = this.seg.length;
      let used = false;
      for (
        let c = Math.floor((Math.min(ax, bx) - half) / CELL);
        c <= Math.floor((Math.max(ax, bx) + half) / CELL);
        c++
      )
        for (
          let r = Math.floor((Math.min(az, bz) - half) / CELL);
          r <= Math.floor((Math.max(az, bz) + half) / CELL);
          r++
        ) {
          const k = key(c, r);
          if (!mask.has(k)) continue;
          used = true;
          const list = this.cells.get(k);
          if (list) list.push(i);
          else this.cells.set(k, [i]);
        }
      if (used) this.seg.push(ax, az, ya, bx, bz, yb, half);
    }
  }

  /** Height of the deck under (x, z) nearest to `level`, or NaN where no deck of that level is. */
  height(x: number, z: number, level: number): number {
    const S = this.seg;
    let best = LEVEL_M;
    let y = NaN;
    for (const i of this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const [dx, dz] = [S[i + 3]! - S[i]!, S[i + 4]! - S[i + 1]!];
      const u = Math.min(
        1,
        Math.max(0, ((x - S[i]!) * dx + (z - S[i + 1]!) * dz) / (dx * dx + dz * dz || 1)),
      );
      if (Math.hypot(x - S[i]! - u * dx, z - S[i + 1]! - u * dz) > S[i + 6]!) continue;
      const h = S[i + 2]! + u * (S[i + 5]! - S[i + 2]!);
      if (Math.abs(h - level) < best) [best, y] = [Math.abs(h - level), h];
    }
    return y;
  }

  /** Can a head of a street at `level` (NaN: on the ground) stand at (x, z)? */
  stands(x: number, z: number, level: number): boolean {
    return Number.isNaN(level) || !Number.isNaN(this.height(x, z, level));
  }
}
