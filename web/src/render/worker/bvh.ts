// BVH for building picking, built in the worker and transferred (three-mesh-bvh serialize).
// MeshBVH reorders the index buffer in place; the payload carries that same reordered index, and
// picking maps a hit back through the per-vertex building attribute, so the order does not matter.
import { BufferAttribute, BufferGeometry } from 'three';
import { MeshBVH, type SerializedBVH } from 'three-mesh-bvh';
import type { BuildingMesh } from './mesh-out';

export function buildBvh(m: BuildingMesh): SerializedBVH {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(m.position, 3));
  g.setIndex(new BufferAttribute(m.index, 1));
  const bvh = new MeshBVH(g);
  const s = MeshBVH.serialize(bvh, { cloneBuffers: false });
  m.index = g.index!.array as Uint32Array;
  return s;
}
