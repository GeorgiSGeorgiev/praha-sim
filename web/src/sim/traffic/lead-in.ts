// The streets that lead only into closed ones (closed.ts).
import type { NetworkData } from '../data/network';
import type { Junctions } from './junctions';
import type { Links } from './links';
import { turnsBack } from './turns';
import type { TrafficWindow } from './window';

/** They are found this many links back. */
const BACK_LINKS = 8;

/**
 * Streets whose every way on is closed: a car that turned into one stood at its end until the closure was
 * lifted, and on a one-way street it could not even turn round. From the closed links backwards.
 */
export function leadIn(
  net: NetworkData,
  L: Links,
  J: Junctions | null,
  win: TrafficWindow,
  closed: readonly number[],
  list: number[],
): void {
  let from = 0;
  const look = (m: number): void => {
    const a = L.from[m]!;
    for (let k = L.inStart[a]!; k < L.inStart[a + 1]!; k++) {
      const l = L.inList[k]!;
      if (l === (m ^ 1) || !L.valid[l] || win.dead[l]) continue;
      let shut = 0;
      let open = 0;
      for (let q = L.outStart[a]!; q < L.outStart[a + 1]!; q++) {
        const n = L.outList[q]!;
        if (n === (l ^ 1) || turnsBack(net, L, J, l, n, -1)) continue;
        if (win.dead[n]! & 12) shut++;
        else if (!win.dead[n]) open++;
      }
      if (!shut || open) continue;
      win.blockWay(l, true);
      list.push(l);
    }
  };
  for (const m of closed) look(m);
  for (let round = 1; round < BACK_LINKS && from < list.length; round++) {
    const end = list.length;
    for (; from < end; from++) look(list[from]!);
  }
}
