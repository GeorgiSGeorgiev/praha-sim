// Building chunks: a tile's building mesh drawn as CHUNKS × CHUNKS pieces that share its vertex
// buffers (one GPU copy), each with its own index range and bounding sphere, so frustum culling
// drops the parts of a 1 km tile that are off screen. On the UHD 630 the building vertex stage
// (record fetches, facade varyings) was the largest cost of a frame; the picture is unchanged.
import * as THREE from 'three';

export const CHUNKS = 3;
/** A coarse tile is far off and has few triangles: there a draw call costs more than what it spares. */
export const chunksOf = (lod: number): number => (lod < 2 ? CHUNKS : 1);

/**
 * Geometries for the chunks of `g` (tile-local positions over a `size` m square): the same
 * attribute objects, a reordered copy of the index with triangles grouped by the cell of their
 * first vertex, and a draw range plus bounds per non-empty cell.
 */
export function chunkGeometries(g: THREE.BufferGeometry, size: number, n = CHUNKS): THREE.BufferGeometry[] {
  const index = g.getIndex();
  const pos = g.getAttribute('position');
  if (!index || index.count < 3) return [];
  const src = index.array as Uint32Array;
  const tris = src.length / 3;
  const cell = new Uint8Array(tris);
  const counts = new Uint32Array(n * n);
  for (let t = 0; t < tris; t++) {
    const v = src[3 * t]!;
    const cx = Math.min(n - 1, Math.max(0, Math.floor((pos.getX(v) / size) * n)));
    const cz = Math.min(n - 1, Math.max(0, Math.floor((pos.getZ(v) / size) * n)));
    const c = cz * n + cx;
    cell[t] = c;
    counts[c]!++;
  }
  const start = new Uint32Array(n * n);
  for (let c = 1; c < start.length; c++) start[c] = start[c - 1]! + counts[c - 1]!;
  const fill = start.slice();
  const out = new Uint32Array(src.length);
  for (let t = 0; t < tris; t++) {
    const o = 3 * fill[cell[t]!]!++;
    out[o] = src[3 * t]!;
    out[o + 1] = src[3 * t + 1]!;
    out[o + 2] = src[3 * t + 2]!;
  }
  const shared = new THREE.BufferAttribute(out, 1);
  const result: THREE.BufferGeometry[] = [];
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let c = 0; c < counts.length; c++) {
    if (!counts[c]) continue;
    const cg = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) cg.setAttribute(name, attr);
    cg.setIndex(shared);
    cg.setDrawRange(3 * start[c]!, 3 * counts[c]!);
    box.makeEmpty();
    for (let k = 3 * start[c]!; k < 3 * (start[c]! + counts[c]!); k++)
      box.expandByPoint(p.fromBufferAttribute(pos, out[k]!));
    cg.boundingBox = box.clone();
    cg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    result.push(cg);
  }
  return result;
}
