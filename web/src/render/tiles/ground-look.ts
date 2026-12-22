// Terrain material (round 8, user item 1): the baked land-use colours plus a procedural grass detail
// on vegetated ground — patches and tufts in world space, with fine blade texture close up — that
// fades out with distance, so the ground has texture near the camera and no shimmer or edge far
// away. Snow, paving and water are left as baked (the detail keys on green-dominant pixels).
import * as THREE from 'three';
import { XRAY, XRAY_DECL, XRAY_DISCARD } from '../materials';
import { GARAGE_DECL, GARAGE_UNIFORMS, garageDiscard } from './garage-ramps';
import { PORTAL_A, PORTAL_B, PORTAL_DECL, PORTAL_DISCARD } from './portal-mask';

const GRASS_DECL = /* glsl */ `
varying vec3 vGroundWp;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

const GRASS_MAIN = /* glsl */ `
#include <map_fragment>
{
  float gDist = distance(vGroundWp, cameraPosition);
  float gFade = 1.0 - smoothstep(60.0, 280.0, gDist);
  vec3 gc = diffuseColor.rgb;
  float green = smoothstep(0.01, 0.05, gc.g - max(gc.r, gc.b));
  float gk = gFade * green;
  if (gk > 0.0) {
    vec2 gp = vGroundWp.xz;
    float patches = gNoise(gp * 0.07) * 0.5 + gNoise(gp * 0.31) * 0.5; // mown and worn patches, tufts
    float blades = gNoise(gp * 3.7) * (1.0 - smoothstep(15.0, 70.0, gDist)); // close-up texture
    float k = (patches - 0.5) * 0.34 + (blades - 0.25) * 0.14;
    diffuseColor.rgb *= 1.0 + k * gk;
    // drier and greener patches: a slight hue shift with the large noise
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.1, 1.02, 0.8), clamp(patches - 0.45, 0.0, 1.0) * 0.7 * gk);
  }
}
`;

/** The terrain's ground material: baked colours (`map`), grass detail, and `alphaTest` under water. */
export function groundMaterial(map: THREE.Texture, alphaTest: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest });
  m.onBeforeCompile = (s) => {
    s.uniforms.uXray = XRAY;
    s.uniforms.uPortA = PORTAL_A;
    s.uniforms.uPortB = PORTAL_B;
    Object.assign(s.uniforms, GARAGE_UNIFORMS);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWp;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGroundWp = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${GRASS_DECL}\n${XRAY_DECL}\n${PORTAL_DECL}\n${GARAGE_DECL}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>\n${XRAY_DISCARD}\n${PORTAL_DISCARD}\n${garageDiscard('vGroundWp')}`,
      )
      .replace('#include <map_fragment>', GRASS_MAIN);
  };
  m.customProgramCacheKey = () => `praha-ground-v4-${alphaTest > 0 ? 'a' : 'o'}`;
  return m;
}
