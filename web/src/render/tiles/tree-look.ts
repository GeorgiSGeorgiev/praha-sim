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

/** The band (m) over which the finest model dissolves into the near one. */
export const TREE_FINE: readonly [number, number] = [75, 110];
/** Trees within this far of the eye cast the shadow of the near model, the others that of the far one. */
const SHADOW_M = 220;
/** The eye, for the shadow passes (they have the light's own camera). */
export const uTreeEye = { value: new THREE.Vector3() };
/** While somebody is followed: leaves and trunks nearer to the camera than this (m) dissolve; 0: none. */
export const uTreeClear = { value: 0 };

/**
 * The shape of one tree: lobes of its own on the crown (`seed`), a slim cone for conifers, thin and small
 * while the leaves come or go, nothing where a part is not shown. Shared by the picture and its shadow.
 */
/** A pruned street tree's crown starts this high (m), above lorries and buses (pipeline pack/street_trees.py). */
export const RAISED_M = 4;
/** … which is so much of the height in the models here. */
const CROWN_LOW = 0.27;

const SHAPE_GLSL = /* glsl */ `
/** The trunk drawn out and the crown pressed together above it: \`high\` is the tree's height (m). */
float treeRaise(float y, float high) {
  float low = clamp(${RAISED_M.toFixed(1)} / high, ${CROWN_LOW}, 0.62);
  return y < ${CROWN_LOW} ? y * low / ${CROWN_LOW} : low + (y - ${CROWN_LOW}) * (1.0 - low) / ${(1 - CROWN_LOW).toFixed(2)};
}
vec3 treeShape(vec3 p, float part, float seed, bool conifer, float leaves) {
  bool isCrown = part > 0.25;
  if (isCrown) {
    if (leaves < 0.02) return vec3(0.0);
    vec3 c = vec3(0.0, 0.63, 0.0);
#ifdef TREE_NEAR
    vec3 d = normalize(p - c);
    float a = seed * 6.2831853;
    float lobes = sin(d.x * 3.7 + a) * sin(d.y * 3.3 + a * 1.7 + 1.0) * sin(d.z * 4.0 + a * 2.3 + 2.0);
    float small = sin(d.x * 7.3 + a * 3.1) * sin(d.y * 6.7 + a) * sin(d.z * 7.9 + a * 1.3);
    float r = 1.0 + (conifer ? 0.05 : 0.3) * lobes + 0.1 * small;
    p = c + (p - c) * r;
#endif
    if (conifer) {
      // conifers are slim cones: the crown is pulled in with height, in tiers, and the foliage starts lower
      float ct = clamp((p.y - 0.28) / 0.7, 0.0, 1.0);
      p.xz *= mix(1.12, 0.05, ct);
#ifdef TREE_NEAR
      p.xz *= 1.0 + 0.16 * (fract(ct * 5.0 + seed) - 0.5);
#endif
      p.y = mix(0.16, 1.0, ct);
    }
#ifdef TREE_NEAR
    return c + (p - c) * mix(0.72, 1.0, leaves); // buds and thin foliage sit close to the twigs
#else
    // irregular silhouette: every crown corner moves in or out by a seeded amount per tree
    float j = fract(sin(dot(p, vec3(12.9898, 78.233, 37.719)) + seed * 91.7) * 43758.5453);
    return c + (p - c) * (0.88 + 0.24 * j) * mix(vec3(0.8, 0.88, 0.8), vec3(1.0), leaves);
#endif
  }
#ifdef TREE_NEAR
  if (part < 0.05) {
    // limbs and twigs: broadleaf trees without all their leaves
    if (conifer || leaves > 0.97) return vec3(0.0);
    float ta = seed * 6.2831853;
    p.xz = mat2(cos(ta), sin(ta), -sin(ta), cos(ta)) * p.xz;
  }
#endif
  return p;
}
`;

/** The day of the year the leaves are at (fractional). */
export function setTreeDay(day: number): void {
  uLeafDay.value = day;
  setBareTrees(twigsOn(day));
}

