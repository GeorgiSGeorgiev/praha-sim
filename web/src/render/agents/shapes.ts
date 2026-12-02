// Far (box) vehicle shapes (1 × 1 × 1, base at y = 0, length along +x), scaled per instance by the kind's
// size. Vertex colours darken glass and wheels; the instance colour tints the body.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function box(x0: number, x1: number, y0: number, y1: number, w: number, shade: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, w).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  const c = new Float32Array(g.getAttribute('position').count * 3).fill(shade);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** Car: a body, a glass cabin set back from the bonnet, dark wheel band. */
export function carBoxShape(): THREE.BufferGeometry {
  return mergeGeometries([
    box(-0.5, 0.5, 0.0, 0.18, 0.92, 0.18), // wheels / sills
    box(-0.5, 0.5, 0.18, 0.6, 1, 1),
    box(-0.32, 0.22, 0.6, 1, 0.9, 0.32), // cabin glass
  ])!;
}

/** Bus, tram, train, van: a long box with a window band under the roof. */
export function boxShape(): THREE.BufferGeometry {
  return mergeGeometries([
    box(-0.5, 0.5, 0.0, 0.12, 0.96, 0.18),
    box(-0.5, 0.5, 0.12, 0.55, 1, 1),
    box(-0.49, 0.49, 0.55, 0.86, 0.98, 0.3),
    box(-0.5, 0.5, 0.86, 1, 1, 1),
  ])!;
}
