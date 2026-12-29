// Messages between the main thread and the mesh workers (all buffers are transferred, not copied).
import type { SerializedBVH } from 'three-mesh-bvh';
import type { KitMesh } from './kits/kit-out';
import type { BuildingMesh } from './mesh-out';
import type { MeshBuffers, TerrainGrid } from './terrain-mesh';
import type { TreeInstances } from './trees';
import type { WorldEdits } from '../../edits/model';
import type { TileLines } from '../../data/tile';

export interface TileRequest {
  id: number;
  url: string;
  tx: number;
  tz: number;
  lod: number;
}

/** Landmark clip circles, sent once to each worker before any tile: [id, x, z, r, y]*. */
/**
 * Passages through buildings that stand on a road or path (pipeline pack/passages.py), as a flat
 * [x, z, a, w, h]* list in scene metres: sent once, like the landmark clips.
 */
export interface PassagesMessage {
  passages: Float32Array | null;
}

export interface ClipsMessage {
  clips: Float64Array | null;
}

/** World edits (edits/model.ts), sent to each worker before any tile and again whenever they change. */
export interface EditsMessage {
  edits: WorldEdits;
}

export interface BuildingInfo {
  count: number;
  id: Uint32Array;
  flags: Uint8Array;
  roofShape: Uint8Array;
  useClass: Uint8Array;
  floors: Uint8Array;
  population: Uint16Array;
  flats: Uint16Array;
  eave: Uint16Array; // cm above base
  ridge: Uint16Array;
  /** Facade records (FACADE_BYTES per building, data/tile.ts FREC). */
  facade: Uint8Array;
}

export interface TilePayload {
  tx: number;
  tz: number;
  lod: number;
  base: number;
  grid: TerrainGrid;
  terrain: MeshBuffers;
  landuse: { size: number; data: Uint8Array };
  buildings: BuildingMesh | null;
  /** LOD0 kit pieces (LOD-0 tiles only), bucketed by cell and band. */
  kits: KitMesh | null;
  info: BuildingInfo;
  roads: MeshBuffers | null;
  bridges: MeshBuffers | null;
  /** Low walls, dissolving in by distance (materials.ts wallMaterial). */
  walls: MeshBuffers | null;
  /** Where the road ribbons lie (worker/raised.ts), LOD 0 only. */
  raised: Uint8Array | null;
  water: MeshBuffers | null;
  /** Stones and plants along the ponds and streams (worker/shore.ts SHORE_ROW), LOD 0 only. */
  shore: Float32Array | null;
  /** Corners of the ponds (x, level, z), LOD 0 only. */
  pools: Float32Array | null;
  trees: TreeInstances | null;
  /** three-mesh-bvh serialized BVH of the building mesh (roots + index), when built. */
  bvh: SerializedBVH | null;
  /** The tile's road, rail and wall lines after the edits (copies; the editor picks vertices on them). */
  lines: TileLines;
  ms: number;
}

export type TileResponse =
  { id: number; ok: true; tile: TilePayload } | { id: number; ok: false; error: string };

/** Collect every ArrayBuffer of a payload for postMessage transfer. */
export function transferables(t: TilePayload): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const add = (a: ArrayBufferView | undefined | null) => {
    if (a) out.add(a.buffer as ArrayBuffer);
  };
  const mesh = (m: MeshBuffers | BuildingMesh | null) => {
    if (!m) return;
    for (const v of Object.values(m)) add(v as ArrayBufferView);
  };
  add(t.grid.h);
  add(t.grid.cut);
  add(t.grid.cut2);
  add(t.grid.chord);
  add(t.grid.bare);
  mesh(t.terrain);
  add(t.landuse.data);
  add(t.raised);
  mesh(t.buildings);
  mesh(t.kits);
  for (const [k, v] of Object.entries(t.info)) if (k !== 'count') add(v as ArrayBufferView);
  mesh(t.roads);
  mesh(t.bridges);
  mesh(t.walls);
  mesh(t.water);
  add(t.shore);
  add(t.pools);
  if (t.trees) {
    add(t.trees.matrices);
    add(t.trees.colors);
  }
  for (const [k, v] of Object.entries(t.lines)) if (k !== 'count') add(v as ArrayBufferView);
  if (t.bvh) {
    for (const r of t.bvh.roots) out.add(r as ArrayBuffer);
    add(t.bvh.index as ArrayBufferView | null);
    add(t.bvh.indirectBuffer as ArrayBufferView | null);
  }
  return [...out];
}
