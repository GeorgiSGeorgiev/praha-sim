// Materials of the zoo's still things. Grain, courses and beds are worked out from the place in the world and fade
// before they get finer than a pixel; nets and meshes are not drawn wire by wire but as the share of each pixel
// that wire covers, so they turn into an even veil with distance and never flicker.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import { lampLit, MAX_OUTAGES, shared, XRAY, XRAY_DECL, XRAY_DISCARD } from '../materials';

/** All of it dissolves between these distances (m), and comes in when the zoo is loaded. */
export const ZOO_FAR: readonly [number, number] = [1350, 1650];
export const uZooIn = { value: 0 };

const NOISE = /* glsl */ `
float zHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float zNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(zHash(i), zHash(i + vec2(1.0, 0.0)), f.x), mix(zHash(i + vec2(0.0, 1.0)), zHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;
const VANISH = /* glsl */ `
{
  float zf = uZooIn * (1.0 - smoothstep(${ZOO_FAR[0].toFixed(1)}, ${ZOO_FAR[1].toFixed(1)}, distance(vZp, cameraPosition)));
  if (zf < 0.999 && ${FADE_NOISE_GLSL} >= zf) discard;
}
`;

const GRAIN = /* glsl */ `
{
  vec3 zc = vZc.rgb * vZc.rgb;
  int zm = int(vZc.a * 255.0 + 0.5);
  vec3 zn = normalize(vZn);
  float zd = distance(vZp, cameraPosition);
  float close = 1.0 - smoothstep(12.0, 70.0, zd);
  float mid = 1.0 - smoothstep(60.0, 260.0, zd);
  vec2 side = abs(zn.x) > abs(zn.z) ? vZp.zy : vZp.xy;
  if (zm == 1) {
    float along = zNoise(vec2((vZp.x + vZp.z) * 2.2, vZp.y * 34.0));
    float knots = zNoise(side * 5.0);
    zc *= 1.0 + mid * (0.34 * (along - 0.5) + 0.22 * (knots - 0.5));
  } else if (zm == 2) {
    // rough courses of quarried stone, no two alike
    float row = floor(side.y / 0.24);
    float shift = zHash(vec2(row, 3.0));
    float bay = 0.42 + 0.3 * shift;
    vec2 cell = vec2((side.x + shift * 3.0) / bay, side.y / 0.24);
    vec2 in01 = fract(cell);
    float w = max(fwidth(cell.y), fwidth(cell.x)) + 0.05;
    float joint = min(smoothstep(0.0, w, in01.y) * smoothstep(0.0, w, 1.0 - in01.y), smoothstep(0.0, 0.7 * w, in01.x) * smoothstep(0.0, 0.7 * w, 1.0 - in01.x));
    float tone = zHash(vec2(floor(cell.x), row));
    zc *= mix(1.0, (0.78 + 0.42 * tone) * mix(0.55, 1.0, joint), 1.0 - smoothstep(0.35, 0.9, w));
  } else if (zm == 3 || zm == 6) {
    float bed = zNoise(vec2(vZp.y * (zm == 6 ? 0.8 : 3.2) + zNoise(vZp.xz) * 1.5, (vZp.x - vZp.z) * 0.4));
    float grit = zNoise(vZp.xz * 9.0 + vZp.y * 7.0);
    zc *= 1.0 + 0.45 * (bed - 0.5) + close * 0.35 * (grit - 0.5);
    float moss = smoothstep(0.55, 0.9, zn.y) * smoothstep(0.5, 0.75, zNoise(vZp.xz * 1.1 + 7.0));
    zc = mix(zc, vec3(0.11, 0.13, 0.045), 0.6 * moss * (zm == 6 ? 0.4 : 1.0));
  } else if (zm == 5) {
    float straw = zNoise(vec2((vZp.x + vZp.z) * 16.0, vZp.y * 3.0));
    zc *= 1.0 + mid * 0.5 * (straw - 0.5);
  } else if (zm == 7) {
    zc *= 1.0 + 0.2 * (zNoise(side * 1.7) - 0.5) + close * 0.1 * (zNoise(side * 21.0) - 0.5);
  }
  zc = mix(zc, vec3(0.78, 0.8, 0.84), uSnowZ * 0.9 * smoothstep(0.45, 0.8, zn.y));
  diffuseColor.rgb = zc;
}
`;

export function solidMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial();
  m.defines = { MAX_OUTAGES };
  m.onBeforeCompile = (s) => {
    // (the lamps stand along the paths: little of their light reaches the yards)
    lampLit(s, 'diffuseColor.rgb * 0.22');
    s.uniforms.uSnowZ = shared.uSnow;
    s.uniforms.uZooIn = uZooIn;
    s.uniforms.uXray = XRAY;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aCol;\nvarying vec4 vZc;\nvarying vec3 vZp;\nvarying vec3 vZn;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvZc = aCol;\nvZn = objectNormal;\nvZp = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec4 vZc;\nvarying vec3 vZp;\nvarying vec3 vZn;\nuniform float uSnowZ;\nuniform float uZooIn;\n${XRAY_DECL}\n${NOISE}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>\n${XRAY_DISCARD}\n${VANISH}`,
      )
      .replace('#include <map_fragment>', GRAIN);
  };
  m.customProgramCacheKey = () => 'zoo-solid-v2';
  return m;
}

