// Lanes keep clear of the houses (user 2026-12-28: "during turns cars can go through building corners"). Each
// direction of a small street is driven 1.6 m beside its line, and a yard's way or an old lane is narrower than that:
// there both lie over towards the middle, or to where the room is, as in a real lane. How much room there is comes
// with the map data (pipeline pack/house_room.py).
import { HOUSE_FREE, type NetworkData } from '../data/network';
import { LANE_W, type Links } from './links';
import type { TurnPath } from './path';
import { ROOM_STEP_M } from './track-room';

/** Half a car and half a lorry (they drive on streets of class 0 to 5), and the room to the wall (m). */
const CAR_M = 0.9;
const LORRY_M = 1.25;
const LORRY_CLS = 5;
const HAND_M = 0.25;
/** A lane moves over by at most this much per metre: a wall comes sooner than a tram. */
const SLOPE = 0.16;

/** Lays the shifts into `path.room`, over those for trams (track-room.ts); returns how many links got one. */
export function roomBetweenHouses(net: NetworkData, L: Links, path: TurnPath): number {
  const H = net.houses;
  if (!H) return 0;
  // (the editor may have split or removed streets: `origin` leads to the published one, whole ones only)
  const row = new Int32Array(net.edgeCls.length).fill(-1);
  const of = new Map<number, number>();
  for (let r = 0; r < H.edge.length; r++) of.set(H.edge[r]!, r);
  for (let e = 0; e < row.length; e++) {
    const r = of.get(net.origin ? net.origin[e]! : e) ?? -1;
    if (r >= 0 && Math.ceil(net.length[e]! / ROOM_STEP_M - 1e-3) + 1 === H.start[r + 1]! - H.start[r]!)
      row[e] = r;
  }
  let links = 0;
  for (let l = 0; l < L.n; l++) {
    const r = row[l >> 1]!;
    if (r < 0 || !L.valid[l]) continue;
    const [a, m] = [H.start[r]!, H.start[r + 1]! - H.start[r]!];
    const n = Math.ceil(L.length[l]! / ROOM_STEP_M) + 1;
    const half = (net.edgeCls[l >> 1]! <= LORRY_CLS ? LORRY_M : CAR_M) + HAND_M;
    const inner = L.offset0[l]!;
    const outer = inner + (L.lanes[l]! - 1) * LANE_W;
    const had = path.room.get(l);
    const out = new Float32Array(n);
    let any = false;
    for (let k = 0; k < n; k++) {
      const base = had ? had[Math.min(k, had.length - 1)]! : 0;
      // (against the line its right is the line's left, from the other end)
      const q = a + Math.min(Math.max(l & 1 ? m - 1 - k : k, 0), m - 1);
      const right = l & 1 ? H.left[q]! : H.right[q]!;
      const left = l & 1 ? H.right[q]! : H.left[q]!;
      const most = right >= HOUSE_FREE ? Infinity : right / 100 - half - outer;
      const least = left >= HOUSE_FREE ? -Infinity : half - left / 100 - inner;
      // too narrow for the body and its hand's breadth: in the middle of what there is
      out[k] = least > most ? (least + most) / 2 : Math.min(Math.max(base, least), most);
      any ||= Math.abs(out[k]! - base) > 0.02;
    }
    if (!any) continue;
    ease(out, (k) => (had ? had[Math.min(k, had.length - 1)]! : 0));
    path.room.set(l, out);
    path.hasRoom[l] = 1;
    links++;
  }
  return links;
}

/** Eases the shifts in and out along the street: what a wall asks for stays, its neighbours go along with it. */
function ease(row: Float32Array, base: (k: number) => number): void {
  const step = SLOPE * ROOM_STEP_M;
  const n = row.length;
  const pull = (k: number, from: number): void => {
    const d = row[from]! - base(from);
    const own = row[k]! - base(k);
    const want = Math.sign(d) * Math.max(Math.abs(d) - step, 0);
    if (Math.abs(want) > Math.abs(own) && want * own >= 0) row[k] = base(k) + want;
  };
  for (let k = 1; k < n; k++) pull(k, k - 1);
  for (let k = n - 2; k >= 0; k--) pull(k, k + 1);
}
