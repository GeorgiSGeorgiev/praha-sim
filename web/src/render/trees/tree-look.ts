// The materials of the trees: the model right before the camera, the simpler one behind it, and the cards of the far
// trees (tree-models.ts). Per-instance data rides in instanceColor: r = brightness tint, g = the flag byte (kinds.ts:
// kind, estimated, pruned), b = a seeded 0..1 value per tree. Each kind has its own year (weather-look.ts leafYearAt):
// leaves open and fall one by one, turn one by one, and evergreens keep theirs.
import * as THREE from 'three';
import { FADE_FRAGMENT_DECL, type FadeUniform } from '../fade';
import { shared } from '../materials';
import { LEAF_GLSL, uLeafDay } from '../weather-look';
import { TREE_KIND, TREE_PRUNED } from './kinds';
import {
  LEAF_ALPHA_GLSL,
  TREE_BARE_GLSL,
  TREE_CARD_GLSL,
  TREE_PICS,
  TREE_READ_GLSL,
  treeRow,
  treeUniforms,
  VIEWS,
} from './tree-models';

export type TreeModel = 'fine' | 'mid' | 'low' | 'far';

/** Tree draw distance (m): trees sink away one by one over its outer part, tiles beyond it hide theirs. */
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

/**
 * Where one model gives way to the next (m): each tree has its own place in the range and dissolves within a few
 * metres of it, so that hardly any tree is ever seen half dissolved (dotted trees, user 2026-12-29).
 */
export const TREE_FINE: readonly [number, number] = [70, 100];
export const TREE_LOW: readonly [number, number] = [120, 170];
export const TREE_SWAP: readonly [number, number] = [230, 290];
const SWAP_M = 12;
/**
 * Trees within about this far of the eye cast the shadow of the middle model, the others that of their card, which has
 * the same outline. Each changes over at its own distance, a sixth nearer or further (SHADOW_FAR at most).
 */
const SHADOW_M = 130;
export const SHADOW_FAR = SHADOW_M * 1.17;
/** The eye, for the shadow passes (they have the light's own camera). */
export const uTreeEye = { value: new THREE.Vector3() };
/** While somebody is followed: leaves and trunks nearer to the camera than this (m) dissolve; 0: none. */
export const uTreeClear = { value: 0 };

/** The day of the year the leaves are at (fractional). */
export function setTreeDay(day: number): void {
  uLeafDay.value = day;
}

/** A pruned street tree's crown starts this high (m), above lorries and buses (pipeline pack/street_trees.py). */
export const RAISED_M = 4;

const INSTANCE_GLSL = /* glsl */ `
/** The start of a pruned tree's crown (share of its height \`high\`, m). */
float treeLow(float bole, float high) { return clamp(${RAISED_M.toFixed(1)} / high, bole, 0.62); }
#define TREE_FLAGS int(instanceColor.y + 0.5)
#define TREE_KIND_OF (TREE_FLAGS & ${TREE_KIND})
#define TREE_IS_PRUNED ((TREE_FLAGS & ${TREE_PRUNED}) != 0)
`;

const VARY = /* glsl */ `
flat varying vec4 vLeaf;   // leaf colour, how much of the leaves is out
flat varying vec4 vTurn;   // the colour it turns to, how far it has turned
flat varying vec4 vFlower; // blossom colour, share of the crown
flat varying vec4 vBark;   // bark colour, tint
flat varying vec4 vGo;     // dissolve: into the finer model, into the coarser one; -; snow
`;

/** The tree's colours today. */
const COLOURS = /* glsl */ `
int tKind = TREE_KIND_OF;
float tRnd = instanceColor.z;
vec4 tK = treeKind(tKind, 0);
vec4 year = leafYearAt(tRnd, tK.w);
bool evergreen = tK.z > 0.5;
{
  vec4 leaf = treeKind(tKind, 1);
  vec3 fresh = treeKind(tKind, 2).rgb;
  float own = fract(tRnd * 13.7);
  // no two trees of a kind are the same green
  vec3 shade = mix(vec3(0.86, 0.92, 0.9), vec3(1.16, 1.07, 0.95), own);
  vLeaf = vec4(mix(leaf.rgb, fresh, evergreen ? 0.55 * year.y * year.x : year.y) * shade, evergreen ? 1.0 : year.x);
  vTurn = vec4(mix(treeKind(tKind, 3).rgb, treeKind(tKind, 4).rgb, own), evergreen ? 0.0 : year.z);
  vFlower = vec4(treeKind(tKind, 5).rgb, evergreen ? 0.0 : leaf.w * year.w);
  vBark = vec4(treeKind(tKind, 6).rgb, instanceColor.x);
}
`;

