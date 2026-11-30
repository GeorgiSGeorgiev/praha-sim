// Shared low-poly tree (trunk + crown) and its season-aware material. Per-instance data rides in
// instanceColor: r = brightness tint, g = flags / 8 (bit0 conifer, bit2 fruit tree), b = a seeded
// 0..1 value per tree. Conifers stay green all year. Broadleaf crowns are fresh green in spring
// (fruit trees blossom white or pink), deep green in summer, yellow, orange or rust in autumn, and
// bare in winter: a smaller grey-brown twig crown with see-through gaps.
import * as THREE from 'three';
import { seasonIndex, type Season } from '../../core/season';

const uSeason = { value: 2 };

export function setTreeSeason(s: Season): void {
  uSeason.value = seasonIndex(s);
}

let geometry: THREE.BufferGeometry | null = null;
let farGeometry: THREE.BufferGeometry | null = null;
let material: THREE.MeshLambertMaterial | null = null;
let depth: THREE.MeshDepthMaterial | null = null;

/** Concatenate parts, each painted with one vertex colour (trunk brown, crown green marker). */
function merge(parts: [THREE.BufferGeometry, [number, number, number]][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  for (const [g, rgb] of parts) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(...rgb);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

const TRUNK: [number, number, number] = [0.25, 0.18, 0.12];
const CROWN: [number, number, number] = [0.2, 0.33, 0.13];

/** Unit-height tree near the camera (open 5-sided trunk + icosahedron crown, 30 triangles). */
export function treeGeometry(): THREE.BufferGeometry {
  if (geometry) return geometry;
  const trunk = new THREE.CylinderGeometry(0.05, 0.07, 0.35, 5, 1, true)
    .translate(0, 0.175, 0)
    .toNonIndexed();
  const crown = new THREE.IcosahedronGeometry(0.5, 0)
    .scale(0.72, 0.7, 0.72)
    .translate(0, 0.63, 0)
    .toNonIndexed();
  geometry = merge([
    [trunk, TRUNK],
    [crown, CROWN],
  ]);
  return geometry;
}

/** The same tree for tiles away from the camera: 3-sided trunk + octahedron crown (14 triangles). */
export function treeGeometryFar(): THREE.BufferGeometry {
  if (farGeometry) return farGeometry;
  const trunk = new THREE.CylinderGeometry(0.06, 0.08, 0.35, 3, 1, true)
    .translate(0, 0.175, 0)
    .toNonIndexed();
  const crown = new THREE.OctahedronGeometry(0.5, 0)
    .scale(0.74, 0.72, 0.74)
    .translate(0, 0.63, 0)
    .toNonIndexed();
  farGeometry = merge([
    [trunk, TRUNK],
    [crown, CROWN],
  ]);
  return farGeometry;
}

const VERTEX_COLOR = /* glsl */ `
#include <color_vertex>
vTreeColor = color.xyz;
float treeTint = instanceColor.x;
float treeFlags = floor(instanceColor.y * 8.0 + 0.5);
float treeRnd = instanceColor.z;
bool conifer = mod(treeFlags, 2.0) > 0.5;
bool fruit = mod(floor(treeFlags / 4.0), 2.0) > 0.5;
bool crown = color.y > 0.25;
int season = int(uSeason + 0.5);
bool bare = crown && !conifer && season == 0;
vTwig = bare ? 1.0 : 0.0;
if (crown) {
  vec3 leaf;
  if (conifer) leaf = vec3(0.14, 0.33, 0.11);
  else if (season == 0) leaf = vec3(0.17, 0.14, 0.12); // bare twigs
  else if (season == 1) {
    leaf = vec3(0.30, 0.52, 0.13);
    if (fruit) leaf = treeRnd < 0.55 ? vec3(0.86, 0.84, 0.80) : vec3(0.86, 0.56, 0.66); // blossom
  } else if (season == 3) {
    if (treeRnd < 0.12) leaf = vec3(0.26, 0.34, 0.10); // still green
    else if (treeRnd < 0.45) leaf = vec3(0.74, 0.52, 0.07); // yellow
    else if (treeRnd < 0.78) leaf = vec3(0.72, 0.29, 0.05); // orange
    else leaf = vec3(0.44, 0.15, 0.05); // rust
  } else leaf = vec3(0.19, 0.33, 0.10);
  vTreeColor = leaf;
}
vTreeColor *= treeTint;
`;

const VERTEX_SHAPE = /* glsl */ `
#include <begin_vertex>
vTreeLocal = transformed;
if (bare) transformed = vec3(0.0, 0.63, 0.0) + (transformed - vec3(0.0, 0.63, 0.0)) * vec3(0.82, 0.9, 0.82);
`;

const FRAGMENT_TWIGS = /* glsl */ `
#include <clipping_planes_fragment>
if (vTwig > 0.5) {
  // see-through twig crown: fixed gaps in crown space, dropped once they are smaller than a pixel
  vec3 cell = floor(vTreeLocal * 15.0);
  float gap = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float px = length(fwidth(vTreeLocal * 15.0));
  if (gap < 0.45 * (1.0 - smoothstep(0.6, 1.2, px))) discard;
}
`;

/** One material for every tile's trees; the season is a shared uniform. */
export function treeMaterial(): THREE.MeshLambertMaterial {
  if (material) return material;
  material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (s) => {
    s.uniforms.uSeason = uSeason;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uSeason;\nvarying float vTwig;\nvarying vec3 vTreeLocal;\nvarying vec3 vTreeColor;',
      )
      .replace('#include <color_vertex>', VERTEX_COLOR)
      .replace('#include <begin_vertex>', VERTEX_SHAPE);
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vTwig;\nvarying vec3 vTreeLocal;\nvarying vec3 vTreeColor;',
      )
      .replace('#include <clipping_planes_fragment>', FRAGMENT_TWIGS)
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vTreeColor;');
  };
  material.customProgramCacheKey = () => 'praha-tree-v2';
  return material;
}

/** Shadow-map depth for trees: bare winter crowns cast no shadow, only their trunks do. */
export function treeDepthMaterial(): THREE.MeshDepthMaterial {
  if (depth) return depth;
  depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (s) => {
    s.uniforms.uSeason = uSeason;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSeason;\nattribute vec3 color;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING_COLOR
bool treeConifer = mod(floor(instanceColor.y * 8.0 + 0.5), 2.0) > 0.5;
if (uSeason < 0.5 && !treeConifer && color.y > 0.25) transformed = vec3(0.0, 0.3, 0.0);
#endif`,
      );
  };
  depth.customProgramCacheKey = () => 'praha-tree-depth-v1';
  return depth;
}
