// The innermost lane cars use (split out of window.ts: the movements need it too).
import { EDGE_TRAM, type NetworkData } from '../data/network';
import type { Links } from './links';

/** First lane for cars on link l: the inner lane of a road with tram tracks and several lanes is the trams'. */
export function carLane0(net: NetworkData, L: Links, l: number): number {
  return net.edgeFlags[l >> 1]! & EDGE_TRAM && L.lanes[l]! >= 2 ? 1 : 0;
}
