// Garden paving, terraces, pools and sheds: each with its own pattern, calm where it gets finer than a pixel.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import { shared } from '../materials';
import { PAVING_FN } from '../paving';
import { LEAF_GLSL, uLeafDay, WEATHER_GLSL, WET_MIRROR } from '../weather-look';
import { BORN_S, NEAR_M, uGardenNow } from './fence-look';

const COLOR = /* glsl */ `
{
  float kind = floor(vArea.x + 0.5);
  float wall = step(99.5, kind);
  kind = mod(kind, 100.0);
  float tone = vArea.y;
  vec2 p = vAp.xz;
  float r = aHash(vec2(tone, 5.0));
  // each plot is laid its own way round
  float turn = r * 1.5;
  vec2 q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p;
  // (streets and pavements, most of what one sees, have patterns of their own: paving.ts)
  bool plot = kind < 11.5;
  float grain = plot ? aHash(floor(p * 14.0)) : 0.5;
  float soft = 1.0 - smoothstep(0.02, 0.09, fwidth(p.x) + fwidth(p.y));
  float green = leafYear(0.5).x;
  float worn = plot ? 0.9 + 0.2 * wNoise(p * 0.7) : 1.0;
  vec3 c;
  if (kind < 0.5) c = mix(vec3(0.36, 0.35, 0.33), vec3(0.42, 0.36, 0.3), r) * aTiles(q, vec2(0.5), 0.03);
  else if (kind < 1.5) c = mix(vec3(0.33, 0.31, 0.27), vec3(0.4, 0.35, 0.27), r) * mix(1.0, 0.72 + 0.56 * grain, soft);
  else if (kind < 2.5) c = vec3(0.35, 0.345, 0.33) * aTiles(q, vec2(3.0), 0.03) * mix(1.0, 0.94 + 0.12 * grain, soft);
  else if (kind < 3.5) c = vec3(0.105, 0.105, 0.11) * mix(1.0, 0.8 + 0.4 * grain, soft);
  else if (kind < 4.5) c = mix(vec3(0.4, 0.33, 0.27), vec3(0.42, 0.4, 0.37), r) * aTiles(q, vec2(0.4, 0.4), 0.02);
  else if (kind < 5.5) c = vec3(0.36, 0.355, 0.34) * (0.84 + 0.16 * step(0.12, fract(vAp.y / 0.16)));
  else if (kind < 6.5) {
    // (a tarpaulin lies over it from the leaves' fall to spring)
    vec3 water = vec3(0.05, 0.27, 0.36) * (0.9 + 0.2 * wNoise(p * 2.0 + uGardenNow * 0.4));
    vec3 cover = mix(vec3(0.07, 0.14, 0.12), vec3(0.09, 0.13, 0.22), step(0.5, r)) * (0.85 + 0.3 * wNoise(p * 0.9));
    c = wall > 0.5 ? vec3(0.45, 0.45, 0.44) : mix(cover, water, green);
  }
  else if (kind < 7.5) {
    vec3 wood = mix(vec3(0.17, 0.1, 0.055), vec3(0.25, 0.23, 0.2), aHash(vec2(tone, 9.0)));
    float board = aHash(vec2(floor((p.x + p.y) / 0.14), tone));
    c = wall > 0.5 ? wood * mix(1.0, 0.8 + 0.4 * board, soft) : mix(vec3(0.12, 0.12, 0.12), vec3(0.24, 0.1, 0.07), step(0.6, r));
  } else if (kind < 8.5) {
    c = vec3(0.1, 0.068, 0.045) * mix(1.0, 0.7 + 0.6 * grain, soft);
    // rows of vegetables, each of its own green, dug over in autumn
    float row = floor(q.x / 0.42);
    float lie = abs(fract(q.x / 0.42) - 0.5) * 2.0 + 0.5 * (wNoise(q * 7.0) - 0.5);
    vec3 crop = mix(vec3(0.07, 0.17, 0.035), vec3(0.16, 0.25, 0.09), aHash(vec2(row, tone)));
    c = mix(c, crop * (0.8 + 0.4 * grain), green * (1.0 - smoothstep(0.35, 0.75, lie)) * step(0.15, aHash(vec2(row, tone + 3.0))));
  }
  else if (kind > 14.5) c = vec3(0.6, 0.6, 0.57) * (0.75 + 0.35 * wNoise(p * 5.0));
  else if (kind > 13.5) c = vec3(0.311, 0.307, 0.298) * (0.94 + 0.12 * wNoise(p * 3.0));
  else if (kind > 12.5) c = roadAt(p, vec3(0.087, 0.092, 0.101));
  else if (kind > 11.5) c = pavingAt(p);
  else if (kind > 10.5) c = vec3(0.72, 0.72, 0.7);
  else if (kind > 9.5) c = vec3(0.47, 0.16, 0.075) * (0.93 + 0.14 * wNoise(p * 1.3));
  else c = mix(vec3(0.33, 0.33, 0.33), vec3(0.4, 0.3, 0.25), step(0.7, r)) * aTiles(q, vec2(0.2, 0.1), 0.012);
  c *= worn;
  if (wall < 0.5) c = wGround(c, p, 1.0, 0.0, 0.0);
  diffuseColor.rgb = c;
}
`;
const DECL = /* glsl */ `
varying vec3 vAp;
varying vec2 vArea;
varying float vBorn;
uniform float uGardenNow;
`;
const TILES = /* glsl */ `
float aHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
/** Slabs of a size with joints, every one a little different. */
float aTiles(vec2 p, vec2 size, float joint) {
  vec2 t = p / size;
  t.x += 0.5 * mod(floor(t.y), 2.0);
  vec2 f = fwidth(p) / size;
  float fine = 1.0 - smoothstep(0.15, 0.5, max(f.x, f.y));
  vec2 e = min(fract(t), 1.0 - fract(t)) * size;
  float line = 1.0 - smoothstep(joint * 0.4, joint, min(e.x, e.y));
  return mix(0.97, (0.88 + 0.24 * aHash(floor(t))) * (1.0 - 0.4 * line), fine);
}
`;

/** `solid`: the sheds and pools, which stand; else what lies on the ground. */
export function areaMaterial(solid: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial(
    solid
      ? {}
      : {
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -6,
        },
  );
  const near = `(vBorn * (1.0 - smoothstep(${NEAR_M[0].toFixed(1)}, ${NEAR_M[1].toFixed(1)}, distance(vAp, cameraPosition))))`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uGardenNow = uGardenNow;
    s.uniforms.uSnow = shared.uSnow;
    s.uniforms.uLeafDay = uLeafDay;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute vec2 aArea;\nattribute float aBorn;\n${DECL}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vAp = (modelMatrix * vec4(transformed, 1.0)).xyz;
vArea = aArea;
vBorn = clamp((uGardenNow - aBorn) / ${BORN_S.toFixed(2)}, 0.0, 1.0);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${DECL}`)
      .replace(
        '#include <lights_lambert_pars_fragment>',
        `#include <lights_lambert_pars_fragment>\n${WEATHER_GLSL}\n${LEAF_GLSL}\n${PAVING_FN}\n${TILES}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n${COLOR}\n${
          solid
            ? `if (${near} < 0.999 && ${FADE_NOISE_GLSL} >= ${near}) discard;`
            : `diffuseColor.a = ${near};`
        }`,
      )
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${WET_MIRROR}`);
  };
  m.customProgramCacheKey = () => `garden-area-2-${solid}`;
  return m;
}
