// Where the ground is cut open to look into something below it: the ramps into car parks (garage-ramps.ts) and
// the stairs into the metro (props/stops.ts). The shaders of the ground, the roads and the low walls leave out
// what lies over the nearest ones; the openings fade in with the camera's distance.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';

export interface OpenCut {
  /** The top of the way down, and the unit direction down it. */
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Length and half width of the opening, and how far people and cars go on under cover (m). */
  len: number;
  half: number;
  cover: number;
  /** Height of the ground there. */
  y: number;
  /** Open nearer to the camera than this (m), fading in over the last `edge` of it. */
  far: number;
  edge: number;
}

/** Cut open at once, the nearest to the camera. */
const OPEN_N = 6;
/** One that the next nearest is about to replace fades out over this many metres. */
const SWAP_M = 15;

const A = { value: Array.from({ length: OPEN_N }, () => new THREE.Vector4(0, 0, 1, 0)) };
/** Length, half width, street height, share cut open (0: unused). */
const B = { value: Array.from({ length: OPEN_N }, () => new THREE.Vector4(0, 0, 0, 0)) };

export const GARAGE_UNIFORMS = { uGarA: A, uGarB: B };
export const GARAGE_DECL = /* glsl */ `
uniform vec4 uGarA[${OPEN_N}];
uniform vec4 uGarB[${OPEN_N}];
`;
/** The surface at world position `wp` (a vec3) is gone over an opening. */
export const garageDiscard = (wp: string): string => /* glsl */ `
for (int i = 0; i < ${OPEN_N}; i++) {
  vec4 ga = uGarA[i];
  vec4 gb = uGarB[i];
  if (gb.w <= 0.0) break;
  vec2 gr = ${wp}.xz - ga.xy;
  float gAlong = dot(gr, ga.zw);
  float gSide = abs(gr.y * ga.z - gr.x * ga.w);
  if (gAlong > 0.0 && gAlong < gb.x && gSide < gb.y && abs(${wp}.y - gb.z) < 4.0
    && ${FADE_NOISE_GLSL} < gb.w) discard;
}
`;

const groups = new Map<string, OpenCut[]>();
let all: OpenCut[] = [];
let dist = new Float64Array(0);
/** x, z, dx, dz, length with the covered way, half width (for the agent layer). */
let flat = new Float32Array(0);

/** The openings of one kind of thing (an empty list: none any more). */
export function setCuts(kind: string, list: OpenCut[]): void {
  groups.set(kind, list);
  all = [...groups.values()].flat();
  dist = new Float64Array(all.length);
  flat = Float32Array.from(all.flatMap((r) => [r.x, r.z, r.dx, r.dz, r.len + r.cover, r.half]));
}

/** Metres down the way below the ground that (x, z) lies on; NaN on none. */
export function onRamp(x: number, z: number): number {
  const a = flat;
  for (let o = 0; o < a.length; o += 6) {
    const rx = x - a[o]!;
    const rz = z - a[o + 1]!;
    const u = rx * a[o + 2]! + rz * a[o + 3]!;
    if (u < 0 || u > a[o + 4]!) continue;
    if (Math.abs(rz * a[o + 2]! - rx * a[o + 3]!) < a[o + 5]! + 0.5) return u;
  }
  return NaN;
}

const near = new Int32Array(OPEN_N + 1);

/** Cuts the ground open over the ones nearest to the camera (each frame). */
export function updateCuts(camera: THREE.Vector3): void {
  let n = 0;
  for (let i = 0; i < all.length; i++) {
    const r = all[i]!;
    const d = Math.hypot(r.x - camera.x, r.y - camera.y, r.z - camera.z);
    dist[i] = d;
    if (d >= r.far) continue;
    let k = Math.min(n, OPEN_N);
    if (n > OPEN_N && d >= dist[near[OPEN_N]!]!) continue;
    while (k > 0 && dist[near[k - 1]!]! > d) {
      near[k] = near[k - 1]!;
      k--;
    }
    near[k] = i;
    if (n <= OPEN_N) n++;
  }
  const next = n > OPEN_N ? dist[near[OPEN_N]!]! : Infinity;
  for (let k = 0; k < OPEN_N; k++) {
    const b = B.value[k]!;
    if (k >= n) {
      b.w = 0;
      continue;
    }
    const i = near[k]!;
    const r = all[i]!;
    const open = Math.min((r.far - dist[i]!) / r.edge, (next - dist[i]!) / SWAP_M, 1);
    A.value[k]!.set(r.x, r.z, r.dx, r.dz);
    // (never 0: the shader stops at the first one unused)
    b.set(r.len, r.half, r.y, Math.max(open, 1e-4));
  }
}
