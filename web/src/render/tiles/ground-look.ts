// Terrain material (round 8, user item 1): the baked land-use colours plus a procedural grass detail
// on vegetated ground — patches and tufts in world space, with fine blade texture close up — that
// fades out with distance, so the ground has texture near the camera and no shimmer or edge far
// away. The alpha of the baked colours says what lies there (weather-look.ts GROUND_CODE): living green takes
// the tint of the day of the year, far crowns their leaves, and all of it snow, wetness and puddles.
import * as THREE from 'three';
import { WEATHER_GLSL, WET_MIRROR, GROUND_CODE } from '../weather-look';
import { FIELD, FIELD_DECL } from '../field-lens';
import { lampLit, shared, MAX_OUTAGES, XRAY, XRAY_DECL, XRAY_DISCARD } from '../materials';
import { GARAGE_DECL, GARAGE_UNIFORMS, garageDiscard } from './open-cuts';
import { uTreeRadius } from '../trees/tree-look';
import { PORTAL_A, PORTAL_B, PORTAL_DECL, PORTAL_DISCARD } from './portal-mask';

const GRASS_DECL = /* glsl */ `
varying vec3 vGroundWp;
varying float vGroundUp;
uniform float uTreeRadius;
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
  // steep ground in a pale built-up class is no paving but an overgrown slope (gardens under the
  // Castle, cuttings): the pale colour made it look like a heap of snow
  // the summer colours are baked; the day of the year tints lawns and far tree canopies
  float living = smoothstep(CODE_PAVED, CODE_GREEN, diffuseColor.a);
  // crowns stand in for the trees only where those are no longer drawn (user 2026-12-24: patches under them)
  float crowns = max(smoothstep(CODE_GREEN, CODE_CANOPY, diffuseColor.a),
    smoothstep(CODE_AVENUE - 0.05, CODE_AVENUE, diffuseColor.a) * (1.0 - smoothstep(CODE_AVENUE, CODE_PAVED, diffuseColor.a)));
  crowns *= smoothstep(0.62 * uTreeRadius, 0.98 * uTreeRadius, gDist);
  if (uLens < 0.5) {
    diffuseColor.rgb = mix(diffuseColor.rgb, uAir[14].rgb, uAir[14].w * living * (1.0 - crowns));
    diffuseColor.rgb = mix(diffuseColor.rgb, uAir[15].rgb, crowns);
  }
  else if (uLens > 1.5) diffuseColor.rgb = mix(fieldAt(vGroundWp.xz), diffuseColor.rgb, 0.22);
  vec3 g0 = diffuseColor.rgb;
  float slope = 1.0 - smoothstep(0.84, 0.955, vGroundUp);
  float pale = smoothstep(0.2, 0.32, min(g0.r, min(g0.g, g0.b))) * (1.0 - smoothstep(0.55, 0.62, g0.b));
  float shrub = 0.8 + 0.4 * gNoise(vGroundWp.xz * 0.23);
  diffuseColor.rgb = mix(g0, vec3(0.17, 0.2, 0.085) * shrub, slope * pale);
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
  if (uLens < 0.5 && uAir[12].x + uAir[12].z + uAir[13].y > 0.0) {
    // (between the crowns of far woods the snow lies in shade)
    vec3 bare = diffuseColor.rgb;
    float road = (1.0 - living) * (1.0 - smoothstep(0.12, 0.28, diffuseColor.g));
    diffuseColor.rgb = mix(wGround(bare, vGroundWp.xz, vGroundUp, living, road), bare, 0.55 * crowns);
  }
}
`;

const code = (v: number): string => (v / 255).toFixed(4);

/** The terrain's ground material: baked colours (`map`), grass detail, and `alphaTest` under water. */
export function groundMaterial(map: THREE.Texture, alphaTest: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest });
  m.defines = {
    MAX_OUTAGES,
    CODE_AVENUE: code(GROUND_CODE.avenue),
    CODE_PAVED: code(GROUND_CODE.paved),
    CODE_GREEN: code(GROUND_CODE.green),
    CODE_CANOPY: code(GROUND_CODE.canopy),
  };
  m.onBeforeCompile = (s) => {
    lampLit(s, 'diffuseColor.rgb');
    s.uniforms.uLens = shared.uLens;
    Object.assign(s.uniforms, FIELD);
    s.uniforms.uTreeRadius = uTreeRadius;
    s.uniforms.uXray = XRAY;
    s.uniforms.uPortA = PORTAL_A;
    s.uniforms.uPortB = PORTAL_B;
    Object.assign(s.uniforms, GARAGE_UNIFORMS);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWp;\nvarying float vGroundUp;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGroundWp = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGroundUp = normalize(objectNormal).y;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float uLens;\n${FIELD_DECL}\n${GRASS_DECL}\n${XRAY_DECL}\n${PORTAL_DECL}\n${GARAGE_DECL}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>\n${XRAY_DISCARD}\n${PORTAL_DISCARD}\n${garageDiscard('vGroundWp')}`,
      )
      .replace(
        '#include <lights_lambert_pars_fragment>',
        `#include <lights_lambert_pars_fragment>\n${WEATHER_GLSL}`,
      )
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${WET_MIRROR}`)
      .replace('#include <map_fragment>', GRASS_MAIN);
  };
  m.customProgramCacheKey = () => `praha-ground-v9-${alphaTest > 0 ? 'a' : 'o'}`;
  return m;
}
