// Terrain material (round 8, user item 1): the baked land-use colours plus a procedural grass detail
// on vegetated ground — patches and tufts in world space, with fine blade texture close up — that
// fades out with distance, so the ground has texture near the camera and no shimmer or edge far
// away. The alpha of the baked colours says what lies there (weather-look.ts GROUND_CODE): living green takes
// the tint of the day of the year, far crowns their leaves, and all of it snow, wetness and puddles.
import * as THREE from 'three';
import { WEATHER_GLSL, WET_MIRROR, GROUND_CODE } from '../weather-look';
import { FIELD, FIELD_DECL } from '../field-lens';
import { SOFT_NOISE, softNoise } from '../noise';
import { lampLit, shared, MAX_OUTAGES, XRAY, XRAY_DECL, XRAY_DISCARD } from '../materials';
import { GARAGE_DECL, GARAGE_UNIFORMS, garageDiscard } from './open-cuts';
import { uLeafDay } from '../weather-look';
import { uTreeRadius, uTreeWind } from '../trees/tree-look';
import { ZOO_GROUND, ZOO_GROUND_CUT, ZOO_GROUND_LAMP, ZOO_GROUND_DECL, ZOO_GROUND_LOOK } from '../zoo/ground';
import { PORTAL_A, PORTAL_B, PORTAL_DECL, PORTAL_DISCARD } from './portal-mask';

const GRASS_DECL = /* glsl */ `
varying vec3 vGroundWp;
varying float vGroundUp;
uniform float uTreeRadius;
uniform float uLeafDay;
uniform vec2 uTreeWind;
uniform sampler2D uCls;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
bool soil(int k) { return (k & 127) == WOOD_FLOOR || (k & 127) == 16; }
bool grown(int k) { return soil(k) || (k & 127) == MEADOW || (k & 127) == 15 || (k & 127) == 17 || (k & 127) == 18 || (k & 127) == 20 || (k & 127) == 25; }
float gRim = 0.0; // 1 at the border between two kinds of ground, 0 from half a metre off
${softNoise('gNoise')}
`;

/**
 * What each kind of ground is made of, near by (needs gKind, gClass, gRim, gDist, gFade, living): litter under the
 * trees, tall grass with flowers on the meadows, gravel, joints; and earth where a path has worn the lawn's edge.
 */
