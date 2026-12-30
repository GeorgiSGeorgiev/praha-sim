// One material for every garden thing: its paint, the seasons, and the dissolve with distance.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import { shared } from '../materials';
import { LEAF_GLSL, uLeafDay } from '../weather-look';
import { BORN_S, ROOM_M, uGardenNow } from './fence-look';
import { SHRUB_NEAR_M } from './shrub-look';
import { THING } from './thing-kinds';

/** Small things are gone where one could not make them out anyway; shrubs stay longer. */
export const THING_M = [120, 170] as const;
export const SHRUB_M = [200, 280] as const;
const WEED_M = [22, 32] as const;
/** Drawn with the shrubs' leaves near by and their clump farther off. */
export const leafy = (kind: number): boolean => kind === THING.shrub || kind === THING.climber;

export function reachOf(kind: number): readonly [number, number] {
  return leafy(kind) ? SHRUB_M : kind === THING.weed ? WEED_M : THING_M;
}

export function thingMaterial(kind: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial();
  const [from, to] = reachOf(kind);
  // (near the camera a shrub has leaves of its own: shrub-look.ts)
  const near = leafy(kind)
    ? `if (${FADE_NOISE_GLSL} < 1.0 - smoothstep(${SHRUB_NEAR_M[0].toFixed(1)}, ${SHRUB_NEAR_M[1].toFixed(1)}, distance(vTp, cameraPosition))) discard;`
    : '';
  m.onBeforeCompile = (s) => {
    s.uniforms.uLeafDay = uLeafDay;
    s.uniforms.uSnowG = shared.uSnow;
    s.uniforms.uGardenNow = uGardenNow;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aPaint;
attribute vec2 aOwn; // its own number, when it was laid
uniform float uGardenNow;
varying vec4 vPaint;
varying vec3 vTp;
varying float vOwn;
varying float vBorn;
varying float vUpT;
${LEAF_GLSL}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vPaint = aPaint;
vOwn = aOwn.x;
vBorn = clamp((uGardenNow - aOwn.y) / ${BORN_S.toFixed(2)}, 0.0, 1.0);
{
  float part = floor(aPaint.w + 0.5);
  float summer = smoothstep(105.0, 135.0, uLeafDay) * (1.0 - smoothstep(270.0, 290.0, uLeafDay));
  if (part > 3.5 && part < 4.5 && summer < 0.5) transformed *= 0.0;          // folded away
  if (part > 2.5 && part < 3.5) {                              // blossoms come and go with the weeks
    float when = 130.0 + 90.0 * fract(aOwn.x * 7.7 + aPaint.x * 3.1);
    transformed = mix(transformed * vec3(1.0, 0.0, 1.0), transformed, step(abs(uLeafDay - when), 55.0));
  }
}
float away = distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, cameraPosition);
if (away > ${(to + ROOM_M).toFixed(1)}${leafy(kind) ? ` || away < ${(SHRUB_NEAR_M[0] - ROOM_M).toFixed(1)}` : ''}) transformed = vec3(0.0);
vTp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
vUpT = normalize((instanceMatrix * vec4(normal, 0.0)).xyz).y;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec4 vPaint;
varying vec3 vTp;
varying float vOwn;
varying float vBorn;
varying float vUpT;
uniform float uSnowG;
${LEAF_GLSL}
float tHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  float f = min(vBorn, 1.0 - smoothstep(${from.toFixed(1)}, ${to.toFixed(1)}, distance(vTp, cameraPosition)));
  if (f < 0.999 && ${FADE_NOISE_GLSL} >= f) discard;
  ${near}
  float part = floor(vPaint.w + 0.5);
  vec3 c = vPaint.rgb;
  float k = fract(vOwn * 5.0) * 5.0;
  if (part > 0.5 && part < 1.5 || part > 3.5 && part < 4.5)
    c *= k < 1.0 ? vec3(0.5, 0.06, 0.04) : k < 2.0 ? vec3(0.06, 0.16, 0.36) : k < 3.0 ? vec3(0.08, 0.25, 0.1) : k < 4.0 ? vec3(0.62, 0.55, 0.38) : vec3(0.55, 0.3, 0.06);
  else if (part > 4.5) {
    // cars as they stand about: mostly greys, black and white
    float q = fract(vOwn * 23.0) * 10.0;
    c *= q < 2.5 ? vec3(0.3, 0.31, 0.32) : q < 4.5 ? vec3(0.035) : q < 6.5 ? vec3(0.72) : q < 7.5 ? vec3(0.04, 0.09, 0.22) : q < 8.5 ? vec3(0.35, 0.03, 0.03) : vec3(0.12, 0.125, 0.13);
  } else if (part > 2.5) {
    c *= k < 1.0 ? vec3(0.75, 0.1, 0.12) : k < 2.0 ? vec3(0.8, 0.5, 0.06) : k < 3.0 ? vec3(0.42, 0.16, 0.55) : k < 4.0 ? vec3(0.85, 0.35, 0.5) : vec3(0.8, 0.78, 0.7);
  } else if (part > 1.5) {
    vec4 year = leafYear(vOwn);
    // leaves: small lights and darks, and a ragged edge where one looks along the surface
    float seen = distance(vTp, cameraPosition);
    float grain = mix(tHash(floor(vTp * 24.0)), 0.5, smoothstep(20.0, 60.0, seen));
    float lump = 0.5 + 0.25 * sin(vTp.x * 9.0 + 3.0 * sin(vTp.y * 7.0)) + 0.25 * sin(vTp.z * 11.0 + 2.0 * sin(vTp.x * 5.0));
    float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    if (facing < 0.62 * tHash(floor(vTp * 17.0) + 3.0) * (1.0 - smoothstep(60.0, 110.0, seen))) discard;
    // every fourth shrub is evergreen, every eighth has dark red leaves
    float green = step(0.75, fract(vOwn * 3.7));
    vec3 leaf = mix(c, c * vec3(1.35, 1.2, 0.8), fract(vOwn * 11.0));
    leaf = mix(leaf, vec3(0.16, 0.035, 0.045), step(0.875, fract(vOwn * 9.1)));
    leaf = mix(leaf, vec3(0.36, 0.2, 0.04), year.z * 0.75);
    leaf = mix(vec3(0.13, 0.1, 0.075), leaf, year.x);
    leaf = mix(leaf, vec3(0.6, 0.42, 0.5) * (0.6 + fract(vOwn * 17.0)), 0.55 * year.w * step(0.55, fract(vOwn * 13.0)) * step(0.4, grain));
    c = mix(leaf, vec3(0.035, 0.085, 0.04), green);
    // in winter one looks through the bare twigs
    if (mix(year.x, 1.0, green) < 0.4 && tHash(floor(vTp * 26.0)) > 0.42) discard;
    c *= (0.62 + 0.5 * grain) * (0.7 + 0.6 * lump);
  }
  diffuseColor.rgb = mix(c, vec3(0.8, 0.82, 0.86), uSnowG * 0.85 * smoothstep(0.4, 0.8, vUpT));
}`,
      );
  };
  m.customProgramCacheKey = () => `garden-thing-${from}`;
  return m;
}
