// A parked car pulling out of its kerb space into the kerb lane, keeping its agent (parking.ts spaces,
// traffic/index.ts launches them; parked-flood.ts sends cars off a street the water closes).
import type { NetworkData } from '../data/network';
import { laneLength } from '../kinds';
import type { SimWorld } from '../world';
import { LANE_W, linkPoint, type Links } from './links';
import type { KerbPark } from './kerb-park';
import type { Parking } from './parking';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

/** The car in space k on link l (agent `slot`) becomes a moving vehicle if its lane has room. */
export function pullOut(
  w: SimWorld,
  net: NetworkData,
  L: Links,
  V: Vehicles,
  P: Parking,
  kerbs: KerbPark,
  win: TrafficWindow,
  pt: Float64Array,
  k: number,
  l: number,
  slot: number,
): boolean {
  const kind = P.spKind[k]!;
  const len = laneLength(kind);
  const lane = L.lanes[l]! - 1;
  const s = P.spS[k]! + len / 2;
  if (V.live >= V.cap || !win.roomAt(V, l, lane, s, len, 10)) return false;
  linkPoint(net, L, l, s, L.offset0[l]! + lane * LANE_W, 0, pt);
  if (win.transitNear(w, l, pt)) return false;
  const b = kerbs.wayOut(w, l, k, kind, slot);
  if (b < 0) return false;
  const i = V.add();
  V.slot[i] = slot;
  V.kind[i] = kind;
  V.link[i] = l;
  V.lane[i] = lane;
  V.s[i] = s;
  V.v[i] = 0;
  V.len[i] = len;
  V.v0f[i] = 0.85 + w.rng.next() * 0.3;
  V.lat[i] = P.kerbLat(l);
  V.heading[i] = w.agents.pos[slot * 4 + 3]!;
  V.born[2 * i] = w.agents.pos[slot * 4]!;
  V.born[2 * i + 1] = w.agents.pos[slot * 4 + 2]!;
  kerbs.leave(w, i, k, b);
  return true;
}
