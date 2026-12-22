// A section of the mobile flood barrier (flood-layer.ts).
import * as THREE from 'three';
import { PANEL_M } from '../../sim/data/flood-panels';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Barrier panels: thickness (m); their length is PANEL_M. */
export const PANEL_T = 0.35;

/**
 * One panel of the mobile barrier, 1 m high (scaled to its height): bright aluminium stop logs with dark
 * joints between them, held by a post, with a brace behind it.
 */
export function panelShape(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const part = (w: number, h: number, t: number, x: number, y: number, z: number, hex: number, lean = 0) => {
    const g = new THREE.BoxGeometry(w, h, t);
    if (lean) g.rotateX(lean);
    g.translate(x, y, z);
    const c = new THREE.Color(hex);
    const n = g.getAttribute('position').count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    parts.push(g);
  };
  const LOGS = 6;
  part(PANEL_M, 0.98, PANEL_T * 0.6, 0, 0.49, 0, 0x4a4f55);
  for (let k = 0; k < LOGS; k++)
    part(PANEL_M * 0.96, 0.8 / LOGS, PANEL_T, 0, (k + 0.5) / LOGS, 0, k === LOGS - 1 ? 0xd9b13a : 0xc3c9ce);
  part(0.16, 1.03, PANEL_T * 2.2, PANEL_M / 2, 0.515, 0, 0x5d646b);
  part(0.1, 0.95, 0.08, PANEL_M / 2, 0.42, PANEL_T + 0.32, 0x5d646b, -0.62);
  const g = mergeGeometries(parts);
  for (const q of parts) q.dispose();
  return g;
}
