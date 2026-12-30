// Shrubs near the camera: the trees' own leaf cards (render/trees) as a plain model, so that a lilac has leaves
// with gaps between them. Beyond SHRUB_NEAR_M the simple clump of thing-models.ts takes their place.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import { shared } from '../materials';
import { kindIndex, KINDS } from '../trees/kinds';
import { buildTree, CORNER, MID_QUADS } from '../trees/tree-build';
import { uTreeEye } from '../trees/tree-look';
import { LEAF_ALPHA_GLSL, treeUniforms } from '../trees/tree-models';
import { LEAF_GLSL, uLeafDay } from '../weather-look';
import { shareCorners } from './fence-mesh';
import { BORN_S, ROOM_M, uGardenNow } from './fence-look';

export const SHRUB_NEAR_M = [90, 115] as const;
export const SHRUB_FORMS = ['shrub', 'yew', 'thuja'] as const;

/** Which form a shrub has: its own number says what is evergreen (as in thing-look.ts), its height which. */
export function shrubForm(own: number, high: number): number {
  const green = (own * 3.7) % 1 >= 0.75;
  return !green ? 0 : high > 1.7 ? 2 : 1;
}

const made = new Map<number, THREE.BufferGeometry>();
export function shrubGeometry(form: number): THREE.BufferGeometry {
  let g = made.get(form);
  if (g) return g;
  const kind = KINDS[kindIndex(SHRUB_FORMS[form]!)]!;
  const a = buildTree(kind, MID_QUADS, form + 40);
  const pos: number[] = [];
  const nor: number[] = [];
  const card: number[] = [];
  for (let q = 0; q < MID_QUADS; q++) {
    const at = (c: number): number => (4 * q + c) * CORNER;
    const [o, p] = [at(0), at(2)];
    if (Math.hypot(a[o]! - a[p]!, a[o + 1]! - a[p + 1]!, a[o + 2]! - a[p + 2]!) < 1e-5) continue; // (unused)
    for (const c of [0, 1, 2, 0, 2, 3]) {
      const i = at(c);
      const code = a[i + 3]!;
      const wood = code < -0.5;
      const corner = ((code % 4) + 4) % 4;
      pos.push(a[i]! * kind.aspect, a[i + 1]!, a[i + 2]! * kind.aspect);
      nor.push(a[i + 4]!, a[i + 5]!, a[i + 6]!);
      const light = a[i + 7]! % 2;
      card.push(
        wood ? 0 : corner > 0.5 && corner < 2.5 ? 1 : 0,
        wood ? 0 : corner > 1.5 ? 1 : 0,
        wood ? -1 : Math.floor(code / 4),
        light,
      );
    }
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute(card, 4));
  g = shareCorners(g);
  made.set(form, g);
  return g;
}

/** In the shadow map the near and the far form change over at this distance from the eye. */
const SHADOW_SWAP_M = 102;
const swapShadow = (near: boolean): string => /* glsl */ `
if ((distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, uTreeEye) < ${SHADOW_SWAP_M.toFixed(1)}) != ${near}) transformed = vec3(0.0);
`;

