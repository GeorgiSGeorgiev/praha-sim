// The water of the river, the ponds and the streams: the sky and the trees of the shore mirrored in small ripples, a
// colour that changes slowly over the surface, lighter where it is shallow, and streaks that drift down a stream.
//
// What stands on the shore is read from the tile's own ground classes: a mirrored ray walks over the raster, and where
// it passes under the crowns there it shows leaves instead of sky. (Houses are not in that picture.)
import * as THREE from 'three';
import { RIVER_GLINT } from '../air';
import { XRAY, XRAY_DECL, XRAY_DISCARD } from '../materials';

const STEPS = 12;
/** Farther than this no tree is looked for in the mirror (m): the ripples have blurred everything. */
const MIRROR_M = 700;

const DECL = /* glsl */ `
varying vec3 vWaterCol;
varying vec3 vWaterWp;
uniform sampler2D uCls;
uniform vec3 uTileAt; // corner x, z of the tile, one over its size
float aHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float aNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(aHash(i), aHash(i + vec2(1.0, 0.0)), f.x), mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), f.x), f.y);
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
    vec2 q = (p + d * s - uTileAt.xy) * uTileAt.z;
    if (max(abs(q.x - 0.5), abs(q.y - 0.5)) < 0.5) {
      float c = textureLod(uCls, q, 0.0).r * 255.0;
      if (c > 127.5 && c < 254.0) {
        float high = 10.0 + 9.0 * aNoise((p + d * s) * 0.13);
        hit = max(hit, 1.0 - smoothstep(high - 5.0, high + 3.0, rise * s));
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
  if (k > 0.35 && far < 160.0) {
    run /= k;
    float t = uAir[0].w;
    vec2 along = vec2(dot(wq, run) - t * 0.55, dot(wq, vec2(-run.y, run.x)));
    float streak = aNoise(along * vec2(0.9, 5.0)) * aNoise(along * vec2(2.1, 9.0) + 3.0);
    diffuseColor.rgb += vec3(0.32, 0.34, 0.32) * smoothstep(0.42, 0.7, streak) * (1.0 - smoothstep(60.0, 160.0, far));
  }
}`;

const MIRROR = RIVER_GLINT.replace(
  'airAdd = (airSky(r) - own) * f',
  `vec3 lit = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(0.03));
  vec3 seen = mix(airSky(r), uAir[15].rgb * lit * 0.42, 0.92 * shoreTrees(wp, normalize(mix(vec3(dir.x, abs(dir.y), dir.z), r, 0.3)), wd, t));
  airAdd = (seen - own) * f`,
);
if (MIRROR === RIVER_GLINT) throw new Error('water: the glint of the river has changed');

export function waterMaterial(
  classes: THREE.Texture,
  x: number,
  z: number,
  size: number,
): THREE.MeshPhongMaterial {
  const m = new THREE.MeshPhongMaterial({ color: 0x3f5c66, specular: 0x1c2328, shininess: 40 });
  m.defines = { HAZE_PIXEL: '' };
  m.onBeforeCompile = (s) => {
    s.uniforms.uXray = XRAY;
    s.uniforms.uCls = { value: classes };
    s.uniforms.uTileAt = { value: new THREE.Vector3(x, z, 1 / size) };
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
  m.customProgramCacheKey = () => 'praha-water-v5';
  return m;
}
