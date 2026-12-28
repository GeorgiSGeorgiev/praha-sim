// peds.bin.gz decoder (docs/schemas.md, "Simulation globals"): the walkable graph (footways,
// pedestrian streets, steps, paths and the sidewalks of roads) and activity spots (cafés, shops,
// schools, sights, benches, parks, stops). The graph is held as a NetworkData so the traffic link
// tools (buildLinks, linkPoint, the link grid) serve pedestrians too: every edge is walkable both ways.
// Until the pipeline ships peds.bin, `pedsFromNetwork` derives the sidewalks of the road network.
import { decodeContainer, type TypedArray } from '../../data/decode';
import { EDGE_BRIDGE, EDGE_ONEWAY, EDGE_TUNNEL, type NetworkData } from './network';
import { heightsToMetres, xzToMetres } from './transit';

/** Walkway types (peds.bin edge `type`). */
export const WALK = {
  sidewalk: 1,
  footway: 2,
  pedestrian: 3,
  steps: 4,
  path: 5,
  living: 6,
  crossing: 7,
} as const;

/** peds.bin edge flag bits beyond bridge (1) and tunnel (2), pack/sim_peds.py. */
export const PF_PRIORITY = 4; // a marked crossing (zebra): people have priority over cars (not trams)
export const PF_RIGHT_ONLY = 8; // a road's sidewalk only right of the edge's line (edge order)
export const PF_LEFT_ONLY = 16; // ... only left of it (the other side is a median or carriageway)
export const PF_SIGNALS = 32; // a crossing with signals tagged

/** Activity spot kinds (peds.bin spot `kind`). */
export const SPOT = {
  food: 1,
  shop: 2,
  school: 3,
  office: 4,
  sight: 5,
  bench: 6,
  park: 7,
  stop: 8,
  church: 9,
  /** At the bottom of a stair into the metro (pack/metro_stairs.py). */
  metro: 10,
} as const;
export const SPOT_KINDS = 11;

export interface PedData {
  /** The graph: edgeCls is the walkway type; lanes 1/1, never one-way. */
  net: NetworkData;
  /** Lateral offset of the walking line from the edge centreline (m): a road's sidewalks; 0 = on it. */
  side: Float32Array;
  /** Walkable width (m) people spread over. */
  width: Float32Array;
  /** Per edge, the peds.bin flags (PF_*). */
  walkFlags: Uint8Array;
  spotX: Float32Array;
  spotZ: Float32Array;
  spotKind: Uint8Array;
  /** Relative size 1–255 (a big shop or sight draws more people). */
  spotWeight: Uint8Array;
  /** Edge the spot is on and its distance along it from the edge's first vertex (m). */
  spotEdge: Uint32Array;
  spotS: Float32Array;
  /**
   * Per edge, from footfall counts (data/curated/footfall.yaml, estimates): a density multiplier
   * (1 = typical) and the tourist share of the people there. Absent in older files.
   */
  density?: Float32Array;
  tourist?: Float32Array;
}

function sec(c: Map<number, TypedArray[]>, id: number): TypedArray[] {
  const s = c.get(id);
  if (!s) throw new Error(`peds.bin: missing section ${id}`);
  return s;
}

function dm(a: Uint8Array): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i]! / 10;
  return out;
}

/** Walking speed limit on the graph (m/s); agents use their own speeds. */
const WALK_SPEED = 1.4;