/** Where a tree changes over from one model to the next, at its own place in the range. */
const swapAt = ([from, to]: readonly [number, number]): string =>
  `${from.toFixed(1)} + tRnd * ${(to - from - SWAP_M).toFixed(1)}`;

/** The bands of a model: where the finer one ends, where the coarser one begins. */
const bandsOf = (kind: TreeModel) =>
  ({ fine: [TREE_FINE, TREE_LOW], mid: [TREE_FINE, TREE_LOW], low: [TREE_LOW, TREE_SWAP], far: [TREE_LOW, TREE_SWAP] })[kind]; // prettier-ignore

const distances = (kind: TreeModel): string => /* glsl */ `
vec4 treeRoot = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float treeDist = distance(treeRoot.xyz, cameraPosition);
float tFine = ${swapAt(bandsOf(kind)[0]!)};
float tFar = ${swapAt(bandsOf(kind)[1]!)};
vGo = vec4(smoothstep(tFine, tFine + ${SWAP_M.toFixed(1)}, treeDist), smoothstep(tFar, tFar + ${SWAP_M.toFixed(1)}, treeDist), 0.0, uSnow);
`;

/** Corner of the model, pruned and moved by the wind. \`c0\`, \`c1\`: its texels. */
const place = (leaves: string): string => /* glsl */ `
vec3 transformed = c0.xyz;
bareCard(TREE_KIND_OF, position.x, ${leaves}, transformed, vCard);
if (TREE_IS_PRUNED) {
  float low = treeLow(tK.y, instanceMatrix[1][1]);
  transformed.y = transformed.y < tK.y ? transformed.y * low / tK.y : low + (transformed.y - tK.y) * (1.0 - low) / (1.0 - tK.y);
}
`;

const modelVertex = (kind: TreeModel): string => /* glsl */ `
${place('max(vLeaf.w, vFlower.w)')}
${distances(kind)}
if (uTreeWind.x > 0.0) {
  // the west wind: every tree leans a little and rocks in its own time, gusts run through the rows
  float p = uTreeWind.y + tRnd * 6.283;
  float gust = 0.35 + 0.5 * sin(p) + 0.35 * sin(uTreeWind.y * 0.4 - 0.045 * treeRoot.x);
  vec3 lee = normalize(vec3(1.0, 0.0, 0.3) * mat3(instanceMatrix));
  transformed.xz += lee.xz * uTreeWind.x * gust * transformed.y * transformed.y;
  // and the leaves flutter, each spray by itself
  if (vCard.z > -0.5) transformed += c1.xyz * uTreeWind.x * 0.07 * sin(uTreeWind.y * 5.3 + vLit.y * 71.0 + tRnd * 40.0) * (0.4 + vCard.y);
}
${kind === 'fine' ? 'if (vCard.z > -0.5 && !sprayHere(vLit.y * 64.0, max(vLeaf.w, vFlower.w))) transformed = vec3(0.0);' : ''}
#if TREE_ROW == 0
if (vGo.x >= 1.0) transformed = vec3(0.0);
#else
if (vGo.x <= 0.0 || vGo.y >= 1.0) transformed = vec3(0.0);
#endif
`;

