// Things of the whole city in one mesh (shelters, doors, metro stairs) are drawn in squares: the pieces share the
// vertex buffers and one index, each has its own range and bounds, so what is out of the picture costs nothing.
// Drawn whole they took 2 ms of a frame on the UHD 630 with ring 1, and more with every ring (2026-12-29).
import * as THREE from 'three';

/** Side of a square (m): a view over the street takes in a handful. */
export const SQUARE_M = 500;

/** The geometry's triangles by the square their first corner lies in; same buffers, same triangles. */
export function inSquares(g: THREE.BufferGeometry, size = SQUARE_M): THREE.BufferGeometry[] {
  const pos = g.getAttribute('position');
  const src = g.getIndex()?.array;
  const tris = Math.floor((src?.length ?? pos.count) / 3);
  const at = (k: number): number => (src ? src[k]! : k);
  const cells = new Map<string, number[]>();
  for (let t = 0; t < tris; t++) {
    const v = at(3 * t);
    const key = `${Math.floor(pos.getX(v) / size)},${Math.floor(pos.getZ(v) / size)}`;
    const list = cells.get(key);
    if (list) list.push(t);
    else cells.set(key, [t]);
  }
  const index = new Uint32Array(3 * tris);
  const shared = new THREE.BufferAttribute(index, 1);
  const out: THREE.BufferGeometry[] = [];
  const p = new THREE.Vector3();
  let n = 0;
  for (const list of cells.values()) {
    const cg = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) cg.setAttribute(name, a);
    cg.setIndex(shared);
    cg.setDrawRange(n, 3 * list.length);
    const box = new THREE.Box3();
    for (const t of list)
      for (let k = 0; k < 3; k++) {
        const v = at(3 * t + k);
        index[n++] = v;
        box.expandByPoint(p.fromBufferAttribute(pos, v));
      }
    cg.boundingBox = box;
    cg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    out.push(cg);
  }
  return out;
}

/** Shows only the squares that the eye may see something in: `far` is where their material has dissolved them (m). */
export function showNear(meshes: readonly THREE.Mesh[], eye: THREE.Vector3, far: number): void {
  for (const m of meshes) {
    const ball = (m as Partial<THREE.InstancedMesh>).boundingSphere ?? m.geometry.boundingSphere;
    m.visible = !ball || ball.distanceToPoint(eye) < far;
  }
}
