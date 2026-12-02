// Unit vehicle shapes (1 × 1 × 1, base at y = 0, length along +x), scaled per instance by the kind's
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
export function carShape(): THREE.BufferGeometry {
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

/** A box tagged with a part id (aPart) for the people shader. */
function partBox(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  part: number,
  shade = 1,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate(
    (x0 + x1) / 2,
    (y0 + y1) / 2,
    (z0 + z1) / 2,
  );
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(shade), 3));
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  return g;
}

/**
 * Person in unit space (scaled by the kind's length 0.45, height 1.7, width 0.5): parts 0 torso,
 * 1–2 legs, 3–4 arms, 5 head, 6 dog (on the right, ahead), 7 pram (ahead). The pose shader moves
 * legs and arms and hides the accessories a person does not have.
 */
export function personShape(): THREE.BufferGeometry {
  return mergeGeometries([
    partBox(-0.22, 0.22, 0.47, 0.82, -0.42, 0.42, 0),
    partBox(-0.14, 0.14, 0, 0.47, -0.38, -0.04, 1, 0.55),
    partBox(-0.14, 0.14, 0, 0.47, 0.04, 0.38, 2, 0.55),
    partBox(-0.1, 0.1, 0.48, 0.8, -0.56, -0.43, 3),
    partBox(-0.1, 0.1, 0.48, 0.8, 0.43, 0.56, 4),
    partBox(-0.2, 0.2, 0.84, 1, -0.22, 0.22, 5),
    partBox(1.0, 2.3, 0.05, 0.25, 0.45, 0.9, 6),
    partBox(0.7, 2.4, 0.22, 0.58, -0.55, 0.55, 7),
  ])!;
}
