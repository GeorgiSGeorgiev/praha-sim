// Shared low-poly tree (trunk + crown) and its season-aware material. Per-instance data rides in
// instanceColor: r = brightness tint, g = flags / 8 (bit0 conifer, bit2 fruit tree), b = a seeded
// 0..1 value per tree. Conifers stay green all year. Broadleaf crowns are fresh green in spring
// (fruit trees blossom white or pink), deep green in summer, yellow, orange or rust in autumn, and
// bare in winter: a smaller grey-brown twig crown with see-through gaps. Conifers are dark, slim cones.
import * as THREE from 'three';
import { seasonIndex, type Season } from '../../core/season';
import { FADE_FRAGMENT_DECL, type FadeUniform } from '../fade';
import { shared } from '../materials';

const uSeason = { value: 2 };
/** Tree draw distance (m): crowns dissolve over its outer 30 %, tiles beyond it hide their trees. */
export const uTreeRadius = { value: 2500 };
/** Per-tree distance band (m) over which the near model dissolves into the far one. */
export const TREE_SWAP: readonly [number, number] = [300, 450];

export function setTreeSeason(s: Season): void {
  uSeason.value = seasonIndex(s);
}

let geometry: THREE.BufferGeometry | null = null;
let farGeometry: THREE.BufferGeometry | null = null;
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
  if (conifer) leaf = treeRnd < 0.5 ? vec3(0.06, 0.17, 0.07) : vec3(0.08, 0.2, 0.09); // dark spruce and pine green
  else if (season == 0) leaf = vec3(0.24, 0.21, 0.19); // bare twigs, grey-brown
  else if (season == 1) {
    // fresh foliage in several greens, a few flowering trees (chestnut candles, ornamental cherries);
    // the fruit trees in IPR's data blossom white or pink
    if (treeRnd < 0.3) leaf = vec3(0.36, 0.58, 0.12); // lime green
    else if (treeRnd < 0.62) leaf = vec3(0.26, 0.50, 0.12); // fresh green
    else if (treeRnd < 0.86) leaf = vec3(0.44, 0.56, 0.14); // yellow-green
    else if (treeRnd < 0.94) leaf = vec3(0.62, 0.66, 0.46); // white-flowering, green showing through
    else leaf = vec3(0.70, 0.50, 0.52); // pink-flowering
    if (fruit) leaf = treeRnd < 0.55 ? vec3(0.86, 0.84, 0.80) : vec3(0.86, 0.56, 0.66); // blossom
  } else if (season == 3) {
    if (treeRnd < 0.16) leaf = vec3(0.26, 0.34, 0.10); // still green
    else if (treeRnd < 0.30) leaf = vec3(0.46, 0.46, 0.10); // turning, yellow-green
    else if (treeRnd < 0.58) leaf = vec3(0.70, 0.50, 0.08); // yellow
    else if (treeRnd < 0.78) leaf = vec3(0.62, 0.30, 0.06); // orange
    else leaf = vec3(0.40, 0.18, 0.07); // brown and rust
  } else leaf = vec3(0.19, 0.33, 0.10);
  vTreeColor = leaf;
}
vTreeColor *= treeTint;
// snow on the crowns (winter with snow): conifers hold more of it than bare twigs
if (uSnow > 0.0 && crown) vTreeColor = mix(vTreeColor, vec3(0.8, 0.82, 0.86), uSnow * (conifer ? 0.42 : 0.3));
`;

const VERTEX_SHAPE = /* glsl */ `
#include <begin_vertex>
if (crown && conifer) {
  // conifers are slim cones: the crown corners are pulled in with height and the foliage starts lower
  float ct = clamp((transformed.y - 0.28) / 0.7, 0.0, 1.0);
  transformed.xz *= mix(1.0, 0.06, ct);
  transformed.y = mix(0.18, 1.0, ct);
}
vTreeLocal = transformed;
if (crown) {
  // irregular silhouette: every crown corner moves in or out by a seeded amount per tree
  float j = fract(sin(dot(transformed, vec3(12.9898, 78.233, 37.719)) + treeRnd * 91.7) * 43758.5453);
  vec3 c = vec3(0.0, 0.63, 0.0);
  transformed = c + (transformed - c) * (0.84 + 0.32 * j);
}
vec4 treeRoot = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float treeDist = distance(treeRoot.xyz, cameraPosition);
// a long band (half the tree distance): the crowns thin out gradually onto the canopy-coloured ground
vTreeFade = 1.0 - smoothstep(0.5 * uTreeRadius, uTreeRadius, treeDist);
// near model -> far model: 0 near, 1 far, dissolved per tree with complementary dither (TREE_SWAP)
vTreeSwap = smoothstep(${TREE_SWAP[0].toFixed(1)}, ${TREE_SWAP[1].toFixed(1)}, treeDist);
if (bare) transformed = vec3(0.0, 0.63, 0.0) + (transformed - vec3(0.0, 0.63, 0.0)) * vec3(0.82, 0.9, 0.82);
// a tree whose every pixel the fragment stage would discard (outside its swap band, or faded out
// past the tree distance) collapses to a point: no triangles to rasterise, the same picture
#ifdef TREE_NEAR
if (vTreeSwap >= 1.0 || vTreeFade <= 0.0) transformed = vec3(0.0);
#else
if (vTreeSwap <= 0.0 || vTreeFade <= 0.0) transformed = vec3(0.0);
#endif
`;

const FRAGMENT_TWIGS = /* glsl */ `
#include <clipping_planes_fragment>
// far trees dissolve (ordered noise), so the draw distance has no edge; the near and far models
// share the pixels of the swap band; the whole tile cross-fades when it changes LOD
float treeN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
if (vTreeFade < 0.999 && vTreeFade <= treeN) discard;
#ifdef TREE_NEAR
if (treeN >= 1.0 - vTreeSwap) discard;
#else
if (treeN < 1.0 - vTreeSwap) discard;
#endif
if (fadeDiscard()) discard;
if (vTwig > 0.5) {
  // see-through twig crown: fixed gaps in crown space, dropped once they are smaller than a pixel
  vec3 cell = floor(vTreeLocal * 15.0);
  float gap = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float px = length(fwidth(vTreeLocal * 15.0));
  if (gap < 0.45 * (1.0 - smoothstep(0.6, 1.2, px))) discard;
}
`;

/**
 * Tree material for one tile and model: `near` for the full model, otherwise the far one. Programs
 * are shared (two variants); the instance only carries the tile's fade uniform.
 */
export function treeMaterial(near: boolean, uFade: FadeUniform): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (near) material.defines = { TREE_NEAR: '' };
  material.onBeforeCompile = (s) => {
    s.uniforms.uSeason = uSeason;
    s.uniforms.uTreeRadius = uTreeRadius;
    s.uniforms.uFade = uFade;
    s.uniforms.uSnow = shared.uSnow;
    const vary = `varying float vTwig;
varying vec3 vTreeLocal;
varying vec3 vTreeColor;
varying float vTreeFade;
varying float vTreeSwap;`;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uSeason;
uniform float uTreeRadius;
uniform float uSnow;
${vary}`,
      )
      .replace('#include <color_vertex>', VERTEX_COLOR)
      .replace('#include <begin_vertex>', VERTEX_SHAPE);
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${FADE_FRAGMENT_DECL}
${vary}`,
      )
      .replace('#include <clipping_planes_fragment>', FRAGMENT_TWIGS)
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vTreeColor;');
  };
  material.customProgramCacheKey = () => (near ? 'praha-tree-v6-near' : 'praha-tree-v6-far');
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