/** Cell (m, along and up), wire (m), colour, by SHEET. A cell of 0: no wires that way. */
const WIRES: readonly [number, number, number, number][] = [
  [0.075, 0.075, 0.0055, 0x39443b],
  [0, 0, 0, 0xaec4c4],
  [0.16, 0.16, 0.022, 0x7d6647],
  [0.11, 0, 0.022, 0x3c4340],
  [0, 0.22, 0.008, 0xc9c4b0],
  [0.03, 0.03, 0.0028, 0x4a5450],
  [0, 0, 0, 0x24464a],
  [0, 0, 0, 0xdce8ea],
];

const SHEETS = /* glsl */ `
{
  int zk = int(vSheet.z + 0.5);
  vec4 wire = uWire[zk];
  if (zk == 7) {
    // water that falls: streaks that run down, thinner at the sides
    float run = zNoise(vec2(vSheet.x * 9.0, vSheet.y * 1.1 + uZooTime * 3.0)) * 0.6 + zNoise(vec2(vSheet.x * 23.0, vSheet.y * 2.6 + uZooTime * 4.5)) * 0.4;
    diffuseColor.rgb = uWireC[zk] * (0.7 + 0.45 * run);
    diffuseColor.a = (0.35 + 0.6 * run) * smoothstep(0.0, 0.25, vSheet.x) * (1.0 - smoothstep(1.25, 1.5, vSheet.x));
  } else if (zk == 1 || zk == 6) {
    // a pane: nearly clear seen straight on, the sky in it seen along
    vec3 look = normalize(cameraPosition - vZp);
    float f = pow(1.0 - abs(dot(look, normalize(vZn))), 3.0);
    if (zk == 6) {
      float ripple = zNoise(vZp.xz * 2.3 + uZooTime * 0.25) + zNoise(vZp.xz * 5.1 - uZooTime * 0.4);
      diffuseColor.rgb = uWireC[zk] * (0.8 + 0.25 * ripple) + 0.22 * f;
      diffuseColor.a = 0.78 + 0.2 * f;
    } else {
      diffuseColor.rgb = uWireC[zk];
      diffuseColor.a = 0.09 + 0.5 * f;
    }
  } else {
    vec2 p = vSheet.xy;
    vec2 w = max(fwidth(p), vec2(1e-5));
    vec2 gap = 1.0 - wireCover(p, w, wire.xy, wire.z);
    diffuseColor.rgb = uWireC[zk];
    diffuseColor.a = 1.0 - gap.x * gap.y;
  }
  if (diffuseColor.a < 0.004) discard;
}
`;
/** The share of a pixel `w` wide at `p` that lines `t` thick every `c` cover (their exact mean over the pixel). */
const COVER = /* glsl */ `
float wireSum(float x, float share) { float f = floor(x); return f * share + min(x - f, share); }
float wireOne(float p, float w, float c, float t) {
  if (c <= 0.0) return 0.0;
  float share = t / c;
  float k = w / c;
  float a = p / c - 0.5 * k + 0.5 * share;
  return clamp((wireSum(a + k, share) - wireSum(a, share)) / k, 0.0, 1.0);
}
vec2 wireCover(vec2 p, vec2 w, vec2 c, float t) { return vec2(wireOne(p.x, w.x, c.x, t), wireOne(p.y, w.y, c.y, t)); }
`;

export const uZooTime = { value: 0 };

export function sheetMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const wires = { value: WIRES.map((w) => new THREE.Vector4(w[0], w[1], w[2], 0)) };
  const colours = { value: WIRES.map((w) => new THREE.Color(w[3])) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uWire: wires, uWireC: colours, uZooIn, uZooTime, uXray: XRAY });
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aSheet;\nvarying vec3 vSheet;\nvarying vec3 vZp;\nvarying vec3 vZn;',
      ) // prettier-ignore
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvSheet = aSheet;\nvZn = objectNormal;\nvZp = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vSheet;\nvarying vec3 vZp;\nvarying vec3 vZn;\nuniform vec4 uWire[${WIRES.length}];\nuniform vec3 uWireC[${WIRES.length}];\nuniform float uZooIn;\nuniform float uZooTime;\n${XRAY_DECL}\n${NOISE}\n${COVER}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>\n${XRAY_DISCARD}\n${VANISH}`,
      )
      .replace('#include <map_fragment>', SHEETS);
  };
  m.customProgramCacheKey = () => 'zoo-sheet-v2';
  return m;
}
