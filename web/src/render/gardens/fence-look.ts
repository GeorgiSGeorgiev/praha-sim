// How the fences look: the pattern of each style is drawn in the shader and blends into its mean when it gets
// finer than a pixel, so a fence far away is a calm band and never a flicker of wires.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import { shared } from '../materials';
import { LEAF_GLSL, uLeafDay } from '../weather-look';

/** The full form gives way to the simple one here (m); the simple one ends there. */
export const NEAR_M = [210, 280] as const;
export const FAR_M = [1300, 1600] as const;
/** Seconds since the start, for what has just been laid. */
export const uGardenNow = { value: 0 };
export const BORN_S = 0.9;
/** What has dissolved wholly is not drawn at all: its corners fall together, this far (m) past the last (or
 * before the first) distance at which a pixel of it shows. No garden thing reaches farther from its middle. */
export const ROOM_M = 8;

const VERTEX_DECL = /* glsl */ `
attribute vec4 aSeg;
attribute vec4 aLevel;
attribute vec4 aLook;
attribute float aBorn;
uniform float uGardenNow;
varying float vBorn;
varying vec3 vFp;
varying vec4 vFl;   // metres along, metres over the foot, height, style
varying float vTone;
varying float vPart;
varying vec3 vFn;
`;
const FRAME = /* glsl */ `
vec2 fd = aSeg.zw - aSeg.xy;
float fl = max(length(fd), 0.001);
fd /= fl;
`;
const SHAPE = /* glsl */ `
{
  float low = mix(aLevel.x, aLevel.y, position.x);
  float high = mix(aLevel.z, aLevel.w, position.x);
  vec2 q = mix(aSeg.xy, aSeg.zw, position.x);
  float part = floor(aLook.y / 100.0 + 0.001);
  float style = aLook.y - 100.0 * part;
  float t = aLook.x;
  if (abs(style - 5.0) < 0.5) {
    // a hedge: round shoulders, no two metres alike
    float w = sin(q.x * 2.1 + q.y * 1.3) * 0.5 + sin(q.x * 0.7 - q.y * 3.1) * 0.5;
    t *= (1.0 + 0.16 * w) * mix(1.0, 0.8, position.y);
    high += 0.07 * w;
  }
  q += vec2(-fd.y, fd.x) * position.z * t;
  transformed = vec3(q.x, mix(low, high, position.y), q.y);
  vFp = transformed;
  vFl = vec4(aLook.w + fl * position.x, transformed.y - low, high - low, style);
  vTone = aLook.z;
  vPart = part;
  vBorn = clamp((uGardenNow - aBorn) / ${BORN_S.toFixed(2)}, 0.0, 1.0);
}
`;
const NORMAL = /* glsl */ `
${FRAME}
vec3 objectNormal = vec3(fd.x * normal.x - fd.y * normal.z, normal.y, fd.y * normal.x + fd.x * normal.z);
vFn = normal;
`;

/** Drops a piece no part of which lies between the two distances from the eye. */
const gone = (from: number, to: number): string => /* glsl */ `
{
  vec3 ga = vec3(aSeg.x, aLevel.x, aSeg.y) - cameraPosition;
  vec3 gb = vec3(aSeg.z, aLevel.y, aSeg.w) - cameraPosition;
  vec3 ab = gb - ga;
  float near = length(ga + ab * clamp(-dot(ga, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0));
  if (near > ${(to + ROOM_M).toFixed(1)} || max(length(ga), length(gb)) < ${(from - ROOM_M).toFixed(1)}) transformed = ga + cameraPosition;
}
`;