const SURFACES = /* glsl */ `
    vec2 q = vGroundWp.xz;
    float close = 1.0 - smoothstep(10.0, 45.0, gDist);
    float mid = 1.0 - smoothstep(60.0, 260.0, gDist);
    float big = gNoise(q * 0.12);
    float some = gNoise(q * 0.9 + 5.0);
    // under single trees the lawn thins out
    bool shaded = gKind >= 128 && gKind < 255 && gClass != WOOD_FLOOR;
    if (gWoody > 0.0) {
      vec3 litter = mix(vec3(0.125, 0.085, 0.048), vec3(0.2, 0.135, 0.07), some);
      vec3 green_ = mix(vec3(0.045, 0.075, 0.025), vec3(0.085, 0.13, 0.04), gNoise(q * 1.7));
      vec3 floor_ = mix(litter, green_, 0.75 * smoothstep(0.42, 0.68, big * 0.6 + some * 0.4));
      if (close > 0.0) { // single leaves, turned every way
        vec2 cell = floor(q * 9.0);
        vec2 in_ = fract(q * 9.0) - 0.5 - 0.3 * (vec2(gHash(cell), gHash(cell + 3.1)) - 0.5);
        float turn = gHash(cell + 9.7) * 6.283;
        in_ = vec2(cos(turn) * in_.x - sin(turn) * in_.y, sin(turn) * in_.x + cos(turn) * in_.y);
        float leaf = 1.0 - smoothstep(0.75, 1.0, length(in_ * vec2(2.6, 4.6)));
        vec3 dry = mix(vec3(0.3, 0.19, 0.08), vec3(0.16, 0.09, 0.05), gHash(cell + 1.7));
        floor_ = mix(floor_, dry, leaf * close * step(0.35, gHash(cell + 5.3)) * 0.8);
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, floor_, mid * 0.85 * gWoody);
    }
    if (gClass == WOOD_FLOOR || gClass == 16) {
    } else if (gClass == MEADOW || gClass == 25) {
      float tall = gNoise(q * vec2(1.1, 0.8)) * 0.5 + gNoise(q * 3.1) * 0.5;
      diffuseColor.rgb *= 1.0 + (tall - 0.5) * 0.5 * mid;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.2, 0.1), 0.3 * smoothstep(0.55, 0.85, big) * mid);
      // flowers from May to August, each patch its own
      float bloom = smoothstep(118.0, 140.0, uLeafDay) * (1.0 - smoothstep(205.0, 240.0, uLeafDay));
      if (bloom > 0.0) {
        vec2 cell = floor(q * 4.0);
        vec2 at = fract(q * 4.0) - 0.5 - 0.6 * (vec2(gHash(cell + 2.0), gHash(cell + 7.0)) - 0.5);
        float dot_ = 1.0 - smoothstep(0.1, 0.17, length(at));
        float kind = gNoise(q * 0.05 + 40.0) + 0.35 * (gHash(cell + 4.0) - 0.5);
        vec3 petal = kind < 0.42 ? vec3(0.78, 0.76, 0.68) : kind < 0.6 ? vec3(0.75, 0.55, 0.05) : vec3(0.3, 0.2, 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, petal, dot_ * bloom * step(0.55, gHash(cell)) * (1.0 - smoothstep(25.0, 90.0, gDist)));
      }
    } else if (living > 0.6) {
      // clover and daisies in the lawn, bare earth in the shade of a tree
      vec2 bend = q + 2.2 * vec2(some, big); // (no patch lies along the grid)
      float clover = smoothstep(0.5, 0.8, gNoise(mat2(0.8, 0.6, -0.6, 0.8) * bend * 0.45 + 21.0) * 0.65 + gNoise(bend * 1.9) * 0.35) * mid;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.8, 0.9, 0.84), 0.75 * clover);
      if (shaded) {
        float bare_ = smoothstep(0.5, 0.75, big * 0.45 + some * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.165, 0.125, 0.08), 0.55 * bare_ * mid);
      }
      // crocuses in March, daffodils in April, in drifts; the first fallen leaves lie under the crowns (estimates)
      float early = smoothstep(62.0, 70.0, uLeafDay) * (1.0 - smoothstep(88.0, 98.0, uLeafDay));
      float later = smoothstep(88.0, 98.0, uLeafDay) * (1.0 - smoothstep(118.0, 128.0, uLeafDay));
      float fallen = shaded ? smoothstep(272.0, 305.0, uLeafDay) * (1.0 - smoothstep(338.0, 356.0, uLeafDay)) : 0.0;
      float dots = 1.0 - smoothstep(25.0, 85.0, gDist);
      if (max(early + later, fallen) > 0.0 && dots > 0.0) {
        vec2 cell = floor(q * 5.0);
        vec2 at = fract(q * 5.0) - 0.5 - 0.6 * (vec2(gHash(cell + 1.0), gHash(cell + 6.0)) - 0.5);
        float drift = smoothstep(0.66, 0.76, gNoise(q * 0.11 + 70.0) * 0.75 + some * 0.25);
        float pick = gHash(cell + 4.0);
        vec3 petal = later > early ? vec3(0.8, 0.6, 0.06) : pick < 0.45 ? vec3(0.36, 0.2, 0.6) : pick < 0.75 ? vec3(0.75, 0.73, 0.7) : vec3(0.8, 0.55, 0.05);
        float bulb = (early + later) * drift * step(0.45, gHash(cell)) * (1.0 - smoothstep(0.12, 0.2, length(at)));
        diffuseColor.rgb = mix(diffuseColor.rgb, petal, bulb * dots);
        vec3 leaf = mix(vec3(0.5, 0.33, 0.06), vec3(0.33, 0.13, 0.04), pick);
        float lies = step(1.0 - 0.75 * fallen, gHash(cell + 9.0)) * (1.0 - smoothstep(0.22, 0.34, length(at * vec2(1.0, 1.5))));
        diffuseColor.rgb = mix(diffuseColor.rgb, leaf, lies * dots);
        diffuseColor.rgb = mix(diffuseColor.rgb, leaf, 0.35 * fallen * (1.0 - dots) * mid);
      }
    } else if (gClass == 12 || gClass == GARDEN_PAVED || gClass == 11) {
      // gravel: grains and paler runs
      float grains = gNoise(q * 14.0) * 0.6 + gNoise(q * 31.0) * 0.4;
      diffuseColor.rgb *= 1.0 + ((grains - 0.5) * 0.4 * close + (some - 0.5) * 0.12 * mid);
    }
    // the lawn's edge is worn: trodden earth in a band that comes and goes
    float worn = gRim * smoothstep(0.35, 0.7, gNoise(q * 0.4 + 3.0)) * smoothstep(0.25, 0.75, living);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.21, 0.165, 0.105), 0.6 * worn * mid);
`;

