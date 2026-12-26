// Where vehicles may come from, and a new vehicle put on its lane (split out of window.ts).
import { NODE_BOUNDARY, NODE_DOOR, NODE_GARAGE, type NetworkData } from '../data/network';
import { FLAG_DRAPE } from '../protocol';
import { KIND, laneLength } from '../kinds';
import type { SimWorld } from '../world';
import { BAN, Freight } from './freight';
import { Hitches } from './hitch';
import type { Junctions } from './junctions';
import { heightOf, LANE_W, linkPoint, type Links } from './links';
import { goesOn } from './turns';
import type { Vehicles } from './vehicles';

/** At these ends of roads cars come and go. */
const COME_AND_GO = NODE_BOUNDARY | NODE_GARAGE | NODE_DOOR;

/**
 * Marks the natural sources (car parks under the ground, dead ends at a building, the network's edge) and
 * the dead ends. A stub in the open is none: cars appeared and vanished on it (user 2026-12-22).
 */
export function markEnds(
  net: NetworkData,
  L: Links,
  J: Junctions | null,
  source: Uint8Array,
  dead: Uint8Array,
): void {
  for (let l = 0; l < L.n; l++) {
    if (!L.valid[l]) continue;
    const a = L.from[l]!;
    // a link leaving a node whose only other link is its own reverse: a dead end (garage, yard)
    // (a node two one-way pieces of a street meet at has one link out and one in too: 964 places on
    // ordinary streets counted as yards, and cars appeared there; user 2026-12-22)
    let deadEnd = L.outStart[a + 1]! - L.outStart[a]! <= 1;
    for (let k = L.inStart[a]!; k < L.inStart[a + 1]!; k++) if (L.inList[k] !== (l ^ 1)) deadEnd = false;
    const at = net.nodeFlags[a]!;
    if ((deadEnd && L.cls[l]! >= 7 && at & COME_AND_GO) || at & NODE_BOUNDARY) source[l] = 1;
    // a link into a dead end (no way on but back) that is no garage road nor the network's edge
    const b = L.to[l]!;
    let on = 0;
    for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) if (L.outList[k] !== (l ^ 1)) on++;
    if (!on && !(net.nodeFlags[b]! & (L.cls[l]! < 7 ? NODE_BOUNDARY : COME_AND_GO))) dead[l] = 1;
    // ... or whose only ways on double back: cars turned round there in the width of a lane (user
    // 2026-12-22), so nobody drives in while there is another way
    else if (J && on && L.cls[l]! < 9 && !J.internal(l) && !goesOn(net, L, J, l, l)) dead[l] = 1;
  }
}

export interface SpawnCtx {
  readonly net: NetworkData;
  readonly L: Links;
  readonly pt: Float64Array;
  freight: Freight | null;
  hitches: Hitches | null;
}

/** A vehicle of `kind` on link l, lane, at s and speed v: its index in V, or -1. */
export function spawnVehicle(
  c: SpawnCtx,
  w: SimWorld,
  V: Vehicles,
  owner: number,
  kind: number,
  l: number,
  lane: number,
  s: number,
  v: number,
  flags: number,
): number {
  const i = V.add();
  if (i < 0) return -1;
  const slot = w.agents.spawn(owner, kind, flags);
  if (slot < 0) {
    V.remove(i);
    return -1;
  }
  const L = c.L;
  V.slot[i] = slot;
  V.kind[i] = kind;
  V.link[i] = l;
  V.lane[i] = lane;
  V.s[i] = s;
  V.v[i] = v;
  V.len[i] = laneLength(kind);
  V.v0f[i] = 0.85 + w.rng.next() * 0.3;
  V.lat[i] = L.offset0[l]! + lane * LANE_W;
  linkPoint(c.net, L, l, s, V.lat[i]!, 0, c.pt);
  V.heading[i] = c.pt[3]!;
  V.hint[i] = c.pt[4]!;
  // its first snapshot already on the ground: it was sent at height 0 (≈ 190 m under the streets)
  // until the next placement, and drawn there for a frame
  const drape = Number.isNaN(c.pt[1]!);
  w.agents.set(slot, c.pt[0]!, heightOf(c.pt), c.pt[2]!, c.pt[3]!);
  V.born[2 * i] = c.pt[0]!;
  V.born[2 * i + 1] = c.pt[2]!;
  if (drape) w.agents.flags[slot] = w.agents.flags[slot]! | FLAG_DRAPE;
  // in the obstacle grid at once: a tram given its vehicles later this tick checks for it
  w.obstacles.update(slot);
  c.freight ??= new Freight(w.agents.capacity);
  if (BAN[kind]) c.freight.admit(slot, kind, c.net.access?.[l >> 1] ?? 0, w.rng.next());
  if (kind === KIND.tractor) {
    c.hitches ??= new Hitches(w.agents.capacity);
    c.hitches.attach(w, owner, slot);
  }
  return i;
}
