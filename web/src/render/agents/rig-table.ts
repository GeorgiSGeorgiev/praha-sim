// The bodies of those who play a scene (core/acting/rig.ts) as a small texture the shader of the people reads: one row
// for each, eight texels wide. aPose.y says which row (pose 20).
import * as THREE from 'three';
import { RIG, type Rig } from '../../core/acting/rig';

export const POSE_RIG = 20;
const ROWS = 96;
const data = new Float32Array(ROWS * RIG);
const tex = new THREE.DataTexture(data, RIG / 4, ROWS, THREE.RGBAFormat, THREE.FloatType);
tex.magFilter = tex.minFilter = THREE.NearestFilter;
tex.needsUpdate = true;

export const RIG_TEX = { value: tex };
let n = 0;

export function beginRigs(): void {
  n = 0;
}
/** The row somebody has in this picture; −1: too many. */
export function addRig(r: Rig): number {
  if (n >= ROWS) return -1;
  data.set(r, n * RIG);
  tex.needsUpdate = true;
  return n++;
}