const GRASS_MAIN = /* glsl */ `
int gKind = 255;
float gWoody = 0.0; // how much of the ground is a wood's floor: it goes over into the lawn
{
  // near by, the raster's square pixels are taken for what they stand for: areas with smooth outlines. A soft
  // average round the point says on which side of the outline between two colours it lies (jagged paths and
  // lawns, user 2026-12-29); far away the picture's own mipmaps are better.
  vec4 wide = texture2D(map, vMapUv);
  vec2 gp = vMapUv * float(textureSize(map, 0).x) - 0.5;
  float px = max(length(dFdx(gp)), length(dFdy(gp)));
  float sharp = 1.0 - smoothstep(0.5, 1.1, px);
  if (sharp > 0.0) {
    ivec2 i = ivec2(floor(gp));
    vec2 f = gp - vec2(i);
    ivec2 last = textureSize(map, 0) - 1;
    // cubic B-spline out of four bilinear reads
    vec2 f2 = f * f;
    vec2 f3 = f2 * f;
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
    vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
    vec2 w3 = f3 / 6.0;
    vec2 w2 = 1.0 - w0 - w1 - w3;
    vec2 s0 = w0 + w1;
    vec2 s1 = w2 + w3;
    vec2 one = 1.0 / vec2(textureSize(map, 0));
    vec2 p0 = (vec2(i) - 0.5 + w1 / s0) * one;
    vec2 p1 = (vec2(i) + 1.5 + w3 / s1) * one;
    vec4 soft = (textureLod(map, p0, 0.0) * s0.x + textureLod(map, vec2(p1.x, p0.y), 0.0) * s1.x) * s0.y +
      (textureLod(map, vec2(p0.x, p1.y), 0.0) * s0.x + textureLod(map, p1, 0.0) * s1.x) * s1.y;
    ivec2 na = clamp(ivec2(floor(gp + 0.5)), ivec2(0), last);
    vec4 a = texelFetch(map, na, 0);
    vec4 b = a;
    ivec2 nb = na;
    float best = 1e-5;
    for (int k = 0; k < 4; k++) {
      ivec2 q = clamp(i + ivec2(k & 1, k >> 1), ivec2(0), last);
      vec4 c = texelFetch(map, q, 0);
      vec4 d = c - a;
      float far = dot(d, d);
      if (far > best) { best = far; b = c; nb = q; }
    }
    vec4 ab = b - a;
    float t = best > 1e-5 ? clamp(dot(soft - a, ab) / dot(ab, ab), 0.0, 1.0) : 0.0;
    float grain = (gNoise(vGroundWp.xz * 2.3) - 0.5) * 0.2 + (gNoise(vGroundWp.xz * 9.0) - 0.5) * 0.12;
    float w = clamp(0.8 * px, 0.05, 0.5);
    int ka = int(texelFetch(uCls, na, 0).r * 255.0 + 0.5);
    int kb = int(texelFetch(uCls, nb, 0).r * 255.0 + 0.5);
    // grass, meadow and the wood's floor go over into each other; only what people laid has an edge
    if (grown(ka) && grown(kb)) {
      w = 0.5;
      grain *= 3.0;
    }
    float side = smoothstep(0.5 - w, 0.5 + w, t + grain * step(1e-5, t));
    wide = mix(wide, mix(a, b, side), sharp);
    gKind = side > 0.5 ? kb : ka;
    gWoody = (soil(ka) ? 1.0 - side : 0.0) + (soil(kb) ? side : 0.0);
    gRim = (1.0 - smoothstep(0.0, 0.5, abs(t - 0.5))) * step(1e-5, t) * sharp;
  }
  diffuseColor *= wide;
}
{
  float gDist = distance(vGroundWp, cameraPosition);
  int gClass = gKind < 255 ? gKind & 127 : 255;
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
  if (uLens < 0.5) {
    // grass is duller than paint, and dry on the rises; the same however far (it was a ring round the camera)
    float dull = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
    vec3 real = mix(vec3(dull), diffuseColor.rgb, 0.8) * vec3(0.96, 0.9, 0.95);
    real = mix(real, dull * vec3(1.25, 1.08, 0.62), 0.3 * smoothstep(0.55, 0.85, gNoise(vGroundWp.xz * 0.05 + 9.0)));
    diffuseColor.rgb = mix(diffuseColor.rgb, real, living * (1.0 - crowns));
  }
  if (uLens < 0.5 && gDist < 280.0) {
    ${SURFACES}
  }
  ${ZOO_GROUND_LOOK}
  if (uLens < 0.5 && uAir[12].x + uAir[12].z + uAir[13].y > 0.0) {
    // (between the crowns of far woods the snow lies in shade)
    vec3 bare = diffuseColor.rgb;
    float road = (1.0 - living) * (1.0 - smoothstep(0.12, 0.28, diffuseColor.g));
    diffuseColor.rgb = mix(wGround(bare, vGroundWp.xz, vGroundUp, living, road), bare, 0.55 * crowns);
  }
}
`;