/** Which leaves are out, and whether this pixel is leaf, twig or nothing. */
const LEAF_PIXEL = /* glsl */ `
float tOut = max(vLeaf.w, vFlower.w);
bool tLeaf = false;
vec4 tTex = vec4(0.0, 0.0, 1.0, 0.0);
if (vCard.z > -0.5) {
  tTex = texture(uLeafSheet, vCard);
  float keep = leafKeep(vCard.xy);
  float a = tOut < 0.01 ? 0.0 : tTex.r * keep * smoothstep(tTex.a - 0.05, tTex.a + 0.03, tOut * 1.1);
  // right before the eye a leaf of the picture is a hand of small leaves itself
  float tNear = 1.0 - smoothstep(14.0, 38.0, length(vViewPosition));
  if (tNear > 0.0 && a > 0.0) {
    vec2 q = vCard.xy * 3.7 + vLit.y * 5.3;
    vec4 small = textureGrad(uLeafSheet, vec3(fract(q), vCard.z), dFdx(q), dFdy(q));
    a *= mix(1.0, smoothstep(0.1, 0.45, small.r), tNear);
    tTex.b = mix(tTex.b, small.b, 0.55 * tNear);
    tTex.a = mix(tTex.a, small.a, 0.7 * tNear);
  }
  // (the lighter models have fewer twigs: each is drawn thicker, so that a bare wood stays as dense)
  if (max(a, tTex.g * keep * TWIGS) < 0.5) discard;
  tLeaf = a >= 0.5;
}
`;

const DITHER = /* glsl */ `
float treeN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
if (uTreeClear > 0.0 && smoothstep(0.6 * uTreeClear, uTreeClear, length(vViewPosition)) <= treeN) discard;
if (fadeDiscard()) discard;
`;

const MODEL_DISCARD = /* glsl */ `
#include <clipping_planes_fragment>
${DITHER}
// one model gives way to the next spray by spray (no dots): the new sprays come first, then the old ones go
float tSpray = vCard.z > -0.5 ? fract(vLit.y * 64.0 * 0.6180339 + vCard.z * 0.37) : 0.5;
#if TREE_ROW == 0
if (tSpray < vGo.x * 2.0 - 1.0) discard;
#else
if (tSpray >= vGo.x * 2.0 || tSpray < vGo.y * 2.0 - 1.0) discard;
#endif
${LEAF_PIXEL}
`;

const MODEL_COLOUR = /* glsl */ `
{
  vec3 c = vBark.rgb * (0.8 + 0.4 * fract(sin(dot(floor(vTreeAt * vec3(40.0, 14.0, 40.0)), vec3(12.99, 78.23, 37.72))) * 43758.55));
  if (tLeaf) {
    // each leaf turns and each blossom opens on its own day
    float own = fract(tTex.a * 3.7 + vLit.y * 5.1);
    c = mix(vLeaf.rgb, vTurn.rgb, smoothstep(own - 0.25, own + 0.25, vTurn.w * 1.5 - 0.25));
    c *= 0.86 + 0.28 * own;
    if (vFlower.w > 0.0 && fract(own * 5.3 + tTex.a) < vFlower.w) c = vFlower.rgb;
    c *= mix(0.6, 1.22, tTex.b);
  }
  c *= (0.42 + 0.8 * vLit.x) * vBark.w;
  if (vGo.w > 0.0) c = mix(c, vec3(0.8, 0.82, 0.86), vGo.w * smoothstep(0.1, 0.8, vUp) * (tLeaf ? 0.75 : 0.5));
  diffuseColor.rgb *= c;
}
`;