const VERTEX = /* glsl */ `
attribute vec4 aCard;
attribute vec2 aOwn;
uniform float uGardenNow;
varying vec4 vCard;
varying vec3 vSp;
varying float vOwn;
varying float vBorn;
varying float vUpS;
${LEAF_GLSL}
`;
const VERTEX_MAIN = /* glsl */ `
vCard = aCard;
vOwn = aOwn.x;
vBorn = clamp((uGardenNow - aOwn.y) / ${BORN_S.toFixed(2)}, 0.0, 1.0);
vSp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
vUpS = normal.y;
`;
/** Beyond the last sight of its leaves a shrub is only its clump. */
const GONE = /* glsl */ `
if (distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, cameraPosition) > ${(SHRUB_NEAR_M[1] + ROOM_M).toFixed(1)}) transformed = vec3(0.0);
`;
const FRAGMENT = /* glsl */ `
varying vec4 vCard;
varying vec3 vSp;
varying float vOwn;
varying float vBorn;
varying float vUpS;
uniform float uSnowG;
uniform mediump sampler2DArray uLeafSheet;
${LEAF_GLSL}
${LEAF_ALPHA_GLSL}
`;
const CUT = /* glsl */ `
float evergreen = step(0.75, fract(vOwn * 3.7));
vec4 year = leafYear(vOwn);
float blooms = (1.0 - evergreen) * year.w * step(0.45, fract(vOwn * 13.0));
float sOut = max(max(year.x, evergreen), 0.6 * blooms);
bool sLeaf = false;
vec4 sTex = vec4(0.0, 0.0, 1.0, 0.0);
if (vCard.z > -0.5) {
  sTex = texture(uLeafSheet, vCard.xyz);
  float keep = leafKeep(vCard.xy);
  float a = sOut < 0.01 ? 0.0 : sTex.r * keep * smoothstep(sTex.a - 0.05, sTex.a + 0.03, sOut * 1.1);
  if (max(a, sTex.g * keep) < 0.5) discard;
  sLeaf = a >= 0.5;
}
`;
const COLOR = /* glsl */ `
{
  float f = min(vBorn, 1.0 - smoothstep(${SHRUB_NEAR_M[0].toFixed(1)}, ${SHRUB_NEAR_M[1].toFixed(1)}, distance(vSp, cameraPosition)));
  if (f < 0.999 && ${FADE_NOISE_GLSL} >= f) discard;
  vec3 c = vec3(0.16, 0.125, 0.095);
  if (sLeaf) {
    float own = fract(sTex.a * 3.7 + vOwn * 5.1);
    vec3 leaf = vec3(0.105, 0.21, 0.05) * mix(vec3(0.86, 0.92, 0.9), vec3(1.3, 1.15, 0.85), fract(vOwn * 11.0));
    leaf = mix(leaf, vec3(0.15, 0.035, 0.045), step(0.875, fract(vOwn * 9.1)));
    leaf = mix(leaf, vec3(0.3, 0.42, 0.11), 0.7 * year.y);
    leaf = mix(leaf, mix(vec3(0.55, 0.36, 0.07), vec3(0.45, 0.16, 0.05), fract(vOwn * 21.0)), smoothstep(own - 0.25, own + 0.25, year.z * 1.4 - 0.2));
    c = mix(leaf, vec3(0.045, 0.105, 0.042), evergreen) * (0.86 + 0.28 * own);
    float k = fract(vOwn * 17.0);
    if (fract(own * 5.3 + sTex.a) < 0.5 * blooms) c = k < 0.35 ? vec3(0.78, 0.76, 0.7) : k < 0.6 ? vec3(0.75, 0.6, 0.06) : k < 0.8 ? vec3(0.5, 0.3, 0.6) : vec3(0.8, 0.35, 0.48);
    c *= mix(0.6, 1.22, sTex.b);
  }
  c *= 0.42 + 0.8 * vCard.w;
  diffuseColor.rgb = mix(c, vec3(0.8, 0.82, 0.86), uSnowG * 0.8 * smoothstep(0.1, 0.8, vUpS));
}
`;

/** Shadow of the simple clumps: only where they are what one sees. */
export function clumpDepth(): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTreeEye = uTreeEye;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTreeEye;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${swapShadow(false)}`);
  };
  m.customProgramCacheKey = () => 'garden-clump-depth-1';
  return m;
}

export function shrubMaterials(): { look: THREE.MeshLambertMaterial; depth: THREE.MeshDepthMaterial } {
  const look = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });
  const base = (s: THREE.WebGLProgramParametersWithUniforms): void => {
    s.uniforms.uLeafDay = uLeafDay;
    s.uniforms.uSnowG = shared.uSnow;
    s.uniforms.uGardenNow = uGardenNow;
    s.uniforms.uLeafSheet = treeUniforms.uLeafSheet;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${CUT}`);
  };
  look.onBeforeCompile = (s) => {
    base(s);
    s.vertexShader = s.vertexShader.replace(VERTEX_MAIN, VERTEX_MAIN + GONE);
    s.fragmentShader = s.fragmentShader
      .replace('#include <color_fragment>', COLOR)
      // (a card's back shades like its face)
      .replace(
        '#include <normal_fragment_begin>',
        'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      );
  };
  depth.onBeforeCompile = (s) => {
    base(s);
    s.uniforms.uTreeEye = uTreeEye;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTreeEye;')
      .replace(VERTEX_MAIN, VERTEX_MAIN + swapShadow(true));
  };
  look.customProgramCacheKey = () => 'garden-shrub-1';
  depth.customProgramCacheKey = () => 'garden-shrub-depth-1';
  return { look, depth };
}