/** Sun through the leaves: spots of light that wander over the shade under a crown (needs WET_MIRROR's place). */
const DAPPLES = /* glsl */ `
#if defined(PRAHA_AIR) && NUM_DIR_LIGHTS > 0
if (gKind >= 128 && gKind < 255 && airSunLit < 0.95 && uLens < 0.5) {
  float seen = 1.0 - smoothstep(40.0, 130.0, distance(vGroundWp, cameraPosition));
  float leafy = smoothstep(108.0, 135.0, uLeafDay) * (1.0 - smoothstep(292.0, 318.0, uLeafDay));
  float sunOn = max(dot(normal, directionalLights[0].direction), 0.0);
  if (seen * leafy * sunOn > 0.0) {
    float t = uTreeWind.y;
    vec2 way = vec2(sin(t * 0.9 + vGroundWp.x * 0.3), cos(t * 0.7 + vGroundWp.z * 0.3)) * (0.05 + uTreeWind.x * 0.8);
    vec2 q = vGroundWp.xz + way;
    float spots = smoothstep(0.56, 0.72, gNoise(q * 1.9) * 0.55 + gNoise(q * 4.7 - way * 3.0) * 0.45);
    reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * directionalLights[0].color * sunOn * spots * 0.6 * seen * leafy * (1.0 - airSunLit);
  }
}
#endif`;

const code = (v: number): string => (v / 255).toFixed(4);

/** The terrain's ground material: baked colours (`map`), grass detail, and `alphaTest` under water. */
export function groundMaterial(
  map: THREE.Texture,
  classes: THREE.Texture,
  alphaTest: number,
): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest });
  m.defines = {
    MAX_OUTAGES,
    CODE_AVENUE: code(GROUND_CODE.avenue),
    CODE_PAVED: code(GROUND_CODE.paved),
    CODE_GREEN: code(GROUND_CODE.green),
    CODE_CANOPY: code(GROUND_CODE.canopy),
    MEADOW: 33,
    WOOD_FLOOR: 34,
    GARDEN_PAVED: 35,
  };
  m.onBeforeCompile = (s) => {
    lampLit(s, `diffuseColor.rgb * ${ZOO_GROUND_LAMP}`);
    s.uniforms.uLens = shared.uLens;
    Object.assign(s.uniforms, FIELD, SOFT_NOISE);
    s.uniforms.uTreeRadius = uTreeRadius;
    s.uniforms.uCls = { value: classes };
    s.uniforms.uLeafDay = uLeafDay;
    s.uniforms.uTreeWind = uTreeWind;
    s.uniforms.uXray = XRAY;
    s.uniforms.uPortA = PORTAL_A;
    s.uniforms.uPortB = PORTAL_B;
    Object.assign(s.uniforms, GARAGE_UNIFORMS, ZOO_GROUND);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWp;\nvarying float vGroundUp;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGroundWp = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGroundUp = normalize(objectNormal).y;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float uLens;\n${FIELD_DECL}\n${GRASS_DECL}\n${XRAY_DECL}\n${PORTAL_DECL}\n${GARAGE_DECL}\n${ZOO_GROUND_DECL}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>\n${XRAY_DISCARD}\n${PORTAL_DISCARD}\n${garageDiscard('vGroundWp')}\n${ZOO_GROUND_CUT}`,
      )
      .replace(
        '#include <lights_lambert_pars_fragment>',
        `#include <lights_lambert_pars_fragment>\n${WEATHER_GLSL}`,
      )
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${DAPPLES}\n${WET_MIRROR}`)
      .replace('#include <map_fragment>', GRASS_MAIN);
  };
  m.customProgramCacheKey = () => `praha-ground-v18-${alphaTest > 0 ? 'a' : 'o'}`;
  return m;
}