/** The far card: turned to the eye (or the sun), with the pictures nearest to that direction. */
const CARD_DECL = /* glsl */ `
varying vec2 vPic;
flat varying ivec4 vCells;  // the four pictures round this direction
flat varying vec2 vBetween; // and where between them (side, height)
flat varying vec3 vRight;
flat varying vec3 vTop;
flat varying vec2 vLows;    // a pruned crown: where it starts, and where it starts in the picture
/** Corner of the card in the instance's own space; \`dir\` points to the eye. */
vec3 treeCardAt(vec2 corner, vec3 dir, int kind, float bole, bool pruned) {
  mat4 im = modelMatrix * instanceMatrix;
  float w = 0.5 * (length(im[0].xyz) + length(im[2].xyz));
  float h = im[1][1];
  float e = asin(clamp(dir.y, -1.0, 1.0));
  float deg = degrees(e);
  // heights of the eye: ${VIEWS.heights.join('°, ')}°
  float up = deg < ${VIEWS.heights[1].toFixed(1)}
    ? max(0.0, (deg - ${VIEWS.heights[0].toFixed(1)}) / ${(VIEWS.heights[1] - VIEWS.heights[0]).toFixed(1)})
    : min(2.0, 1.0 + (deg - ${VIEWS.heights[1].toFixed(1)}) / ${(VIEWS.heights[2] - VIEWS.heights[1]).toFixed(1)});
  float turn = atan(dir.x, dir.z) - atan(im[2].x, im[2].z);
  float side = mod(turn / 1.5707963 + 8.0, 4.0);
  ivec2 s = ivec2(int(side) & 3, (int(side) + 1) & 3);
  int u0 = min(int(up), 2);
  int u1 = min(u0 + 1, 2);
  int first = kind * ${TREE_PICS.cells};
  vCells = first + ivec4(u0 * 4 + s.x, u0 * 4 + s.y, u1 * 4 + s.x, u1 * 4 + s.y);
  // the pictures change over in a short part of the way between two, not all along it
  vBetween = smoothstep(0.36, 0.64, vec2(fract(side), up - float(u0)));
  vRight = normalize(vec3(dir.z, 0.0, -dir.x) + vec3(1e-5, 0.0, 0.0));
  vTop = cross(dir, vRight);
  vPic = corner * 0.5 + 0.5;
  float low = treeLow(bole, h);
  vLows = pruned ? mix(vec2(low, bole), vec2(0.5), smoothstep(0.3, 0.8, e)) : vec2(0.5);
  float hh = 0.5 * ${VIEWS.margin} * (h * cos(e) + w * sin(abs(e)));
  vec3 at = im[3].xyz + 0.5 * im[1].xyz + vRight * corner.x * w * ${(0.5 * VIEWS.margin).toFixed(3)} + vTop * corner.y * hh + dir * 0.25 * w;
  return (inverse(im) * vec4(at, 1.0)).xyz;
}
`;

const CARD_READ = /* glsl */ `
uniform sampler2D uTreePics;
vec4 treePic(int cell, vec2 uv, float lod) {
  vec2 at = vec2(float(cell % ${TREE_PICS.cols}), float(cell / ${TREE_PICS.cols}));
  return textureLod(uTreePics, (at + uv) / vec2(${TREE_PICS.cols}.0, ${TREE_PICS.rows}.0), lod);
}
/** Leaf, bare wood, light, all (coverage) of the far tree at this pixel; \`lod\` out. */
vec4 treePicture(out float lod) {
  vec2 uv = vPic;
  float px = max(length(dFdx(uv)), length(dFdy(uv))) * ${VIEWS.px}.0;
  lod = clamp(log2(max(px, 1.0)), 0.0, 4.0);
  uv.y = uv.y < vLows.x ? uv.y * vLows.y / vLows.x : vLows.y + (uv.y - vLows.x) * (1.0 - vLows.y) / (1.0 - vLows.x);
  float rim = 0.6 * exp2(lod) / ${VIEWS.px}.0; // (the neighbours in the sheet stay out)
  uv = clamp(uv, rim, 1.0 - rim);
  vec4 s = vec4(0.0);
  vec2 b = vBetween;
  if (b.x < 1.0 && b.y < 1.0) s += (1.0 - b.x) * (1.0 - b.y) * treePic(vCells.x, uv, lod);
  if (b.x > 0.0 && b.y < 1.0) s += b.x * (1.0 - b.y) * treePic(vCells.y, uv, lod);
  if (b.x < 1.0 && b.y > 0.0) s += (1.0 - b.x) * b.y * treePic(vCells.z, uv, lod);
  if (b.x > 0.0 && b.y > 0.0) s += b.x * b.y * treePic(vCells.w, uv, lod);
  return s;
}
/** Is there tree here? \`leaves\`: how much of them is out. Twigs are thinner than a pixel: less is asked of them. */
bool treeHere(vec4 s, float lod, float leaves) {
  return mix(s.g, s.a, leaves) * (1.0 + 0.14 * lod) >= mix(0.3, 0.5, leaves);
}
`;

