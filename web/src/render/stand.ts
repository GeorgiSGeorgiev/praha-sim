// Where a person stands at a scene point, for the dev street view (window.__praha.eye): the top of
// what is drawn there (a bridge deck, a road ribbon, a terrace) rather than the terrain grid, which
// under a deck is the river or the quay below it. Real photos are taken on the deck (Čechův most
// bridgehead, 2026-12-07), and the camera stood under it.
import * as THREE from 'three';

/** Look for a surface up to this far above the terrain (m): decks, raised tracks, terraces. */
const ABOVE_M = 15;
const ray = new THREE.Raycaster();
const origin = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

/**
 * Height (m) of the highest drawn surface at (x, z) no more than ABOVE_M over `ground`. Instanced
 * meshes (trees, agents, props) and lines are skipped. A point under a bridge gets the deck, so use it
 * for photo positions, which are on streets and decks, not on the quay under them.
 */
export function standHeight(scene: THREE.Object3D, x: number, z: number, ground: number): number {
  if (!Number.isFinite(ground)) return ground;
  origin.set(x, ground + ABOVE_M, z);
  ray.set(origin, DOWN);
  ray.far = ABOVE_M + 2;
  for (const hit of ray.intersectObjects(scene.children, true)) {
    const o = hit.object;
    if (!(o as THREE.Mesh).isMesh || (o as THREE.InstancedMesh).isInstancedMesh || !o.visible) continue;
    return Math.max(hit.point.y, ground);
  }
  return ground;
}