let farGeometry: THREE.BufferGeometry | null = null;
const depth: { near?: THREE.MeshDepthMaterial; far?: THREE.MeshDepthMaterial } = {};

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
vThin = crown ? 1.0 - leaves : 0.0;
vCrown = crown ? 1.0 : 0.0;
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
    // the first leaves are small, bright and yellowish
    leaf = mix(leaf, vec3(0.46, 0.55, 0.17), 0.55 * year.y * (1.0 - year.w) * (1.0 - smoothstep(0.35, 1.0, leaves)));
#ifndef TREE_NEAR
    leaf = mix(vec3(0.25, 0.21, 0.18), leaf, smoothstep(0.0, 0.6, leaves)); // bare twigs, grey-brown
#endif
  }
  // light through the top of the crown, shade towards its foot
  leaf *= mix(0.72, 1.14, smoothstep(0.32, 0.92, position.y));
#ifdef TREE_NEAR
  leaf *= color.x; // darker between the clumps
#endif
  vTreeColor = leaf;
}
vTreeColor *= treeTint;
// snow on the crowns (winter with snow): conifers hold more of it than bare twigs
if (uSnow > 0.0 && crown) vTreeColor = mix(vTreeColor, vec3(0.8, 0.82, 0.86), uSnow * (conifer ? 0.42 : 0.3));
`;

const VERTEX_SHAPE = /* glsl */ `
#include <begin_vertex>
vTreeLocal = transformed;
transformed = treeShape(transformed, color.y, treeRnd, conifer, leaves);
if (mod(floor(treeFlags / 8.0), 2.0) > 0.5) transformed.y = treeRaise(transformed.y, instanceMatrix[1][1]);
vec4 treeRoot = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float treeDist = distance(treeRoot.xyz, cameraPosition);
// a long band (half the tree distance): the crowns thin out gradually onto the canopy-coloured ground
vTreeFade = 1.0 - smoothstep(0.5 * uTreeRadius, uTreeRadius, treeDist);
// near model -> far model: 0 near, 1 far, dissolved per tree with complementary dither (TREE_SWAP)
vTreeFine = smoothstep(${TREE_FINE[0].toFixed(1)}, ${TREE_FINE[1].toFixed(1)}, treeDist);
vTreeSwap = smoothstep(${TREE_SWAP[0].toFixed(1)}, ${TREE_SWAP[1].toFixed(1)}, treeDist);
#ifdef TREE_NEAR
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
#ifdef TREE_LEAVES
if (vTreeFine >= 1.0 || vTreeFade <= 0.0) transformed = vec3(0.0);
#elif defined(TREE_NEAR)
if (vTreeFine <= 0.0 || vTreeSwap >= 1.0 || vTreeFade <= 0.0) transformed = vec3(0.0);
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
if (uTreeClear > 0.0 && smoothstep(0.6 * uTreeClear, uTreeClear, length(vViewPosition)) <= treeN) discard;
#ifdef TREE_LEAVES
if (treeN >= 1.0 - vTreeFine) discard;
#elif defined(TREE_NEAR)
if (treeN < 1.0 - vTreeFine || treeN >= 1.0 - vTreeSwap) discard;
#else
if (treeN < 1.0 - vTreeSwap) discard;
#endif
if (fadeDiscard()) discard;
#ifdef TREE_NEAR
// a leafy outline: where the crown turns away from the eye it opens in clumps the size of a branch's end
float leafy = vCrown * (1.0 - smoothstep(120.0, 260.0, length(vViewPosition)));
if (leafy > 0.0) {
  float rim = abs(dot(normalize(vNormal), normalize(vViewPosition)));
  if (rim < 0.34 * leafy * treeNoise(vTreeLocal * 44.0)) discard;
}
#endif
if (vThin > 0.0) {
#ifdef TREE_NEAR
  // buds: round leaves that open on their twigs and grow until they touch, a green haze first (holes torn
  // into a full crown looked like rot, user 2026-12-24). In autumn the same leaves get fewer and smaller.
  vec3 q = vTreeLocal * 62.0;
  vec3 cell = floor(q);
  float r = 1.3 * (1.0 - vThin) - 0.35 * tHash(cell);
  vec3 at = fract(q) - 0.5 - 0.28 * (vec3(tHash(cell + 3.1), tHash(cell + 7.7), tHash(cell + 11.3)) - 0.5);
  float small = smoothstep(0.35, 0.9, max(length(dFdx(q)), length(dFdy(q)))); // under a pixel: an even haze
  if (small < 1.0 && length(at) > r + 0.45 * small) discard;
  if (small > 0.0 && treeN * small > 1.15 - vThin) discard;
#else
  // a bare crown from afar: every other pixel, so the ground shows through the twigs
  if (mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 0.5 && treeN < vThin) discard;
#endif
}
`;

const NOISE_GLSL = /* glsl */ `
float tHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float treeNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(tHash(i), tHash(i + vec3(1, 0, 0)), f.x), mix(tHash(i + vec3(0, 1, 0)), tHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(tHash(i + vec3(0, 0, 1)), tHash(i + vec3(1, 0, 1)), f.x), mix(tHash(i + vec3(0, 1, 1)), tHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;

/** Light and shade among the leaves; fades to its mean where it would only shimmer. */
const FRAGMENT_LEAVES = /* glsl */ `
diffuseColor.rgb *= vTreeColor;
if (leafy > 0.0) {
  float l = treeNoise(vTreeLocal * 26.0) * 0.55 + treeNoise(vTreeLocal * 71.0) * 0.45;
  diffuseColor.rgb *= 1.0 + leafy * 0.75 * (l - 0.5);
}
`;

/**
 * Tree material for one tile and model: the finest, the near or the far one. Programs
 * are shared (three variants); the instance only carries the tile's fade uniform.
 */
export function treeMaterial(kind: 'fine' | 'near' | 'far', uFade: FadeUniform): THREE.MeshLambertMaterial {
  const near = kind !== 'far';
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: near ? THREE.DoubleSide : THREE.FrontSide, // twigs are single flat blades
  });
  if (near) material.defines = kind === 'fine' ? { TREE_NEAR: '', TREE_LEAVES: '' } : { TREE_NEAR: '' };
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
varying float vTreeSwap;
varying float vTreeFine;
varying float vCrown;`;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${LEAF_GLSL}
uniform float uTreeRadius;
uniform vec2 uTreeWind;
uniform float uSnow;
${vary}
${SHAPE_GLSL}`,
      )
      .replace('#include <color_vertex>', VERTEX_COLOR)
      .replace('#include <begin_vertex>', VERTEX_SHAPE);
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${FADE_FRAGMENT_DECL}
uniform float uTreeClear;
${vary}
${near ? NOISE_GLSL : ''}`,
      )
      .replace('#include <clipping_planes_fragment>', FRAGMENT_TWIGS)
      .replace('#include <color_fragment>', near ? FRAGMENT_LEAVES : 'diffuseColor.rgb *= vTreeColor;');
  };
  material.customProgramCacheKey = () => `praha-tree-v13-${kind}`;
  return material;
}

/** Shadow-map depth for trees: the same shapes; from afar a bare crown casts none, only its trunk. */
export function treeDepthMaterial(near: boolean): THREE.MeshDepthMaterial {
  const made = depth[near ? 'near' : 'far'];
  if (made) return made;
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  if (near) m.defines = { TREE_NEAR: '' };
  m.onBeforeCompile = (s) => {
    s.uniforms.uLeafDay = uLeafDay;
    s.uniforms.uTreeEye = uTreeEye;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n${LEAF_GLSL}\n${SHAPE_GLSL}\nattribute vec3 color;\nuniform vec3 uTreeEye;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING_COLOR
bool treeConifer = mod(floor(instanceColor.y * 8.0 + 0.5), 2.0) > 0.5;
float treeLeaves = treeConifer ? 1.0 : leafYear(instanceColor.z).x;
if (color.y > 0.25 && treeLeaves < 0.5) transformed = vec3(0.0, 0.3, 0.0);
else transformed = treeShape(transformed, color.y, instanceColor.z, treeConifer, treeLeaves);
if (instanceColor.y * 8.0 > 7.5) transformed.y = treeRaise(transformed.y, instanceMatrix[1][1]);
bool treeClose = distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, uTreeEye) < ${SHADOW_M.toFixed(1)};
if (treeClose != ${near}) transformed = vec3(0.0);
#endif`,
      );
  };
  m.customProgramCacheKey = () => `praha-tree-depth-v4-${near ? 'near' : 'far'}`;
  depth[near ? 'near' : 'far'] = m;
  return m;
}
