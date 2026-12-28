// network.bin.gz decoder (docs/schemas.md, "Simulation globals"): the drivable OSM graph of 06_roads
// with polylines (scene metres) and deck/tunnel heights. Edges that allow both directions become two
// directed links here; the micro and macro layers work on links.
import { decodeContainer, type TypedArray } from '../../data/decode';
import { heightsToMetres, xzToMetres } from './transit';

export const NODE_SIGNAL = 1;
export const NODE_BOUNDARY = 2;
/** Cars come and go here: under the ground in a car park, or at a building (pack/sim_network.py). */
export const NODE_GARAGE = 4;
export const NODE_DOOR = 8;

export const EDGE_ONEWAY = 1;
export const EDGE_BRIDGE = 2;
export const EDGE_TUNNEL = 4;
export const EDGE_TRAM = 8;
export const EDGE_HGV_DEST = 16;
export const EDGE_HGV_NO = 32;
export const EDGE_LINK = 64;
/** Too narrow for kerb parking beside its moving lanes (pack/sim_network.py). */
export const EDGE_NARROW = 128;

/**
 * Heavy-vehicle access bits per edge (`access`, section 4; pack/truck_zones.py, estimated zone
 * polygons from truck_rules.yaml): inside the over-6 t zone, inside the over-3.5 t historic centre
 * (Mon–Fri 08–18), on the over-12 t transit ban, non-PID buses banned.
 */
export const ACC_TRUCK6 = 1;
export const ACC_TRUCK35_DAY = 2;
export const ACC_NO_TRANSIT12 = 4;
export const ACC_BUS_NO = 8;
/** (No ban:) the edge belongs to a roundabout. */
export const ACC_ROUND = 16;
/** Not for bicycles (set by traffic/two-wheel.ts from the class and the mapped lanes, not in the file). */
export const ACC_NO_BIKE = 128;

export const HOUSE_FREE = 10000;
export const CORNER_UNIT_M = 0.12;

export interface NetworkData {
  nodeX: Float32Array;
  nodeZ: Float32Array;
  nodeFlags: Uint8Array;
  nodeId: Uint32Array;
  edgeFrom: Uint32Array;
  edgeTo: Uint32Array;
  edgeId: Uint32Array;
  edgeCls: Uint8Array;
  lanesFwd: Uint8Array;
  lanesBwd: Uint8Array;
  /** m/s */
  speed: Float32Array;
  edgeFlags: Uint8Array;
  /** Heavy-vehicle access bits per edge (ACC_*); absent: no restriction anywhere. */
  access?: Uint8Array;
  /**
   * Painted turn arrows per directed link (2e along edge e, 2e + 1 against it), 3 bits per lane from the
   * innermost lane out: 1 left, 2 straight, 4 right (OSM turn:lanes); 0 or absent: not mapped.
   */
  turns?: Uint16Array;
  /** m */
  length: Float32Array;
  vertStart: Uint32Array;
  vx: Float32Array;
  vz: Float32Array;
  /** m Bpv; NaN = drape on the drawn terrain. */
  vy: Float32Array;
  vflags: Uint8Array;
  /** Retaining walls near signalled junctions (polylines: first vertex per wall, x, z); absent in old files. */
  walls?: { start: Uint32Array; x: Float64Array | Float32Array; z: Float64Array | Float32Array };
  /**
   * Room between the houses along the streets that need it (pack/house_room.py), absent in old files: per row its
   * edge, and every 3 m the metres (cm) free right and left of its line; HOUSE_FREE where no house is near.
   */
  houses?: { edge: Uint32Array; start: Uint32Array; right: Int16Array; left: Int16Array };
  /** House walls near the turns (pack/house_room.py): per node, points beside it (CORNER_UNIT_M, 128 is the node). */
  corners?: { node: Uint32Array; start: Uint32Array; dx: Uint8Array; dz: Uint8Array };
  /** Editor edits only (edit-network.ts): per edge, the published edge it is a piece of, or -1 if drawn. */
  origin?: Int32Array;
  /** Per edge: 1 if closed by the editor (edit-network.ts edgeRemoved); absent: none closed. */
  removed?: Uint8Array;
}

function sec(c: Map<number, TypedArray[]>, id: number): TypedArray[] {
  const s = c.get(id);
  if (!s) throw new Error(`network.bin: missing section ${id}`);
  return s;
}

export function decodeNetwork(buf: ArrayBuffer): NetworkData {
  const c = decodeContainer(buf);
  if (c.kind !== 2) throw new Error(`network.bin: kind ${c.kind}`);
  const s = c.sections;
  const meta = sec(s, 0)[0] as Int32Array;
  if (meta[0] !== 1) throw new Error(`network.bin: version ${meta[0]}`);
  const [nodeXz, nodeFlags, nodeId] = sec(s, 1) as [Int32Array, Uint8Array, Uint32Array];
  const [edgeFrom, edgeTo, edgeId, edgeCls, lanesFwd, lanesBwd, speedKmh, edgeFlags, lengthCm, vertStart] =
    sec(s, 2) as [
      Uint32Array,
      Uint32Array,
      Uint32Array,
      Uint8Array,
      Uint8Array,
      Uint8Array,
      Uint8Array,
      Uint8Array,
      Uint32Array,
      Uint32Array,
    ];
  const [xz, y, vflags] = sec(s, 3) as [Int32Array, Uint16Array, Uint8Array];
  const access = s.get(4)?.[0] as Uint8Array | undefined; // optional (files before M5 have none)
  const arrows = s.get(5) as [Uint16Array, Uint16Array] | undefined; // optional (files before 2026-12-22)
  const wall = s.get(6) as [Uint32Array, Int32Array] | undefined; // optional (files before 2026-12-24)
  const wallXz = wall && xzToMetres(wall[1]);
  const house = s.get(7) as [Uint32Array, Uint32Array, Int16Array, Int16Array] | undefined; // (since 2026-12-28)
  const corner = s.get(8) as [Uint32Array, Uint32Array, Uint8Array, Uint8Array] | undefined;
  let turns: Uint16Array | undefined;
  if (arrows) {
    turns = new Uint16Array(2 * edgeCls.length);
    for (let e = 0; e < edgeCls.length; e++) {
      turns[2 * e] = arrows[0][e]!;
      turns[2 * e + 1] = arrows[1][e]!;
    }
  }
  const [nodeX, nodeZ] = xzToMetres(nodeXz);
  const [vx, vz] = xzToMetres(xz);
  const speed = new Float32Array(speedKmh.length);
  for (let i = 0; i < speed.length; i++) speed[i] = speedKmh[i]! / 3.6;
  const length = new Float32Array(lengthCm.length);
  for (let i = 0; i < length.length; i++) length[i] = lengthCm[i]! / 100;
  return {
    nodeX,
    nodeZ,
    nodeFlags,
    nodeId,
    edgeFrom,
    edgeTo,
    edgeId,
    edgeCls,
    lanesFwd,
    lanesBwd,
    speed,
    edgeFlags,
    ...(access ? { access } : {}),
    ...(turns ? { turns } : {}),
    ...(wall && wallXz ? { walls: { start: wall[0], x: wallXz[0], z: wallXz[1] } } : {}),
    ...(house ? { houses: { edge: house[0], start: house[1], right: house[2], left: house[3] } } : {}),
    ...(corner ? { corners: { node: corner[0], start: corner[1], dx: corner[2], dz: corner[3] } } : {}),
    length,
    vertStart,
    vx,
    vz,
    vy: heightsToMetres(y),
    vflags,
  };
}