const CARD_VERTEX = /* glsl */ `
${distances('far')}
vec3 tDir = (cameraPosition - treeRoot.xyz - vec3(0.0, 0.5 * instanceMatrix[1][1], 0.0)) / max(treeDist, 1.0);
vec3 transformed = treeCardAt(position.xy, normalize(tDir), tKind, tK.y, TREE_IS_PRUNED);
// past its own share of the tree distance a tree sinks into the wood-coloured ground: no dots, no edge
float tGone = 0.68 + 0.24 * tRnd;
transformed *= 1.0 - smoothstep(tGone, tGone + 0.08, treeDist / uTreeRadius);
if (vGo.y <= 0.0 || treeDist > uTreeRadius) transformed = vec3(0.0);
`;

const CARD_COLOUR = /* glsl */ `
{
  // (a twig among the leaves is not seen from here: only the trunk is brown)
  float leaf = tPic.a > 0.0 ? smoothstep(0.1, 0.5, tPic.r / tPic.a) * tOut : 0.0;
  vec3 c = mix(vLeaf.rgb, vTurn.rgb, vTurn.w);
  c = mix(c, vFlower.rgb, vFlower.w * 0.9);
  c = mix(vBark.rgb, c, leaf);
  float light = clamp(tPic.b / max(tPic.a, 0.05), 0.0, 1.2);
  c *= (0.36 + 1.0 * light) * vBark.w;
  if (vGo.w > 0.0) c = mix(c, vec3(0.8, 0.82, 0.86), vGo.w * mix(0.35, 0.6, vPic.y));
  diffuseColor.rgb *= c;
}
`;

/** A card lit as the round crown it stands for. */
const CARD_NORMAL = /* glsl */ `
vec2 tq = (vPic - vec2(0.5, 0.46)) * vec2(1.9, 1.7);
vec3 normal = normalize(mat3(viewMatrix) * (vRight * tq.x + vTop * tq.y + cross(vRight, vTop) * sqrt(max(0.06, 1.0 - dot(tq, tq))) + vec3(0.0, 0.25, 0.0)));
vec3 nonPerturbedNormal = normal;
`;

const MODEL_DECL = /* glsl */ `
varying vec3 vCard;
varying vec2 vLit; // light, the card's own number
varying float vUp;
varying vec3 vTreeAt;
`;
const CORNERS = /* glsl */ `
vec4 c0 = treeCorner(TREE_KIND_OF, position.x, 0);
vec4 c1 = treeCorner(TREE_KIND_OF, position.x, 1);
vCard = treeCard(c0);
vLit = vec2(fract(c1.w * 0.5) * 2.0, floor(c1.w * 0.5) / 64.0);
`;

function uniformsOf(s: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(s.uniforms, treeUniforms, { uLeafDay, uTreeRadius, uTreeWind, uTreeClear, uTreeEye });
  s.uniforms.uSnow = shared.uSnow;
}