/** The share of a pixel covered by bars of width w every p metres. */
const PATTERN = /* glsl */ `
float bars(float x, float p, float w) {
  float f = fwidth(x) / p;
  float d = abs(fract(x / p) - 0.5) * 2.0;       // 0 in the middle of a bar, 1 between two
  float edge = w / p;
  float a = clamp((edge - d) / max(2.0 * f, 1e-4) + 0.5, 0.0, 1.0);
  return mix(a, edge, smoothstep(0.35, 0.9, f));
}
float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 tint(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  float k = mod(t, 4.0);
  return k < 0.5 ? a : k < 1.5 ? b : k < 2.5 ? c : d;
}
`;
const COLOR = /* glsl */ `
float cover = 1.0;
{
  float s = floor(vFl.w + 0.5);
  float gate = step(31.5, s);
  float wicket = step(63.5, s);
  s = mod(s, 32.0);
  float x = vFl.x, y = vFl.y, h = vFl.z;
  float old = fHash(vec2(vTone, 3.0));                 // weathered … freshly painted
  float side = 1.0 - step(0.5, abs(vFn.y));
  float spot = fHash(floor(vFp.xz * 1.7) + floor(vFp.y * 2.0));
  vec3 plaster = tint(vTone, vec3(0.62, 0.55, 0.42), vec3(0.5, 0.47, 0.42), vec3(0.66, 0.62, 0.53), vec3(0.55, 0.44, 0.33));
  vec3 brick = tint(vTone, vec3(0.42, 0.17, 0.1), vec3(0.55, 0.52, 0.46), vec3(0.36, 0.2, 0.13), vec3(0.6, 0.55, 0.45));
  vec3 iron = tint(vTone, vec3(0.045, 0.05, 0.045), vec3(0.05, 0.12, 0.075), vec3(0.3, 0.31, 0.31), vec3(0.14, 0.07, 0.045));
  vec3 wood = mix(tint(vTone, vec3(0.2, 0.105, 0.05), vec3(0.3, 0.17, 0.075), vec3(0.12, 0.07, 0.045), vec3(0.09, 0.14, 0.08)),
                  vec3(0.27, 0.25, 0.235), old * 0.75);
  vec3 c = plaster;
  if (vPart > 1.5) {                                    // a post or a pillar
    bool pillar = s > 5.5 && s < 7.5 || s > 9.5;
    if (pillar) {
      c = s > 9.5 ? plaster : mod(vTone, 3.0) < 1.5 ? brick : plaster;
      if (s < 9.5 && mod(vTone, 3.0) < 1.5) {
        float joint = max(bars(y, 0.075, 0.012), 0.6 * bars(x + 0.5 * step(0.5, fract(y / 0.15)) * 0.25, 0.25, 0.012));
        c = mix(c * (0.85 + 0.3 * spot), vec3(0.42, 0.39, 0.34), joint);
      }
      if (h - y < 0.1) c = vec3(0.5, 0.48, 0.44);      // its cap
    } else c = s < 0.5 ? mix(vec3(0.07, 0.13, 0.08), vec3(0.32, 0.33, 0.33), step(0.5, old)) : s > 7.5 ? vec3(0.4, 0.39, 0.36) : s < 1.5 ? wood * 0.8 : iron;
  } else if (vPart > 0.5) {                             // the masonry foot
    c = mod(vTone, 3.0) < 1.5 ? vec3(0.4, 0.38, 0.34) * (0.8 + 0.4 * spot) : plaster * 0.85;
    c *= 0.86 + 0.14 * smoothstep(0.0, 0.3, y);
  } else if (s < 0.5) {                                 // wire mesh
    if (gate > 0.5) { cover = max(max(bars(x, 0.12, 0.012), bars(y, 0.12, 0.012)), max(step(h - 0.06, y), step(y, 0.05))); c = iron; }
    else {
      cover = max(bars(x + y, 0.09, 0.012), bars(x - y, 0.09, 0.012));
      // from afar the eye makes more of the wire than its share of the picture
      cover = max(cover, 0.3 * smoothstep(0.01, 0.05, fwidth(x) + fwidth(y)));
      cover = max(cover, max(step(h - 0.03, y), 0.0));
      c = mix(vec3(0.06, 0.13, 0.075), vec3(0.33, 0.34, 0.34), step(0.5, old));
    }
  } else if (s < 1.5 || (s > 5.5 && s < 6.5)) {        // upright planks
    float p = 0.13;
    float n = fHash(vec2(floor(x / p + 0.5), vTone));
    cover = mix(1.0, bars(x, p, s < 1.5 ? 0.11 : 0.085), side);
    c = wood * (0.78 + 0.42 * n) * (0.9 + 0.1 * sin(y * 40.0 + n * 9.0));
    if (old > 0.5) c = mix(c, vec3(0.08, 0.07, 0.06), 0.35 * (1.0 - smoothstep(0.0, 0.35, y)));
  } else if (s < 2.5 || (s > 6.5 && s < 7.5) || (s > 8.5 && s < 9.5)) {   // metal bars
    float rail = max(smoothstep(h - 0.13, h - 0.12, y) * (1.0 - smoothstep(h - 0.09, h - 0.08, y)), 1.0 - smoothstep(0.1, 0.11, y));
    cover = max(bars(x, 0.12, 0.022), rail);
    if (s > 8.5) cover = max(bars(x, 0.14, 0.016), step(h - 0.05, y));
    c = iron;
  } else if (s < 3.5) {                                 // a rendered wall with a coping
    c = plaster * (0.9 + 0.14 * spot) * (0.82 + 0.18 * smoothstep(0.0, 0.5, y));
    if (h - y < 0.09) c = mod(vTone, 2.0) < 0.5 ? vec3(0.42, 0.16, 0.09) : vec3(0.42, 0.41, 0.38);
  } else if (s < 4.5) {                                 // quarry stone
    vec2 q = vec2(x, y) / vec2(0.36, 0.19);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    float n = fHash(floor(q) + vTone);
    vec2 e = abs(fract(q) - 0.5);
    float far = smoothstep(0.3, 1.0, fwidth(q.y));
    c = mix(vec3(0.27, 0.24, 0.19), vec3(0.42, 0.37, 0.29), n);
    c = mix(c, vec3(0.3, 0.28, 0.24), (1.0 - far) * smoothstep(0.42, 0.47, max(e.x, e.y)));
  } else if (s < 5.5) {                                 // a hedge
    float n = fHash(floor(vFp.xz * 9.0) + floor(vFp.y * 8.0) * 3.7);
    float m = fHash(floor(vFp.xz * 2.3) + floor(vFp.y * 2.0));
    vec3 thuja = tint(vTone, vec3(0.05, 0.13, 0.04), vec3(0.07, 0.16, 0.04), vec3(0.045, 0.1, 0.045), vec3(0.09, 0.17, 0.05));
    vec4 year = leafYear(0.5);
    vec3 leafy = mix(vec3(0.1, 0.2, 0.045), vec3(0.26, 0.15, 0.05), max(year.z, 1.0 - year.x));
    c = mod(vTone, 4.0) > 2.5 ? leafy : thuja;          // every fourth is hornbeam: brown in winter
    c *= (0.6 + 0.65 * n) * (0.75 + 0.4 * m) * (0.6 + 0.4 * smoothstep(0.0, h, y));
  } else if (s < 8.5) {                                 // concrete panels
    c = vec3(0.4, 0.385, 0.35) * (0.85 + 0.2 * spot) * (1.0 - 0.25 * bars(y, 0.5, 0.03));
  } else {                                              // iron bars with points before green sheets
    float sheet = step(y, h - 0.32);
    float bar = bars(x, 0.13, 0.026);
    float tip = step(h - 0.32, y);
    cover = max(sheet, max(bar * tip, step(abs(y - h + 0.3), 0.03)));
    c = mix(vec3(0.33, 0.46, 0.35) * (0.9 + 0.1 * sin(x * 48.0)), vec3(0.05, 0.05, 0.048), max(bar, tip));
  }
  if (gate > 0.5 && wicket < 0.5 && s > 0.5) cover = max(cover, step(h - 0.05, y));
  c = mix(c, vec3(0.8, 0.82, 0.86), uSnowG * step(0.5, vFn.y) * 0.85);
  diffuseColor.rgb = c;
}
`;

