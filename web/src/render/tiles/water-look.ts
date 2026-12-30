// The water of the river, the ponds and the streams: the sky and the trees of the shore mirrored in small ripples, a
// colour that changes slowly over the surface, lighter where it is shallow, and streaks that drift down a stream.
//
// What stands on the shore is read from a picture of the trees round the camera (shore-trees.ts): a mirrored ray walks over it, and where
// it passes under the crowns there it shows leaves instead of sky. (Houses are not in that picture.)
import * as THREE from 'three';
import { RIVER_GLINT } from '../air';
import { SOFT_NOISE, softNoise } from '../noise';
import { uShoreAt, uShoreTrees } from './shore-trees';
import { XRAY, XRAY_DECL, XRAY_DISCARD } from '../materials';

const STEPS = 12;
/** Farther than this no tree is looked for in the mirror (m): the ripples have blurred everything. */
const MIRROR_M = 560;

/** x: how far the ponds are frozen (0–1), y: mist over them. */
export const uPond = { value: new THREE.Vector2() };

/** Ice after hard frost; mist on clear, still mornings (estimates). `day`: 0 at sunrise, 1 at sunset. */
export function setPonds(temp: number, wind: number, cloud: number, day: number): void {
  const up = (a: number, b: number, v: number): number => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const morning = up(-0.12, 0, day) * (1 - up(0.06, 0.2, day));
  uPond.value.set(up(-1, -4, temp), morning * (1 - up(2, 5, wind)) * (1 - up(0.6, 1, cloud)) * up(-2, 4, temp) * (1 - up(15, 21, temp))); // prettier-ignore
}

const DECL = /* glsl */ `
uniform vec2 uPond;
varying vec3 vWaterCol;
varying vec3 vWaterWp;
uniform sampler2D uShoreTrees;
uniform vec3 uShoreAt; // corner x, z of the picture, one over its size
${softNoise('aNoise')}
/** Streaks that drift along the angle k · 22.5°. */
float aStreak(vec2 p, float k, float t) {
  vec2 d = vec2(cos(k * 0.392699), sin(k * 0.392699));
  vec2 along = vec2(dot(p, d) - t * 0.55, dot(p, vec2(-d.y, d.x)));
  return aNoise(along * vec2(0.9, 5.0)) * aNoise(along * vec2(2.1, 9.0) + 3.0);
}
/** How much of the mirrored ray from p ends in the trees of the shore. */
float shoreTrees(vec2 p, vec3 r, float far, float t) {
  if (far > ${MIRROR_M.toFixed(1)}) return 0.0;
  float level = max(length(r.xz), 1e-3);
  vec2 d = r.xz / level;
  float rise = r.y / level;
  float hit = 0.0;
  float s = 3.0 * (0.72 + 0.5 * aNoise(p * vec2(2.3, 2.9) + t * 0.6)); // no step shows as an edge
  for (int i = 0; i < ${STEPS}; i++) {
    vec2 q = (p + d * s - uShoreAt.xy) * uShoreAt.z;
    if (max(abs(q.x - 0.5), abs(q.y - 0.5)) < 0.5) {
      float c = smoothstep(0.1, 0.7, textureLod(uShoreTrees, q, 0.0).r);
      if (c > 0.0) {
        float high = 11.0 + 9.0 * aNoise((p + d * s) * 0.13);
        hit += (1.0 - hit) * c * (1.0 - smoothstep(high - 8.0, high + 4.0, rise * s));
      }
    }
    s *= 1.45;
  }
  return hit * (1.0 - smoothstep(${(MIRROR_M * 0.6).toFixed(1)}, ${MIRROR_M.toFixed(1)}, far));
}
`;