/** Tree material for one tile and model. Programs are shared; the instance only carries the tile's fade uniform. */
export function treeMaterial(kind: TreeModel, uFade: FadeUniform): THREE.MeshLambertMaterial {
  const far = kind === 'far';
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.defines = {
    TREE_ROW: far ? 0 : treeRow(kind),
    TWIGS: { fine: '1.0', mid: '1.3', low: '1.75', far: '1.0' }[kind],
  };
  m.onBeforeCompile = (s) => {
    uniformsOf(s);
    s.uniforms.uFade = uFade;
    const vert = `#include <common>
uniform float uTreeRadius;
uniform vec2 uTreeWind;
uniform float uSnow;
${LEAF_GLSL}
${TREE_READ_GLSL}
${INSTANCE_GLSL}
${VARY}
${far ? CARD_DECL : MODEL_DECL + TREE_CARD_GLSL + TREE_BARE_GLSL}`;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', vert)
      .replace('#include <color_vertex>', far ? COLOURS : CORNERS + COLOURS)
      .replace(
        '#include <beginnormal_vertex>',
        `vec3 objectNormal = ${far ? 'vec3(0.0, 1.0, 0.0)' : 'c1.xyz'};`,
      )
      .replace(
        '#include <begin_vertex>',
        far ? CARD_VERTEX : `${modelVertex(kind)}\nvUp = normalize(c1.xyz).y;\nvTreeAt = c0.xyz;`,
      );
    const frag = `#include <common>
${FADE_FRAGMENT_DECL}
uniform float uTreeClear;
${VARY}
${far ? CARD_DECL.slice(0, CARD_DECL.indexOf('/** Corner')) + CARD_READ : `${MODEL_DECL}\nuniform mediump sampler2DArray uLeafSheet;\n${LEAF_ALPHA_GLSL}`}`;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', frag)
      .replace(
        '#include <clipping_planes_fragment>',
        far
          ? `#include <clipping_planes_fragment>\n${DITHER}
if (vGo.y < 0.5 && fract(sin(dot(floor(vPic * 13.0), vec2(12.9898, 78.233))) * 43758.5453) >= vGo.y * 2.0) discard;
float tLod;
vec4 tPic = treePicture(tLod);
float tOut = max(vLeaf.w, vFlower.w);
if (!treeHere(tPic, tLod, tOut)) discard;`
          : MODEL_DISCARD,
      )
      .replace('#include <color_fragment>', far ? CARD_COLOUR : MODEL_COLOUR)
      // leaves are lit through as much as on: a card's back shades like its face
      .replace(
        '#include <normal_fragment_begin>',
        far ? CARD_NORMAL : 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      );
  };
  m.customProgramCacheKey = () => `praha-tree-v30-${kind}`;
  return m;
}

const depth: { near?: THREE.MeshDepthMaterial; far?: THREE.MeshDepthMaterial } = {};

/** Shadow-map depth of the trees: leaves with the gaps between them, bare crowns with their twigs. */
export function treeDepthMaterial(near: boolean): THREE.MeshDepthMaterial {
  const made = depth[near ? 'near' : 'far'];
  if (made) return made;
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.defines = { TREE_ROW: near ? treeRow('mid') : 0 };
  const vary = 'flat varying float vOut;';
  m.onBeforeCompile = (s) => {
    uniformsOf(s);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${LEAF_GLSL}
${TREE_READ_GLSL}
${INSTANCE_GLSL}
${near ? MODEL_DECL + TREE_CARD_GLSL + TREE_BARE_GLSL : CARD_DECL}
${vary}
uniform vec3 uTreeEye;
#ifndef USE_INSTANCING_COLOR
attribute vec3 instanceColor;
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec4 tK = treeKind(TREE_KIND_OF, 0);
vec4 year = leafYearAt(instanceColor.z, tK.w);
vOut = tK.z > 0.5 ? 1.0 : max(year.x, treeKind(TREE_KIND_OF, 1).w * year.w);
bool treeClose = distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, uTreeEye) < ${SHADOW_M.toFixed(1)} * (0.84 + 0.32 * instanceColor.z);
${
  near
    ? `${CORNERS}\n${place('vOut')}\nvUp = 0.0;\nvTreeAt = vec3(0.0);`
    : `vec3 tSun = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
vec3 transformed = treeCardAt(position.xy, normalize(tSun), TREE_KIND_OF, tK.y, TREE_IS_PRUNED);`
}
if (treeClose != ${near}) transformed = vec3(0.0);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${near ? `${MODEL_DECL}\nuniform mediump sampler2DArray uLeafSheet;\n${LEAF_ALPHA_GLSL}` : CARD_DECL.slice(0, CARD_DECL.indexOf('/** Corner')) + CARD_READ}
${vary}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        near
          ? `if (vCard.z > -0.5) {
  vec4 t = texture(uLeafSheet, vCard);
  float keep = leafKeep(vCard.xy);
  float a = vOut < 0.01 ? 0.0 : t.r * keep * smoothstep(t.a - 0.05, t.a + 0.03, vOut * 1.1);
  if (max(a, t.g * keep) < 0.5) discard;
}`
          : 'float tLod;\nvec4 tPic = treePicture(tLod);\nif (!treeHere(tPic, tLod, vOut)) discard;',
      );
  };
  m.customProgramCacheKey = () => `praha-tree-depth-v24-${near ? 'near' : 'far'}`;
  depth[near ? 'near' : 'far'] = m;
  return m;
}