const range = (r: readonly [number, number]): string =>
  `smoothstep(${r[0].toFixed(1)}, ${r[1].toFixed(1)}, distance(vFp, cameraPosition))`;

function patch(m: THREE.Material, key: string, fade: string | null, cull = ''): void {
  m.onBeforeCompile = (s) => {
    s.uniforms.uLeafDay = uLeafDay;
    s.uniforms.uSnowG = shared.uSnow;
    s.uniforms.uGardenNow = uGardenNow;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_DECL}`);
    // (the depth material knows normals only for displacement: it needs the frame alone)
    s.vertexShader = fade
      ? s.vertexShader
          .replace('#include <beginnormal_vertex>', NORMAL)
          .replace('#include <begin_vertex>', `vec3 transformed;\n${SHAPE}${cull}`)
      : s.vertexShader.replace(
          '#include <begin_vertex>',
          `vec3 transformed;\nvFn = normal;\n${FRAME}${SHAPE}`,
        );
    if (!fade) return;
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFp;
varying vec4 vFl;
varying float vTone;
varying float vPart;
varying vec3 vFn;
varying float vBorn;
uniform float uSnowG;
${LEAF_GLSL}
${PATTERN}`,
      )
      .replace('#include <map_fragment>', `${COLOR}\n${fade}`);
  };
  m.customProgramCacheKey = () => `garden-fence-${key}`;
}

export interface FenceMaterials {
  solid: THREE.Material;
  open: THREE.Material;
  far: THREE.Material;
  depth: THREE.Material;
}

export function fenceMaterials(): FenceMaterials {
  const near = `float fn = ${FADE_NOISE_GLSL}; float fnear = ${range(NEAR_M)};`;
  const solid = new THREE.MeshLambertMaterial();
  // gaps between planks close with distance instead of thinning out
  patch(
    solid,
    'solid',
    `{ ${near}
  if (cover < 0.5 * (1.0 - smoothstep(25.0, 60.0, distance(vFp, cameraPosition)))) discard;
  if (min(vBorn, 1.0 - fnear) < 0.999 && fn >= min(vBorn, 1.0 - fnear)) discard; }`,
    gone(0, NEAR_M[1]),
  );
  const open = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false });
  patch(
    open,
    'open',
    `diffuseColor.a = cover * vBorn * (1.0 - ${range(NEAR_M)});\nif (diffuseColor.a < 0.01) discard;`,
    gone(0, NEAR_M[1]),
  );
  const far = new THREE.MeshLambertMaterial();
  patch(
    far,
    'far',
    `{ ${near}
  float ffar = vBorn * (1.0 - ${range(FAR_M)});
  if (fn < 1.0 - fnear || (ffar < 0.999 && fn >= ffar)) discard; }`,
    gone(NEAR_M[0], FAR_M[1]),
  );
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  patch(depth, 'depth', null);
  return { solid, open, far, depth };
}
