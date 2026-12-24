// Shared low-poly tree (trunk + crown) and its season-aware material. Per-instance data rides in
// instanceColor: r = brightness tint, g = flags / 8 (bit0 conifer, bit2 fruit tree), b = a seeded
// 0..1 value per tree. Conifers stay green all year. Broadleaf trees follow the day of the year, each a
// little early or late (weather-look.ts leafYear): fresh green in spring (fruit trees blossom white or
// pink), deep green in summer, yellow, orange or rust in autumn, thinning out, and bare in winter: limbs and twigs near the camera (tree-shape.ts), a smaller half-transparent crown
// from afar. Conifers are dark, slim cones.
import * as THREE from 'three';
import { FADE_FRAGMENT_DECL, type FadeUniform } from '../fade';
import { shared } from '../materials';
import { LEAF_GLSL, twigsOn, uLeafDay } from '../weather-look';
import { CROWN, mergeParts, setBareTrees, TRUNK } from './tree-shape';

export { treeGeometry } from './tree-shape';

/** Tree draw distance (m): crowns dissolve over its outer 30 %, tiles beyond it hide their trees. */
export const uTreeRadius = { value: 2500 };
/** x: how far the wind bends a tree at its top (share of its height), y: the phase of its sway. */
export const uTreeWind = { value: new THREE.Vector2() };

/** The wind (m/s) bends the near trees and rocks them, a gust at a time (sizes: estimates). `still`: no motion. */
export function blowTrees(wind: number, dt: number, still: boolean): void {
  const w = uTreeWind.value;
  const to = still ? 0 : Math.min(0.11, 0.007 * Math.max(0, wind - 1));
  w.x += (to - w.x) * (1 - Math.exp(-dt));
  w.y = (w.y + dt * (1.1 + 0.08 * Math.min(wind, 20))) % 628.3185;
}
/** Per-tree distance band (m) over which the near model dissolves into the far one. */
export const TREE_SWAP: readonly [number, number] = [300, 450];

/** The day of the year the leaves are at (fractional). */
export function setTreeDay(day: number): void {
  uLeafDay.value = day;
  setBareTrees(twigsOn(day));
}

let farGeometry: THREE.BufferGeometry | null = null;
let depth: THREE.MeshDepthMaterial | null = null;