const COLOUR = /* glsl */ `
#include <map_fragment>
{
  vec2 wq = vWaterWp.xz;
  float edge = vWaterCol.x * vWaterCol.x;
  float far = distance(vWaterWp, cameraPosition);
  float slow = aNoise(wq * 0.035) * 0.6 + aNoise(wq * 0.11 + 7.0) * 0.4;
  diffuseColor.rgb *= 0.84 + 0.34 * slow;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.125, 0.07), 0.3 * smoothstep(0.4, 0.8, slow)); // weed
  // (the strip is a finger over the open water: only near by is it told apart)
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.14, 0.085), 0.62 * edge * (1.0 - smoothstep(90.0, 260.0, far)));
  vec2 run = vWaterCol.yz * 2.0 - 1.0;
  float k = length(run);
  bool river = k > 1.2; // (corner colour 0, 0)
  if (!river && uPond.x > 0.0) {
    // ice: grey and dull, with snow blown over it in patches
    float white = smoothstep(0.35, 0.75, aNoise(wq * 0.18) * 0.6 + aNoise(wq * 0.7) * 0.4);
    vec3 ice = mix(vec3(0.33, 0.38, 0.41), vec3(0.72, 0.75, 0.78), white);
    float grown = smoothstep(0.0, 0.35, uPond.x * 1.35 - (1.0 - edge) * 0.35 * aNoise(wq * 0.05));
    diffuseColor.rgb = mix(diffuseColor.rgb, ice, grown * (k > 0.35 ? 0.45 : 0.95));
  }
  if (!river && k > 0.35 && far < 160.0) {
    // between two fixed directions: with the stream's own, that turns from place to place, the pattern of a point
    // 2 km from the origin would turn about that origin and lie across the water
    float turn = atan(run.y, run.x) / 0.392699;
    float turn0 = floor(turn);
    float streak = mix(aStreak(wq, turn0, uAir[0].w), aStreak(wq, turn0 + 1.0, uAir[0].w), smoothstep(0.3, 0.7, turn - turn0));
    diffuseColor.rgb += vec3(0.32, 0.34, 0.32) * smoothstep(0.42, 0.7, streak) * (1.0 - smoothstep(60.0, 160.0, far));
  }
}`;

const MIRROR = RIVER_GLINT.replace(
  'airAdd = (airSky(r) - own) * f',
  `vec3 lit = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(0.03));
  vec3 seen = mix(airSky(r), uAir[15].rgb * lit * 0.42, 0.92 * shoreTrees(wp, normalize(mix(vec3(dir.x, abs(dir.y), dir.z), r, 0.22)), wd, t));
  bool pond = length(vWaterCol.yz) > 0.1;
  if (pond) f *= 1.0 - 0.85 * uPond.x;
  float veil = 0.0;
  if (pond && uPond.y > 0.0)
    veil = 0.7 * uPond.y * smoothstep(0.25, 0.8, aNoise(wp * 0.09 + vec2(t * 0.05, t * 0.02)) * 0.6 + aNoise(wp * 0.23 - t * 0.04) * 0.4);
  airAdd = mix((seen - own) * f, airSky(vec3(r.x, 0.12, r.z)) * 0.85 - own, veil)`,
);
if (MIRROR === RIVER_GLINT) throw new Error('water: the glint of the river has changed');

export function waterMaterial(): THREE.MeshPhongMaterial {
  const m = new THREE.MeshPhongMaterial({ color: 0x3f5c66, specular: 0x1c2328, shininess: 40 });
  m.defines = { HAZE_PIXEL: '' };
  m.onBeforeCompile = (s) => {
    s.uniforms.uXray = XRAY;
    Object.assign(s.uniforms, SOFT_NOISE);
    s.uniforms.uPond = uPond;
    s.uniforms.uShoreTrees = uShoreTrees;
    s.uniforms.uShoreAt = uShoreAt;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 color;\nvarying vec3 vWaterCol;\nvarying vec3 vWaterWp;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWaterCol = color;\nvWaterWp = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${XRAY_DECL}\n${DECL}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${XRAY_DISCARD}`)
      .replace('#include <map_fragment>', COLOUR)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${MIRROR}`);
  };
  m.customProgramCacheKey = () => 'praha-water-v9';
  return m;
}