export function decodePeds(buf: ArrayBuffer): PedData {
  const c = decodeContainer(buf);
  if (c.kind !== 5) throw new Error(`peds.bin: kind ${c.kind}`);
  const s = c.sections;
  const meta = sec(s, 0)[0] as Int32Array;
  if (meta[0] !== 1) throw new Error(`peds.bin: version ${meta[0]}`);
  const [nodeXz, nodeFlags] = sec(s, 1) as [Int32Array, Uint8Array];
  const [edgeFrom, edgeTo, type, side, width, flags, lengthCm, vertStart, densityLog, tourist255] = sec(
    s,
    2,
  ) as [
    Uint32Array,
    Uint32Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint32Array,
    Uint32Array,
    Uint8Array | undefined,
    Uint8Array | undefined,
  ];
  const [xz, y] = sec(s, 3) as [Int32Array, Uint16Array];
  const [spotXz, spotKind, spotWeight, spotEdge, spotSCm] = sec(s, 4) as [
    Int32Array,
    Uint8Array,
    Uint8Array,
    Uint32Array,
    Uint32Array,
  ];
  const [nodeX, nodeZ] = xzToMetres(nodeXz);
  const [vx, vz] = xzToMetres(xz);
  const [spotX, spotZ] = xzToMetres(spotXz);
  const E = edgeFrom.length;
  // peds.bin flags: bit0 bridge, bit1 tunnel or underpass -> the network's bits
  const edgeFlags = new Uint8Array(E);
  for (let e = 0; e < E; e++)
    edgeFlags[e] = (flags[e]! & 1 ? EDGE_BRIDGE : 0) | (flags[e]! & 2 ? EDGE_TUNNEL : 0);
  const length = new Float32Array(E);
  for (let e = 0; e < E; e++) length[e] = lengthCm[e]! / 100;
  const spotS = new Float32Array(spotSCm.length);
  for (let i = 0; i < spotS.length; i++) spotS[i] = spotSCm[i]! / 100;
  const net: NetworkData = {
    nodeX,
    nodeZ,
    nodeFlags,
    nodeId: new Uint32Array(nodeX.length),
    edgeFrom,
    edgeTo,
    edgeId: new Uint32Array(E),
    edgeCls: type,
    lanesFwd: new Uint8Array(E).fill(1),
    lanesBwd: new Uint8Array(E).fill(1),
    speed: new Float32Array(E).fill(WALK_SPEED),
    edgeFlags,
    length,
    vertStart,
    vx,
    vz,
    vy: heightsToMetres(y),
    vflags: new Uint8Array(vx.length),
  };
  const out: PedData = {
    net,
    side: dm(side),
    width: dm(width),
    walkFlags: flags as Uint8Array,
    spotX,
    spotZ,
    spotKind,
    spotWeight,
    spotEdge,
    spotS,
  };
  // trailing arrays of section 2 (footfall): density (log2 steps), tourist share × 255
  if (densityLog?.length === E) out.density = Float32Array.from(densityLog, (v) => 2 ** ((v - 1) / 28));
  if (tourist255?.length === E) out.tourist = Float32Array.from(tourist255, (v) => v / 255);
  return out;
}

/** Sidewalk offset from the road centreline by road class 1–9 (m; estimate from typical widths). */
const SIDE_M = [0, 0, 0, 9, 7.5, 6.5, 5, 4.2, 3.2, 2.5];

/**
 * Fallback graph before peds.bin exists: the sidewalks of the road network (classes 3–9, not in
 * tunnels; motorways and expressways have none). No activity spots.
 */
export function pedsFromNetwork(road: NetworkData): PedData {
  const E = road.edgeFrom.length;
  const side = new Float32Array(E);
  const width = new Float32Array(E);
  const type = new Uint8Array(E);
  const flags = new Uint8Array(E);
  for (let e = 0; e < E; e++) {
    const cls = road.edgeCls[e]!;
    const tunnel = (road.edgeFlags[e]! & EDGE_TUNNEL) !== 0;
    // no sidewalks: type 0 has no density, so nobody walks there
    type[e] = cls >= 3 && !tunnel ? WALK.sidewalk : 0;
    side[e] = SIDE_M[cls] ?? 3;
    width[e] = 2;
    flags[e] = road.edgeFlags[e]! & ~EDGE_ONEWAY;
  }
  const net: NetworkData = {
    ...road,
    edgeCls: type,
    lanesFwd: new Uint8Array(E).fill(1),
    lanesBwd: new Uint8Array(E).fill(1),
    speed: new Float32Array(E).fill(WALK_SPEED),
    edgeFlags: flags,
  };
  const none = new Float32Array(0);
  return {
    net,
    side,
    width,
    walkFlags: new Uint8Array(E),
    spotX: none,
    spotZ: none,
    spotKind: new Uint8Array(0),
    spotWeight: new Uint8Array(0),
    spotEdge: new Uint32Array(0),
    spotS: none,
  };
}