/** The same tree for tiles away from the camera: 3-sided trunk + octahedron crown (14 triangles). */
export function treeGeometryFar(): THREE.BufferGeometry {
  if (farGeometry) return farGeometry;
  const trunk = new THREE.CylinderGeometry(0.026, 0.038, 0.4, 3, 1, true).translate(0, 0.2, 0).toNonIndexed();
  const crown = new THREE.OctahedronGeometry(0.5, 0)
    .scale(0.74, 0.72, 0.74)
    .translate(0, 0.63, 0)
    .toNonIndexed();
  farGeometry = mergeParts([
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
vec4 year = leafYear(treeRnd);
float leaves = conifer ? 1.0 : year.x;
bool bare = crown && leaves < 0.02;
vThin = crown ? 1.0 - leaves : 0.0;
bool twig = color.y < 0.05; // limbs and twigs of the near model: broadleaf trees without all their leaves
if (twig) vTreeColor = vec3(0.15, 0.125, 0.105);
if (crown) {
  vec3 leaf;
  if (conifer) leaf = treeRnd < 0.5 ? vec3(0.06, 0.17, 0.07) : vec3(0.08, 0.2, 0.09); // dark spruce and pine green
  else {
    leaf = vec3(0.19, 0.33, 0.10);
    // fresh foliage in several greens; a few trees flower (chestnut candles, ornamental cherries), and the
    // fruit trees in IPR's data blossom white or pink
    vec3 fresh = treeRnd < 0.3 ? vec3(0.31, 0.47, 0.13) : treeRnd < 0.62 ? vec3(0.23, 0.42, 0.12) : vec3(0.38, 0.46, 0.14);
    leaf = mix(leaf, fresh, year.y);
    // each tree turns to its own colour: some stay green, others go yellow, orange or rust
    vec3 turned = treeRnd < 0.16 ? vec3(0.26, 0.34, 0.10) : treeRnd < 0.30 ? vec3(0.46, 0.46, 0.10)
      : treeRnd < 0.58 ? vec3(0.62, 0.42, 0.08) : treeRnd < 0.78 ? vec3(0.55, 0.26, 0.06) : vec3(0.40, 0.18, 0.07);
    leaf = mix(leaf, turned, year.z);
    vec3 flower = fruit ? (treeRnd < 0.55 ? vec3(0.86, 0.84, 0.80) : vec3(0.86, 0.56, 0.66))
      : treeRnd < 0.94 ? vec3(0.62, 0.66, 0.46) : vec3(0.70, 0.50, 0.52);
    if (fruit || treeRnd > 0.86) leaf = mix(leaf, flower, year.w);
#ifndef TREE_NEAR
    leaf = mix(vec3(0.25, 0.21, 0.18), leaf, smoothstep(0.0, 0.6, leaves)); // bare twigs, grey-brown
#endif
  }
  // light through the top of the crown, shade towards its foot
  leaf *= mix(0.72, 1.14, smoothstep(0.32, 0.92, position.y));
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
  transformed = c + (transformed - c) * (0.88 + 0.24 * j);
#ifdef TREE_NEAR
  transformed = c + (transformed - c) * mix(0.72, 1.0, leaves); // buds and thin foliage sit close to the twigs
#else
  transformed = c + (transformed - c) * mix(vec3(0.8, 0.88, 0.8), vec3(1.0), leaves);
#endif
}
vec4 treeRoot = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float treeDist = distance(treeRoot.xyz, cameraPosition);
// a long band (half the tree distance): the crowns thin out gradually onto the canopy-coloured ground
vTreeFade = 1.0 - smoothstep(0.5 * uTreeRadius, uTreeRadius, treeDist);
// near model -> far model: 0 near, 1 far, dissolved per tree with complementary dither (TREE_SWAP)
vTreeSwap = smoothstep(${TREE_SWAP[0].toFixed(1)}, ${TREE_SWAP[1].toFixed(1)}, treeDist);
#ifdef TREE_NEAR
// the near model shows its limbs and twigs instead of a crown
if (bare || (twig && (conifer || leaves > 0.97))) transformed = vec3(0.0);
else if (twig) {
  float ta = treeRnd * 6.2831853;
  transformed.xz = mat2(cos(ta), sin(ta), -sin(ta), cos(ta)) * transformed.xz;
}
if (uTreeWind.x > 0.0) {
  // the west wind: every tree leans a little and rocks in its own time, gusts run through the rows
  float p = uTreeWind.y + treeRnd * 6.283;
  float gust = 0.35 + 0.5 * sin(p) + 0.35 * sin(uTreeWind.y * 0.4 - 0.045 * treeRoot.x);
  vec3 lee = normalize(vec3(1.0, 0.0, 0.3) * mat3(instanceMatrix));
  transformed.xz += lee.xz * uTreeWind.x * gust * transformed.y * transformed.y;
}
#endif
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
if (vThin > 0.0) {
#ifdef TREE_NEAR
  // foliage comes and goes in small clumps that stay where they are on the tree
  vec3 clump = floor(vTreeLocal * 26.0);
  if (fract(sin(dot(clump, vec3(12.9898, 78.233, 37.719))) * 43758.5453) < vThin) discard;
#else
  // a bare crown from afar: every other pixel, so the ground shows through the twigs
  if (mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 0.5 && treeN < vThin) discard;
#endif
}
`;

/**
 * Tree material for one tile and model: `near` for the full model, otherwise the far one. Programs
 * are shared (two variants); the instance only carries the tile's fade uniform.
 */
export function treeMaterial(near: boolean, uFade: FadeUniform): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: near ? THREE.DoubleSide : THREE.FrontSide, // twigs are single flat blades
  });
  if (near) material.defines = { TREE_NEAR: '' };
  material.onBeforeCompile = (s) => {
    s.uniforms.uLeafDay = uLeafDay;
    s.uniforms.uTreeRadius = uTreeRadius;
    s.uniforms.uTreeWind = uTreeWind;
    s.uniforms.uFade = uFade;
    s.uniforms.uSnow = shared.uSnow;
    const vary = `varying float vThin;
varying vec3 vTreeLocal;
varying vec3 vTreeColor;
varying float vTreeFade;
varying float vTreeSwap;`;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${LEAF_GLSL}
uniform float uTreeRadius;
uniform vec2 uTreeWind;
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
  material.customProgramCacheKey = () => (near ? 'praha-tree-v9-near' : 'praha-tree-v9-far');
  return material;
}

/** Shadow-map depth for trees: bare winter crowns cast no shadow, only their trunks do. */
export function treeDepthMaterial(): THREE.MeshDepthMaterial {
  if (depth) return depth;
  depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (s) => {
    s.uniforms.uLeafDay = uLeafDay;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${LEAF_GLSL}\nattribute vec3 color;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING_COLOR
bool treeConifer = mod(floor(instanceColor.y * 8.0 + 0.5), 2.0) > 0.5;
if (!treeConifer && color.y > 0.25 && leafYear(instanceColor.z).x < 0.5) transformed = vec3(0.0, 0.3, 0.0);
#endif`,
      );
  };
  depth.customProgramCacheKey = () => 'praha-tree-depth-v2';
  return depth;
}
